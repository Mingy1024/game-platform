import * as THREE from "three";
import { CHASE, ELEVATOR_RIDE, FX, LANE_WIDTH_M, TICKS_PER_SECOND } from "@/lib/games/office-escape/config";
import { DOOR_STEP_SECONDS, DUCK_UNDER_M, ELEVATOR_DEPTH, JUMPABLE, LAYOUT, MOVING, SLIDEABLE, gazeLane, obstacleAt, openDoorLane, type LinePool, type Obstacle } from "@/lib/games/office-escape/route";
import type { GameSession } from "@/lib/games/office-escape/session";
import type { SimEvent } from "@/lib/games/office-escape/sim";
import { ACTIONS as ACTION_TABLE, apply, buildChar, part } from "./characters";
import { LOOKS, buildEnvironment } from "./environment";

type Pose = Record<string, number>;
/** 角色庫（characters.ts）沒有型別，這裡補上場景用到的欄位 */
type Char = ReturnType<typeof buildChar> & { baseX: number; baseYaw: number };
const make = (type: string) => buildChar(type) as Char;
const ACTIONS = ACTION_TABLE as unknown as Record<string, { still: number; fn: (t: number) => Pose }>;

/**
 * 下班逃離辦公室的 3D 場景（three.js）。四段的佈景（地板、牆、桌椅、燈、窗外）在 environment.ts，照設計稿的背景插畫蓋成 3D；
 * 障礙、同事、主管、電梯門都是 3D 物件，進入視野才建立、離開就釋放。
 * 世界座標：z 是往前的公尺數，x = -線的位置 × 線寬（鏡頭在後面往前看，右邊是 +線）。
 * 碰撞與計分都在 lib/games/office-escape（純邏輯），這裡只負責畫出來。
 */
export type SceneHandle = {
  destroy(): void;
  refresh(): void;
  /** 模擬事件（撞到東西、撿道具、完成），讓場景做出反應 */
  onSimEvent(event: SimEvent): void;
  /** 突發事件說話的人頭頂在畫面上的位置（0–1，左上為原點）；看不到時回傳 null（F6） */
  speakerAnchor(pool: LinePool): { x: number; y: number } | null;
  /** 目前同時存在的粒子數（測試用：確認不超過上限） */
  readonly particles: number;
};

export type SceneOptions = {
  parent: HTMLElement;
  session: GameSession;
  reducedMotion: boolean;
  onReady(): void;
  onError(): void;
};

const wx = (lane: number) => -lane * LANE_WIDTH_M;

/** 回收一個物件自己的幾何與材質：描邊等共用材質（userData.shared）留給其他物件繼續用，同一個幾何只釋放一次 */
function dispose(object: THREE.Object3D) {
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  object.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (mesh.geometry) geometries.add(mesh.geometry);
    const material = mesh.material as THREE.Material | THREE.Material[] | undefined;
    for (const item of Array.isArray(material) ? material : material ? [material] : []) if (!item.userData.shared) materials.add(item);
  });
  for (const geometry of geometries) geometry.dispose();
  for (const material of materials) material.dispose();
}

type Actor = {
  id: string;
  root: THREE.Object3D;
  extra?: THREE.Object3D;
  char?: Char;
  action?: string;
  t: number;
  update?(time: number, now: number): void;
  hitAt?: number;
  /** 障礙（判定資料）；會動的障礙每格照 obstacleAt 擺位置 */
  obstacle?: Obstacle;
  /** 低空障礙的橫板（布條、桌板）；被撞到後留在原位，主角彎身鑽過去 */
  lift?: THREE.Object3D;
  /** 這個物件自己建的貼圖（電梯樓層顯示），移除時一起釋放 */
  textures?: THREE.Texture[];
};

/** 穿過旋轉門時離中心多遠（門片之間的空隙中間） */
const DOOR_PATH_X = 0.8;
/** 撞到低空障礙後，離障礙多遠開始彎身鑽過去（公尺）；鑽到障礙後方 DUCK_UNDER_M 頭才離開，那之前保持彎身 */
const DUCK_BEFORE_M = 0.65;
/** 頭離開障礙底下之前，最後這段距離慢慢站起來（公尺） */
const DUCK_RISE_M = 0.35;
/** 清潔推車在推車人前方多遠（characters.ts 的 cartZ） */
const CART_AHEAD = 0.82;
/** 被撞到之後，人往旁邊讓開多少（線寬的一半多一點）：主角從旁邊過去，不重疊也不撞進兩側佈景（R10） */
const STEP_ASIDE = LANE_WIDTH_M * 0.55;

export function createScene(options: SceneOptions): SceneHandle {
  const { parent, session, reducedMotion } = options;
  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
  } catch (error) {
    console.error(error);
    options.onError();
    return { destroy() {}, refresh() {}, onSimEvent() {}, speakerAnchor: () => null, particles: 0 };
  }
  // 像素比上限 1.5：卡通描邊在手機上看不出差別，但每格要算的像素少將近一半（手機效能）
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
  renderer.domElement.style.cssText = "position:absolute;inset:0;width:100%;height:100%;display:block";
  parent.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(55, 3 / 4, 0.1, 140);
  const hemi = new THREE.HemisphereLight(LOOKS[0].sky, LOOKS[0].ground, 2.3);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(LOOKS[0].sun, 2.2);
  sun.position.set(...LOOKS[0].sunPos);
  scene.add(sun);
  scene.fog = new THREE.Fog(LOOKS[0].fog, 34, 90);
  scene.background = new THREE.Color(LOOKS[0].fog);

  // ---- 四段的佈景 ----
  const environment = buildEnvironment(scene, LAYOUT);

  // ---- 角色與物件 ----
  const actors = new Map<string, Actor>();
  /** 抬桌板的同事（掛在桌板障礙底下，只負責播動作） */
  const carriers = new Map<string, Actor>();
  const disposed = { value: false };
  const runner = make("runner");
  runner.baseX = 0;
  runner.baseYaw = 0;
  scene.add(runner.root, runner.shadow);
  let runnerAction = "ready";
  let runnerT = 0;
  let lastX = 0;

  function box(w: number, h: number, d: number, color: number) {
    const mesh = part(new THREE.BoxGeometry(w, h, d), color, { box: 1.04 });
    return mesh as THREE.Mesh;
  }

  function makeObstacle(o: Obstacle): Actor {
    const x = wx(o.lane);
    const id = `o${o.id}`;
    const root = new THREE.Group();
    root.position.set(x, 0, o.z);
    scene.add(root);
    const base: Actor = { id, root, t: o.id * 0.37, obstacle: o };
    // 佔多條線的低空障礙：兩端放在擋住的線的外緣（線與線的交界或走道外側），不站在沒擋住的線上
    const xs = o.lanes.map(wx);
    const ends =
      o.lanes.length > 1
        ? [o.lanes.includes(-1) ? 2.35 : Math.max(...xs) + LANE_WIDTH_M / 2, o.lanes.includes(1) ? -2.35 : Math.min(...xs) - LANE_WIDTH_M / 2]
        : [x, x];
    if (o.kind === "box") {
      // 紙箱（照插畫：牛皮紙色、中間一條膠帶、兩側提把孔）；variant 疊兩個。跳得過，所以都不高
      const crate = (w: number, h: number, d: number, y: number, ry: number) => {
        const g = new THREE.Group();
        g.position.y = y;
        g.rotation.y = ry;
        const body = box(w, h, d, 0xd99a55);
        body.position.y = h / 2;
        const tapeTop = part(new THREE.BoxGeometry(w * 0.22, 0.012, d + 0.01), 0xf0c98a, { outline: false }) as THREE.Mesh;
        tapeTop.position.y = h + 0.006;
        const tapeFront = part(new THREE.BoxGeometry(w * 0.22, h * 0.35, 0.012), 0xf0c98a, { outline: false }) as THREE.Mesh;
        tapeFront.position.set(0, h * 0.82, -d / 2 - 0.006);
        g.add(body, tapeTop, tapeFront);
        for (const side of [-1, 1]) {
          const hole = part(new THREE.BoxGeometry(0.012, h * 0.16, d * 0.36), 0x5a3a1e, { outline: false }) as THREE.Mesh;
          hole.position.set(side * (w / 2 + 0.006), h * 0.68, 0);
          g.add(hole);
        }
        root.add(g);
      };
      if (o.variant) {
        crate(1.0, 0.5, 0.85, 0, 0.05);
        crate(0.8, 0.42, 0.7, 0.5, -0.12);
      } else crate(1.0, 0.62, 0.85, 0, 0.08);
    } else if (o.kind === "chair") {
      // 藍色辦公椅（照插畫：五爪輪腳、氣壓桿、圓角坐墊、高椅背、扶手）
      const blue = 0x2f5fc0;
      const dark = 0x2a2f3a;
      const chair = new THREE.Group();
      chair.rotation.y = o.variant ? 0.7 : -0.5;
      // 跳得過的高度：椅背頂端約 0.8 公尺（R9 椅子到腰）
      chair.scale.setScalar(0.88);
      root.add(chair);
      for (let k = 0; k < 5; k++) {
        const a = (k / 5) * Math.PI * 2;
        const leg = box(0.34, 0.05, 0.06, dark);
        leg.position.set(Math.cos(a) * 0.17, 0.09, Math.sin(a) * 0.17);
        leg.rotation.y = -a;
        const wheel = part(new THREE.SphereGeometry(0.05, 8, 6), 0x1c1f26) as THREE.Mesh;
        wheel.position.set(Math.cos(a) * 0.33, 0.05, Math.sin(a) * 0.33);
        chair.add(leg, wheel);
      }
      const pole = part(new THREE.CylinderGeometry(0.035, 0.035, 0.32, 8), 0x8a93a3) as THREE.Mesh;
      pole.position.y = 0.27;
      const seat = part(new THREE.CapsuleGeometry(0.06, 0.48, 4, 10), blue) as THREE.Mesh;
      seat.rotation.z = Math.PI / 2;
      seat.scale.set(1, 1, 4.2);
      seat.position.y = 0.48;
      const back = part(new THREE.CapsuleGeometry(0.2, 0.32, 4, 10), blue) as THREE.Mesh;
      back.scale.set(1.15, 1, 0.32);
      back.position.set(0, 0.88, 0.27);
      back.rotation.x = -0.12;
      chair.add(pole, seat, back);
      for (const side of [-1, 1]) {
        const post = box(0.05, 0.2, 0.05, dark);
        post.position.set(side * 0.29, 0.6, 0.02);
        const arm = part(new THREE.CapsuleGeometry(0.04, 0.26, 4, 8), blue) as THREE.Mesh;
        arm.rotation.x = Math.PI / 2;
        arm.position.set(side * 0.29, 0.71, 0);
        chair.add(post, arm);
      }
    } else if (o.kind === "copier") {
      // 影印機（跳不過）：1.6 公尺高的大台事務機，上蓋、操作面板、紙匣、出紙盤，一眼看得出不能跳
      const body = box(1.15, 1.25, 0.95, 0xe9edf2);
      body.position.y = 0.625;
      const base = box(1.18, 0.1, 0.98, 0x5b6573);
      base.position.y = 0.05;
      const top = box(1.15, 0.3, 0.95, 0xdfe4ea);
      top.position.y = 1.4;
      const lid = box(1.17, 0.06, 0.97, 0x56606c);
      lid.position.y = 1.58;
      const panel = box(0.42, 0.08, 0.26, 0x3a4250);
      panel.position.set(0.3, 1.6, -0.36);
      panel.rotation.x = -0.35;
      const screen = part(new THREE.BoxGeometry(0.24, 0.01, 0.14), 0x6fd0ff, { basic: true, outline: false }) as THREE.Mesh;
      screen.position.set(0.3, 1.645, -0.37);
      screen.rotation.x = -0.35;
      const tray = box(0.6, 0.04, 0.5, 0xc7ced8);
      tray.position.set(-0.75, 1.15, 0);
      const paper = part(new THREE.BoxGeometry(0.5, 0.05, 0.4), 0xffffff, { outline: false }) as THREE.Mesh;
      paper.position.set(-0.75, 1.19, 0);
      root.add(body, base, top, lid, panel, screen, tray, paper);
      for (let k = 0; k < 3; k++) {
        const drawer = part(new THREE.BoxGeometry(1.0, 0.3, 0.02), 0xd3d9e1, { outline: false }) as THREE.Mesh;
        drawer.position.set(0, 0.28 + k * 0.33, -0.48);
        const handle = part(new THREE.BoxGeometry(0.3, 0.04, 0.03), 0x56606c, { outline: false }) as THREE.Mesh;
        handle.position.set(0, 0.36 + k * 0.33, -0.5);
        root.add(drawer, handle);
      }
    } else if (o.kind === "board") {
      // 兩位同事抬的長桌板（擋整條走道，要滑過去）：兩人站在走道外側（±2.5 公尺），
      // 用靠桌子那一側的手從側面托住桌板兩端；桌板兩端停在手的位置，身體和桌板不重疊（R10）
      root.position.x = 0;
      const STAND = 2.5;
      const REACH = 0.9;
      const half = STAND - REACH;
      const lift = new THREE.Group();
      const top = box(half * 2, 0.07, 0.8, 0xe2a865);
      top.position.set(0, 1.08, 0);
      const edge = box(half * 2, 0.05, 0.05, 0xb9773f);
      edge.position.set(0, 1.03, -0.38);
      lift.add(top, edge);
      for (const sx of [-1, 1]) {
        const leg = box(0.06, 0.32, 0.06, 0x8a6a48);
        leg.position.set(sx * (half - 0.12), 0.88, 0.3);
        lift.add(leg);
      }
      // 桌板放到兩人手的高度（手掌下緣：同事 A 約 1.25、比較高的同事 B 約 1.33 公尺），兩端各自托在手上
      lift.position.y = 0.175;
      lift.rotation.z = -0.025;
      root.add(lift);
      base.lift = lift;
      for (const [k, ex] of [STAND, -STAND].entries()) {
        const carrier = make(k === 0 ? "coworkerA" : "coworkerB");
        carrier.baseX = ex;
        carrier.baseYaw = Math.PI;
        root.add(carrier.root, carrier.shadow);
        // 面向主角時，畫面左邊（+x）那位用左手往內托、右邊那位用右手
        const holder = { id: `${id}c${k}`, root: carrier.root, char: carrier, action: k === 0 ? "carryL" : "carryR", t: k * 0.4 };
        carriers.set(holder.id, holder);
      }
    } else if (o.kind === "banner") {
      // 會議通知布條：兩根立桿掛一條橫幅，底部 1.0 公尺（要滑過去）
      root.position.x = 0;
      for (const ex of [2.4, -2.4]) {
        const pole = part(new THREE.CylinderGeometry(0.05, 0.05, 2.3, 8), 0x8a93a3) as THREE.Mesh;
        pole.position.set(ex, 1.15, 0);
        const foot = part(new THREE.CylinderGeometry(0.28, 0.3, 0.06, 14), 0x56606c) as THREE.Mesh;
        foot.position.set(ex, 0.03, 0);
        root.add(pole, foot);
      }
      const lift = new THREE.Group();
      const cloth = box(4.8, 0.7, 0.04, 0x2f6fd6);
      cloth.position.y = 1.4;
      const stripe = part(new THREE.BoxGeometry(4.5, 0.12, 0.05), 0xffb020, { outline: false }) as THREE.Mesh;
      stripe.position.set(0, 1.28, -0.01);
      const dots = [-1.5, -0.5, 0.5, 1.5].map((dx) => {
        const dot = part(new THREE.BoxGeometry(0.5, 0.16, 0.05), 0xffffff, { outline: false }) as THREE.Mesh;
        dot.position.set(dx, 1.52, -0.01);
        return dot;
      });
      lift.add(cloth, stripe, ...dots);
      root.add(lift);
      base.lift = lift;
    } else if (o.kind === "rope") {
      // 紅絲絨排隊欄杆：兩根金色立柱，紅繩最低 0.9 公尺（要滑過去）
      root.position.x = 0;
      const posts = ends.map((ex) => {
        const post = part(new THREE.CylinderGeometry(0.05, 0.05, 1.0, 10), 0xc9a24a) as THREE.Mesh;
        post.position.set(ex, 0.5, 0);
        const knob = part(new THREE.SphereGeometry(0.08, 10, 8), 0xe0bb5c) as THREE.Mesh;
        knob.position.set(ex, 1.02, 0);
        const foot = part(new THREE.CylinderGeometry(0.2, 0.22, 0.05, 14), 0xc9a24a) as THREE.Mesh;
        foot.position.set(ex, 0.025, 0);
        root.add(post, knob, foot);
        return ex;
      });
      const curve = new THREE.QuadraticBezierCurve3(new THREE.Vector3(posts[0], 0.98, 0), new THREE.Vector3((posts[0] + posts[1]) / 2, 0.82, 0), new THREE.Vector3(posts[1], 0.98, 0));
      const ropeMesh = part(new THREE.TubeGeometry(curve, 16, 0.04, 6), 0xc22a3a) as THREE.Mesh;
      root.add(ropeMesh);
    } else {
      const type =
        o.kind === "chatter" ? (o.variant ? "coworkerB" : "coworkerA") : o.kind === "crosser" ? "coworkerA" : o.kind === "cart" || o.kind === "pusher" ? "cleaner" : "commuter";
      const char = make(type);
      char.baseX = x;
      char.baseYaw = Math.PI;
      scene.add(char.root, char.shadow);
      // 角色自己有根節點；這個 actor 的 root 只當資料用
      scene.remove(root);
      base.root = char.root;
      base.extra = char.shadow;
      base.char = char;
      base.action = o.kind === "chatter" ? "chat" : o.kind === "cart" || o.kind === "pusher" ? "push" : o.kind === "crosser" ? "walk" : "phone";
      // 推車在清潔人員前方 0.82 公尺：人往後站，讓推車本身對準判定的位置
      char.root.position.z = o.kind === "cart" ? o.z + CART_AHEAD : o.z;
    }
    return base;
  }

  function makeGaze(zone: (typeof LAYOUT.gazes)[number]): Actor {
    const root = new THREE.Group();
    root.position.set(0, 0, zone.z);
    scene.add(root);
    const lane = new THREE.Mesh(
      // 和判定同寬：視線那一整條線（|x − 線| < 0.5 線寬，F3）
      new THREE.PlaneGeometry(LANE_WIDTH_M, zone.length),
      new THREE.MeshBasicMaterial({ color: 0xffe066, transparent: true, opacity: 0.38, depthWrite: false }),
    );
    lane.rotation.x = -Math.PI / 2;
    lane.position.set(0, 0.03, zone.length / 2);
    root.add(lane);
    // 第 2 段巡視的是專案經理（第 26 題），站在走道右側、玻璃會議室前面（不穿進玻璃，R10）
    const boss = make("pm");
    boss.baseX = -2.6;
    boss.baseYaw = -Math.PI / 2 + 0.3;
    boss.root.position.z = zone.z + zone.length / 2;
    scene.add(boss.root, boss.shadow);
    const actor: Actor = { id: `g${zone.id}`, root, extra: boss.root, char: boss, action: "patrol", t: 0 };
    actor.update = (_time, _now) => {
      const clock = session.sim.clockSeconds;
      const l = gazeLane(zone, clock);
      lane.position.x = wx(l);
      boss.baseYaw = Math.atan2(wx(l) - boss.baseX, 4) + (reducedMotion ? 0 : 0);
    };
    return actor;
  }

  /**
   * 電梯廳盡頭的電梯（3 部，一條線一部）：前面是不鏽鋼門，門後是 3 公尺深、亮著燈的車廂，車廂另一頭的門通到大廳。
   * 門輪流開（openDoorLane）；擠進開著的那部，門在身後關上，換段介紹時樓層數字往下跳（搭電梯下樓），出發時兩邊的門打開跑進大廳。
   * 沒擠上就站在門前等下一班，等完那部的門打開。鏡頭從電梯上方越過時把整組收起來，不會擋住畫面。
   */
  function makeDoors(door: (typeof LAYOUT.doors)[number]): Actor {
    const root = new THREE.Group();
    root.position.set(0, 0, door.z);
    scene.add(root);
    const H = 3.2;
    const DOOR_H = 2.45;
    const OPEN_W = 1.24;
    const wood = 0xc98a4e;
    const steel = 0xc9ced6;
    const frameColor = 0x8d949e;
    const add = (mesh: THREE.Object3D, x: number, y: number, z: number) => {
      mesh.position.set(x, y, z);
      root.add(mesh);
      return mesh;
    };
    // 前後兩面牆：車廂開口之外的部分、門上方的橫楣
    for (const face of [0, ELEVATOR_DEPTH]) {
      for (const [x0, x1] of [
        [-4.7, -2.05],
        [-0.77, -0.63],
        [0.63, 0.77],
        [2.05, 4.7],
      ] as const)
        add(box(x1 - x0, H, 0.2, wood), (x0 + x1) / 2, H / 2, face);
      add(box(9.4, H - DOOR_H, 0.2, wood), 0, (H + DOOR_H) / 2, face);
      // 前面那面牆一路蓋到天花板：從電梯廳看不到電梯後面
      if (face === 0) add(box(9.4, 6.4 - H, 0.2, wood), 0, (6.4 + H) / 2, face);
    }
    add(box(9.4, 0.12, ELEVATOR_DEPTH + 0.2, 0x8a5a30), 0, H + 0.06, ELEVATOR_DEPTH / 2);
    // 車廂之間的隔牆、車廂內部（米色、有燈，看起來是亮的）
    const lit = (color: number) => new THREE.MeshBasicMaterial({ color });
    for (const x of [-0.7, 0.7, -2.05, 2.05]) add(new THREE.Mesh(new THREE.BoxGeometry(0.12, H, ELEVATOR_DEPTH), lit(0xe9d3b0)), x, H / 2, ELEVATOR_DEPTH / 2);
    const cars = [-1, 0, 1].map((lane) => {
      const x = wx(lane);
      add(new THREE.Mesh(new THREE.PlaneGeometry(1.3, ELEVATOR_DEPTH), lit(0xd9c4a0)), x, 0.02, ELEVATOR_DEPTH / 2).rotation.x = -Math.PI / 2;
      add(new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.04, 2.2), lit(0xfff6dc)), x, DOOR_H + 0.4, ELEVATOR_DEPTH / 2);
      // 門框
      for (const face of [0, ELEVATOR_DEPTH]) {
        add(box(0.08, DOOR_H, 0.26, frameColor), x - 0.66, DOOR_H / 2, face);
        add(box(0.08, DOOR_H, 0.26, frameColor), x + 0.66, DOOR_H / 2, face);
        add(box(1.4, 0.08, 0.26, frameColor), x, DOOR_H, face);
      }
      // 門片：前後各兩片，往兩邊滑開
      const panels = [0, ELEVATOR_DEPTH].map((face) =>
        [-1, 1].map((side) => {
          const panel = add(box(OPEN_W / 2, DOOR_H - 0.04, 0.06, steel), x + (side * OPEN_W) / 4, (DOOR_H - 0.04) / 2, face + (face ? 0.14 : -0.14)) as THREE.Mesh;
          return { panel, side };
        }),
      );
      // 樓層顯示（門上方）
      const canvas = document.createElement("canvas");
      canvas.width = 128;
      canvas.height = 64;
      const tex = new THREE.CanvasTexture(canvas);
      tex.colorSpace = THREE.SRGBColorSpace;
      const sign = add(new THREE.Mesh(new THREE.PlaneGeometry(0.7, 0.35), new THREE.MeshBasicMaterial({ map: tex })), x, DOOR_H + 0.38, -0.11);
      sign.rotation.y = Math.PI;
      return { lane, x, panels, canvas, tex, floor: "", open: [0, 0] };
    });
    const drawFloor = (car: (typeof cars)[number], text: string, going: boolean) => {
      if (car.floor === text) return;
      car.floor = text;
      const g = car.canvas.getContext("2d")!;
      g.fillStyle = "#1c1712";
      g.fillRect(0, 0, 128, 64);
      g.fillStyle = going ? "#ffb020" : "#9be7b4";
      g.font = "bold 40px sans-serif";
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.fillText(text, 78, 34);
      g.beginPath();
      g.moveTo(16, 24);
      g.lineTo(36, 24);
      g.lineTo(26, 42);
      g.fill();
      car.tex.needsUpdate = true;
    };
    const resting = ["7", "12", "3"];
    let rideFrom = -1;
    const actor: Actor = { id: `d${door.id}`, root, t: 0, textures: cars.map((car) => car.tex) };
    actor.update = (_t) => {
      const sim = session.sim;
      const snap = session.getSnapshot();
      const myLane = Math.max(-1, Math.min(1, Math.round(sim.x)));
      const inside = sim.z > door.z - 0.2;
      // 換到大廳那段的介紹畫面＝在電梯裡往下
      const riding = inside && snap.phase === "briefing" && sim.segment === 3;
      const leaving = inside && sim.segment === 3 && snap.phase !== "briefing";
      if (riding && rideFrom < 0) rideFrom = time;
      const waiting = sim.stun?.kind === "door" && !inside;
      const nextArrives = waiting && (sim.stun?.left ?? 0) < TICKS_PER_SECOND * 0.6;
      const openLane = openDoorLane(door, sim.clockSeconds);
      for (const car of cars) {
        const mine = car.lane === myLane;
        // 前門：平常輪流開；擠進去之後在身後關上；等下一班時那部到了才開；出發時打開
        // 等完下一班：自己那部保持開著，直到走進車廂（不會穿過關著的門）
        const boarding = doorRetry && !waiting && !inside;
        const frontOpen = leaving ? mine : inside ? false : waiting ? mine && nextArrives : boarding ? mine : car.lane === openLane;
        const backOpen = leaving && mine;
        [frontOpen, backOpen].forEach((open, face) => {
          car.open[face] += ((open ? 1 : 0) - car.open[face]) * Math.min(1, (reducedMotion ? 1 : 0.25));
          for (const { panel, side } of car.panels[face]) panel.position.x = car.x + side * (OPEN_W / 4 + (OPEN_W / 2) * 0.92 * car.open[face]);
        });
        if (riding && mine) {
          const k = Math.min(1, (time - rideFrom) / 1.2);
          drawFloor(car, `${Math.max(1, Math.round(12 - 11 * k))}`, k < 1);
        } else if (leaving && mine) drawFloor(car, "1", false);
        else drawFloor(car, car.lane === openLane && !inside ? "12" : resting[car.lane + 1], false);
      }
      // 鏡頭快要越過電梯時收起來
      root.visible = camera.position.z < door.z - 0.8 && !afterElevator();
    };
    return actor;
  }

  function makeItem(item: { id: number; z: number; lane: number; kind: string }): Actor {
    const root = new THREE.Group();
    root.position.set(wx(item.lane), 0.9, item.z);
    scene.add(root);
    if (item.kind === "coffee") {
      // 外帶咖啡（照插畫：米白杯身、咖啡色杯蓋、瓦楞杯套）
      const cup = part(new THREE.CylinderGeometry(0.2, 0.15, 0.46, 16), 0xf3e6d3) as THREE.Mesh;
      const sleeve = part(new THREE.CylinderGeometry(0.195, 0.17, 0.2, 16), 0xb8733a, { outline: false }) as THREE.Mesh;
      sleeve.position.y = -0.02;
      const lid = part(new THREE.CylinderGeometry(0.22, 0.22, 0.06, 16), 0x5a3420) as THREE.Mesh;
      lid.position.y = 0.26;
      const dome = part(new THREE.CylinderGeometry(0.16, 0.21, 0.07, 16), 0x5a3420, { outline: false }) as THREE.Mesh;
      dome.position.y = 0.32;
      root.add(cup, sleeve, lid, dome);
    } else if (item.kind === "headphones") {
      // 紅色耳罩式耳機（照插畫：紅色頭帶、黑色耳墊）
      const band = part(new THREE.TorusGeometry(0.27, 0.045, 8, 24, Math.PI), 0xd8322a) as THREE.Mesh;
      band.position.y = 0.05;
      root.add(band);
      for (const side of [-1, 1]) {
        const cup = part(new THREE.CylinderGeometry(0.15, 0.15, 0.1, 16), 0xd8322a) as THREE.Mesh;
        cup.rotation.z = Math.PI / 2;
        cup.position.set(side * 0.27, -0.05, 0);
        const pad = part(new THREE.CylinderGeometry(0.12, 0.12, 0.05, 16), 0x24262c, { outline: false }) as THREE.Mesh;
        pad.rotation.z = Math.PI / 2;
        pad.position.set(side * 0.21, -0.05, 0);
        root.add(cup, pad);
      }
    } else {
      // 勿擾模式：紫色月亮＋黃色光環
      const moon = part(new THREE.SphereGeometry(0.25, 14, 12), 0x6a4fd0) as THREE.Mesh;
      const bite = new THREE.Mesh(new THREE.SphereGeometry(0.2, 12, 10), new THREE.MeshBasicMaterial({ color: 0xfff4c2 }));
      bite.position.set(0.13, 0.08, -0.12);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.36, 0.03, 6, 24), new THREE.MeshBasicMaterial({ color: 0xffe066 }));
      root.add(moon, bite, ring);
    }
    // 光圈：讓玩家在遠處也看得到
    const glow = new THREE.Mesh(
      new THREE.CircleGeometry(0.55, 20),
      new THREE.MeshBasicMaterial({ color: 0xffe066, transparent: true, opacity: 0.45, depthWrite: false }),
    );
    glow.rotation.x = -Math.PI / 2;
    glow.position.y = -0.86;
    root.add(glow);
    const actor: Actor = { id: `i${item.id}`, root, t: item.id };
    actor.update = (time) => {
      root.rotation.y = reducedMotion ? 0.4 : time * 2;
      root.position.y = 0.9 + (reducedMotion ? 0 : Math.sin(time * 3) * 0.08);
    };
    return actor;
  }

  /** 公司大門：玻璃帷幕中間一座旋轉門（金屬頂蓋、弧形玻璃側牆、四片會轉的玻璃門片），門外是街口 */
  function makeFinish(): Actor {
    const root = new THREE.Group();
    const z = LAYOUT.total;
    root.position.set(0, 0, z);
    scene.add(root);
    // 門體（頂蓋、玻璃、門片）：鏡頭從頂蓋上方越過時收起來，不會有一大片頂蓋塞滿畫面
    const drum = new THREE.Group();
    root.add(drum);
    const R = 2.2;
    const H = 2.9;
    const metal = 0xb79a6a;
    // 頂蓋與地面圓盤
    const cap = part(new THREE.CylinderGeometry(R + 0.15, R + 0.15, 0.4, 40), metal) as THREE.Mesh;
    cap.position.y = H + 0.2;
    drum.add(cap);
    const ring = new THREE.Mesh(new THREE.CylinderGeometry(R + 0.05, R + 0.05, 0.03, 40), new THREE.MeshBasicMaterial({ color: 0x8a7350 }));
    ring.position.y = 0.015;
    drum.add(ring);
    // 弧形玻璃側牆（左右各一段，前後是出入口）
    const glassMat = new THREE.MeshLambertMaterial({ color: 0xbfe3f2, transparent: true, opacity: 0.2, side: THREE.DoubleSide, depthWrite: false });
    for (const start of [Math.PI * 0.2, Math.PI * 1.2]) {
      const wall = new THREE.Mesh(new THREE.CylinderGeometry(R, R, H, 32, 1, true, start, Math.PI * 0.6), glassMat);
      wall.position.y = H / 2;
      drum.add(wall);
      for (const a of [start, start + Math.PI * 0.6]) {
        const post = part(new THREE.CylinderGeometry(0.06, 0.06, H, 8), metal) as THREE.Mesh;
        post.position.set(Math.sin(a) * R, H / 2, Math.cos(a) * R);
        drum.add(post);
      }
    }
    // 四片門片
    const rotor = new THREE.Group();
    drum.add(rotor);
    const center = part(new THREE.CylinderGeometry(0.1, 0.1, H, 10), metal) as THREE.Mesh;
    center.position.y = H / 2;
    rotor.add(center);
    const wingGlass = new THREE.MeshLambertMaterial({ color: 0xd7eef8, transparent: true, opacity: 0.25, side: THREE.DoubleSide, depthWrite: false });
    for (let i = 0; i < 4; i++) {
      const wing = new THREE.Group();
      wing.rotation.y = (i * Math.PI) / 2;
      const pane = new THREE.Mesh(new THREE.PlaneGeometry(R - 0.15, H - 0.2), wingGlass);
      pane.position.set((R - 0.15) / 2 + 0.1, H / 2, 0);
      wing.add(pane);
      for (const [px, py, w, h] of [
        [R / 2, H - 0.08, R - 0.1, 0.08],
        [R / 2, 0.08, R - 0.1, 0.08],
        [R - 0.08, H / 2, 0.08, H],
      ] as const) {
        const bar = part(new THREE.BoxGeometry(w, h, 0.06), metal, { box: 1.04 }) as THREE.Mesh;
        bar.position.set(px, py, 0);
        wing.add(bar);
      }
      rotor.add(wing);
    }
    // 門外的人行道、斑馬線、路燈
    const sidewalk = new THREE.Mesh(new THREE.PlaneGeometry(16, 6), new THREE.MeshLambertMaterial({ color: 0x9c98a6 }));
    sidewalk.rotation.x = -Math.PI / 2;
    sidewalk.position.set(0, 0.01, 4);
    root.add(sidewalk);
    for (let i = -3; i <= 3; i++) {
      const stripe = new THREE.Mesh(new THREE.PlaneGeometry(0.7, 4), new THREE.MeshBasicMaterial({ color: 0xf2f2f2 }));
      stripe.rotation.x = -Math.PI / 2;
      stripe.position.set(i * 1.3, 0.02, 9.5);
      root.add(stripe);
    }
    for (const side of [-1, 1]) {
      const pole = part(new THREE.CylinderGeometry(0.07, 0.09, 4, 8), 0x2f3540) as THREE.Mesh;
      pole.position.set(side * 5, 2, 6);
      const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.3, 12, 10), new THREE.MeshBasicMaterial({ color: 0xffe2a0 }));
      lamp.position.set(side * 5, 4.1, 6);
      root.add(pole, lamp);
    }
    const actor: Actor = { id: "finish", root, t: 0 };
    actor.update = (time) => {
      // 門片跟著主角轉：主角永遠在兩片門片正中間（離門片 45°），穿過時不會撞到門片或中間的軸（R10）
      const dz = Math.max(-6, Math.min(6, runnerAt.z - z));
      const rx = Math.abs(runnerAt.x) < 0.05 ? DOOR_PATH_X : runnerAt.x;
      rotor.rotation.y = Math.atan2(-dz, rx) - Math.PI / 4;
      void time;
      drum.visible = camera.position.z < z - 3.4;
    };
    return actor;
  }

  const spots: Actor[] = [];
  const makeSpot = (z: number, side: number, type: string): Actor => {
    const char = make(type);
    // 站在走道邊、桌椅與沙發前面（不和佈景重疊，R10）
    char.baseX = side * 2.4;
    char.baseYaw = side > 0 ? Math.PI / 2 + 0.4 : -Math.PI / 2 - 0.4;
    char.root.position.z = z;
    scene.add(char.root, char.shadow);
    return { id: `s${z}`, root: char.root, extra: char.shadow, char, action: "chat", t: z };
  };

  /** 移除一個物件並釋放資源：本體、陰影或另外掛的模型（專案經理）、自己的貼圖 */
  function removeActor(actor: Actor) {
    scene.remove(actor.root);
    dispose(actor.root);
    if (actor.extra) {
      scene.remove(actor.extra);
      dispose(actor.extra);
    }
    if (actor.char && actor.char.shadow !== actor.extra) {
      scene.remove(actor.char.shadow);
      dispose(actor.char.shadow);
    }
    for (const texture of actor.textures ?? []) texture.dispose();
  }

  /** 現在鏡頭附近該有哪些物件：進入範圍才建立 */
  function sync(z: number) {
    const near = (objectZ: number) => objectZ > z - 12 && objectZ < z + 70;
    const want = new Set<string>();
    for (const o of LAYOUT.obstacles) {
      const id = `o${o.id}`;
      if (!near(o.z)) continue;
      want.add(id);
      if (!actors.has(id)) actors.set(id, makeObstacle(o));
    }
    for (const gaze of LAYOUT.gazes) {
      const id = `g${gaze.id}`;
      if (!near(gaze.z + gaze.length / 2)) continue;
      want.add(id);
      if (!actors.has(id)) actors.set(id, makeGaze(gaze));
    }
    for (const door of LAYOUT.doors) {
      const id = `d${door.id}`;
      if (!near(door.z)) continue;
      want.add(id);
      if (!actors.has(id)) actors.set(id, makeDoors(door));
    }
    for (const item of session.run.items) {
      const id = `i${item.id}`;
      if (!near(item.z) || hidden.has(id)) continue;
      want.add(id);
      if (!actors.has(id)) actors.set(id, makeItem(item));
    }
    for (const spot of LAYOUT.events) {
      const id = `s${spot.z}`;
      if (!near(spot.z)) continue;
      want.add(id);
      if (!actors.has(id)) actors.set(id, makeSpot(spot.z + 4, spot.segment === 0 ? 1 : -1, spot.segment === 0 ? "coworkerA" : "commuter"));
    }
    if (near(LAYOUT.total)) {
      want.add("finish");
      if (!actors.has("finish")) actors.set("finish", makeFinish());
    }
    for (const [id, actor] of actors) {
      if (want.has(id)) continue;
      for (const key of carriers.keys()) if (key.startsWith(`${id}c`)) carriers.delete(key);
      removeActor(actor);
      actors.delete(id);
    }
  }

  const hidden = new Set<string>();
  void spots;

  // ---- 粒子（衝出大門的彩帶），同時最多 FX.maxParticles 個 ----
  let confetti: THREE.Points | null = null;
  let confettiVel: Float32Array | null = null;
  let particleCount = 0;
  function burst(z: number) {
    if (reducedMotion || confetti) return;
    const count = FX.maxParticles;
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    confettiVel = new Float32Array(count * 3);
    const palette = [0xe8762d, 0xffc83d, 0x4fd69c, 0x8fb0ff, 0xff8a57].map((c) => new THREE.Color(c));
    for (let i = 0; i < count; i++) {
      positions.set([0, 1.5, z], i * 3);
      confettiVel.set([(Math.random() - 0.5) * 4, 4 + Math.random() * 3, (Math.random() - 0.3) * 3], i * 3);
      const c = palette[i % palette.length];
      colors.set([c.r, c.g, c.b], i * 3);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    confetti = new THREE.Points(geometry, new THREE.PointsMaterial({ size: 0.22, vertexColors: true, fog: false }));
    particleCount = count;
    scene.add(confetti);
  }

  // ---- 每一格更新 ----
  let theme = -1;
  let pausedDrawn = false;
  let raf = 0;
  let last = 0;
  let time = 0;
  let finishAt = -1;
  /** 搭電梯的轉場門已經關上：只畫大廳，電梯廳和電梯不再出現。
   *  轉場的計時在 session（snapshot.ride），和畫面上的電梯門同一個時鐘，不會門還沒關緊就換景 */
  const afterElevator = () => {
    const snap = session.getSnapshot();
    return session.sim.segment >= 3 && (snap.ride === null || snap.ride >= ELEVATOR_RIDE.close);
  };
  /** 沒擠上電梯、正在等下一班或剛等完（自己那部要開著讓主角走進去） */
  let doorRetry = false;
  /** 穿過旋轉門走哪一側（0：還沒進引導區） */
  let doorSide = 0;
  /** 主角在畫面上的位置（旋轉門用來對齊門片） */
  const runnerAt = { x: 0, z: 0 };
  let finishFrom = { z: 0, x: 0 };
  let caughtAt = -1;
  let bossCatch: Char | null = null;

  function applyTheme(segment: number) {
    if (theme === segment) return;
    theme = segment;
    const look = LOOKS[segment];
    (scene.fog as THREE.Fog).color.setHex(look.fog);
    (scene.background as THREE.Color).setHex(look.fog);
    hemi.color.setHex(look.sky);
    hemi.groundColor.setHex(look.ground);
    sun.color.setHex(look.sun);
    sun.position.set(...look.sunPos);
  }

  /**
   * 障礙每格的位置：會動的障礙照 obstacleAt 移動（R6）；被撞到之後讓開（R10）：
   * 布條、桌板往上收，東西滑到走道外側，人等拉住或跌倒的動作做完再走到走道外側。
   */
  function placeObstacle(actor: Actor, playerZ: number) {
    const o = actor.obstacle!;
    const char = actor.char;
    const hit = actor.hitAt === undefined ? -1 : time - actor.hitAt;
    if (MOVING.has(o.kind) && hit < 0) {
      const at = obstacleAt(o, playerZ);
      if (char) {
        char.baseX = wx(at.x);
        char.root.position.z = at.z;
        const moving = Math.abs(at.x - o.lane) > 0.01;
        if (o.kind === "walker") {
          char.baseYaw = Math.PI;
          actor.action = at.z > o.z + 0.05 ? "walk" : "phone";
        } else {
          const dirX = wx(o.lane) - wx(o.from ?? o.lane) > 0 ? 1 : -1;
          char.baseYaw = o.kind === "crosser" && !moving ? Math.PI : (dirX * Math.PI) / 2;
          actor.action = o.kind === "pusher" ? "push" : moving ? "walk" : "chat";
          // 推進來的推車：推車本身（在人前方 0.82 公尺）對準判定的位置
          if (o.kind === "pusher") char.baseX = wx(at.x) - dirX * CART_AHEAD;
        }
      }
      return;
    }
    if (hit < 0) return;
    // 低空障礙（桌板、布條、欄杆）被撞到後留在原位，不會浮起來；主角爬起來之後彎身鑽過去（見主角的動作）
    if (SLIDEABLE.has(o.kind)) return;
    if (char && o.kind === "pusher") {
      // 推進來的推車被撞到：連人帶車照原方向繼續推出這條線（推車不會跳位）
      const dirX = wx(o.lane) - wx(o.from ?? o.lane) > 0 ? 1 : -1;
      const k = Math.min(1, Math.max(0, (hit - 0.3) / 0.6));
      char.baseX = wx(o.lane) - dirX * CART_AHEAD + dirX * LANE_WIDTH_M * 1.2 * k * k * (3 - 2 * k);
      char.baseYaw = (dirX * Math.PI) / 2;
      actor.action = "push";
      return;
    }
    if (char) {
      // 人：拉住或跌倒的動作做完，往旁邊讓半條線（中間那條線往畫面左邊讓）
      const k = Math.min(1, Math.max(0, (hit - 0.75) / 0.4));
      const eased = k * k * (3 - 2 * k);
      const fromX = wx(o.lane);
      const side = fromX < -0.1 ? -1 : 1;
      char.baseX = fromX + side * STEP_ASIDE * eased;
      if (k > 0 && k < 1) {
        char.baseYaw = side > 0 ? Math.PI / 2 : -Math.PI / 2;
        actor.action = "walk";
      } else if (k >= 1) {
        char.baseYaw = Math.PI;
        actor.action = "phone";
      }
      return;
    }
    // 東西：被撞翻後縮小消失（不會擋在主角接下來要跑過的地方）
    const k = Math.min(1, Math.max(0, (hit - 0.2) / 0.35));
    actor.root.scale.setScalar(Math.max(0.001, 1 - k * k));
    actor.root.rotation.z = 0.35 * k;
  }

  const poseOf = (action: string, t: number) => {
    const a = ACTIONS[action] ?? ACTIONS.run;
    return a.fn(reducedMotion ? a.still * 2 : t);
  };

  function frame(now: number) {
    raf = requestAnimationFrame(frame);
    const elapsed = last ? (now - last) / 1000 : 0;
    last = now;
    // 動畫每格最多走 0.05 秒（卡頓時動作不會一下跳太多）；模擬用真實經過的時間（session 自己最多補 0.25 秒），
    // 畫面很卡時脫身限時也不會被拉長
    const dt = Math.min(0.05, elapsed);
    if (!session.getSnapshot().paused) time += dt;
    // 遊戲時間由場景的畫面更新推動（和精準停車一樣）；暫停、段落介紹、結算時 session 自己不前進
    session.update(elapsed);
    const sim = session.sim;
    const snap = session.getSnapshot();
    // 結算畫面完全蓋住場景、暫停時畫面不動：不用一直繪製（省電，也不拖慢頁面其他工作）
    if (snap.phase === "final") return;
    if (snap.paused) {
      if (pausedDrawn) return;
      pausedDrawn = true;
    } else pausedDrawn = false;
    const segment = Math.min(sim.segment, 3);
    // 燈光也等電梯門關上才換成大廳
    applyTheme(segment === 3 && !afterElevator() ? 2 : segment);

    const finishing = snap.phase === "finishing";
    const caught = sim.caught;
    // 衝出大門後主角繼續跑出門外、轉身歡呼；被主管追上時主管從背後抓住主角
    let z = sim.z;
    let x = wx(sim.x);
    // 衝出大門：從目前的位置平順地跑過旋轉門、跑到門外 8 公尺處停下（不瞬移）
    let outside = 0;
    if (finishing) {
      if (finishAt < 0) {
        finishAt = time;
        // 從上一格畫面上的位置接著跑（接近旋轉門時已經偏離中心），不會橫向瞬移
        finishFrom = { z: sim.z, x: runnerAt.x };
      }
      outside = Math.min(1, (time - finishAt) / 1.5);
      const k = 1 - (1 - outside) ** 2;
      z = finishFrom.z + (LAYOUT.total + 8 - finishFrom.z) * k;
      // 穿過旋轉門之前維持偏離中心的路線，出了門才回到中間
      x = finishFrom.x * (1 - Math.min(1, Math.max(0, (z - LAYOUT.total - 2.6) / 3)));
    } else if (sim.segment === 3) {
      // 接近旋轉門：走偏離中心 0.8 公尺的路線，從兩片門片之間穿過去（不撞中間的軸、不穿過玻璃，R10）
      const k = Math.min(1, Math.max(0, (5 - (LAYOUT.total - z)) / 3));
      // 進入引導區時決定走哪一側，之後固定（換線也不會在兩側之間跳）
      if (k <= 0) doorSide = 0;
      else if (doorSide === 0) doorSide = x < -0.2 ? -1 : 1;
      const target = doorSide * DOOR_PATH_X;
      x += (target - x) * k;
    }
    runnerAt.x = x;
    runnerAt.z = z;
    sync(z);

    // 進到大廳那段（主角在電梯車廂裡）後，等轉場的電梯門關上才切換場景
    environment.update(z, segment, afterElevator());

    // 主角
    const vx = dt > 0 ? (x - lastX) / dt : 0;
    lastX = x;
    let action = "run";
    if (snap.phase === "briefing") action = "ready";
    else if (finishing) action = outside < 0.8 ? "run" : "cheer";
    else if (caught) action = "held";
    else if (sim.stun?.kind === "held") action = "held";
    else if (sim.stun?.kind === "trip") action = "trip";
    else if (sim.stun) action = "ready";
    else if (sim.jumpTick > 0) action = "jump";
    else if (sim.slideTick > 0) action = "slide";
    // 低空障礙（R10）：撞到後障礙留在原位，主角爬起來後彎身鑽過去；滑過去的也一樣，
    // 滑行姿勢往後仰、頭在腳後方，所以頭離開障礙底下（sim.ducking）之前都保持彎身，最後一小段才站起來。
    // 這段期間按跳，模擬會先排隊、鑽出來才跳，不會從障礙底下跳穿桌板
    let duckT = -1;
    if ((action === "run" || action === "slide") && sim.ducking) {
      const left = sim.duckUntil - z;
      const obstacleZ = sim.duckUntil - DUCK_UNDER_M;
      const down = action === "slide" ? 1 : Math.min(1, Math.max(0, (z - (obstacleZ - DUCK_BEFORE_M)) / 0.3));
      const rise = Math.min(1, Math.max(0, 1 - left / DUCK_RISE_M));
      if (down > 0) {
        duckT = rise > 0 ? 0.52 + rise * 0.08 : down < 1 ? 0.06 * down : 0.3;
        action = "slide";
      }
    }
    // 擠進電梯的那一下
    const elevator = LAYOUT.doors[0];
    if (action === "run" && elevator && sim.segment === 2 && sim.z > elevator.z - 1.2 && sim.z < elevator.z + 1) action = "board";
    if (action !== runnerAction) {
      runnerAction = action;
      runnerT = 0;
    }
    runnerT += snap.paused ? 0 : dt * (snap.coffee ? 1.4 : 1);
    let pose;
    if (action === "jump") {
      // 跳躍進度對應動作表裡「滯空」的那一段（0.5 秒）；高度改成上升快、頂端停留久的弧線，
      // 判定窗口（滯空中段）前後半個障礙長度都在腳下，跳過紙箱、椅子不穿模（R10）
      pose = ACTIONS.jump.fn((0.16 + sim.jumpProgress * 0.5) * 1.3);
      pose.y = 1.15 * Math.sqrt(Math.max(0, Math.sin(Math.PI * sim.jumpProgress)));
    } else if (action === "slide") {
      // 自己滑行照滑行進度；撞到後鑽過去照經過障礙的位置（中間那段完全彎下）
      pose = ACTIONS.slide.fn(duckT >= 0 ? duckT : sim.slideProgress * 0.6);
    } else if (action === "run") {
      pose = poseOf("run", runnerT);
      pose.roll = Math.max(-0.3, Math.min(0.3, -vx * 0.045));
    } else pose = poseOf(action, runnerT);
    runner.baseX = x;
    // 跑出門外後轉身面向鏡頭歡呼
    runner.baseYaw = finishing ? Math.PI * Math.min(1, Math.max(0, (outside - 0.75) / 0.25)) : 0;
    apply(runner, pose);
    runner.root.position.z = z;
    runner.shadow.position.z += z;

    // 其他物件
    // 搭電梯的轉場門關上之前，大廳的障礙、道具、終點都不畫（不靠牆擋，和佈景同一個換景條件）
    const hideLobby = !afterElevator();
    const lobbyStart = LAYOUT.segments[3]?.start ?? Infinity;
    for (const actor of actors.values()) {
      actor.t += snap.paused ? 0 : dt;
      actor.update?.(actor.t, now);
      if (actor.obstacle) placeObstacle(actor, sim.z);
      // 被超過的障礙、同事、道具：快經過鏡頭前就收起來，不會有一大顆頭塞滿畫面下方
      if (actor.id[0] !== "d") {
        let visible = /^[ois]/.test(actor.id) ? actor.root.position.z > z - 3 : true;
        if (hideLobby && actor.root.position.z >= lobbyStart) visible = false;
        actor.root.visible = visible;
        if (actor.extra) actor.extra.visible = visible;
      }
      if (actor.char && actor.action) {
        const holds = actor.obstacle && (actor.obstacle.kind === "chatter" || actor.obstacle.kind === "crosser");
        const p = poseOf(actor.hitAt !== undefined && holds && time - actor.hitAt < 1.2 ? "grab" : actor.action, actor.t);
        apply(actor.char, p);
        const refZ = actor.char === undefined ? 0 : actor.root.position.z;
        actor.char.shadow.position.z += refZ;
        if (actor.id.startsWith("g")) {
          const gaze = LAYOUT.gazes.find((g) => `g${g.id}` === actor.id)!;
          actor.char.root.position.z = gaze.z + gaze.length / 2 + Math.sin(actor.t * 0.7) * 2.5;
        }
      }
    }
    for (const carrier of carriers.values()) {
      carrier.t += snap.paused ? 0 : dt;
      apply(carrier.char!, poseOf(carrier.action ?? "carryL", carrier.t));
    }

    // 主管從後面追（R2、F4）：距離低於 35 時出現在主角身後的畫面下緣，越近越靠近主角；追上時從背後抓住主角
    const chasing = (snap.phase === "running" && sim.chase < CHASE.warnBelow) || caught;
    if (chasing && !bossCatch) {
      bossCatch = make("boss");
      bossCatch.baseYaw = 0;
      scene.add(bossCatch.root, bossCatch.shadow);
    }
    if (bossCatch) {
      bossCatch.root.visible = bossCatch.shadow.visible = chasing;
      if (chasing) {
        if (caught && caughtAt < 0) caughtAt = time;
        const behind = caught ? 0.95 : 1.1 + (Math.max(0, sim.chase) / CHASE.warnBelow) * 1.8;
        const side = x > 0.3 ? -0.75 : 0.75;
        bossCatch.baseX = x + side;
        apply(bossCatch, poseOf(caught ? "grab" : "rush", time));
        bossCatch.root.position.z = z - behind;
        bossCatch.shadow.position.z += bossCatch.root.position.z;
      }
    }

    // 彩帶
    if (finishing && z > LAYOUT.total + 2.5) burst(LAYOUT.total + 3);
    if (confetti && confettiVel) {
      const pos = confetti.geometry.getAttribute("position") as THREE.BufferAttribute;
      for (let i = 0; i < pos.count; i++) {
        confettiVel[i * 3 + 1] -= 9 * dt;
        pos.setXYZ(i, pos.getX(i) + confettiVel[i * 3] * dt, Math.max(0, pos.getY(i) + confettiVel[i * 3 + 1] * dt), pos.getZ(i) + confettiVel[i * 3 + 2] * dt);
      }
      pos.needsUpdate = true;
    }

    // 鏡頭：在主角後上方，一點點跟著左右移動（位置與俯角由 resize 依畫面比例決定）。
    // 衝出大門時照樣跟著主角，從旋轉門頂蓋上方越過去，稍微靠近、升高一點，看主角在門外轉身歡呼（只往上不往下，避免下墜感）
    const settle = finishing ? 1 - (1 - outside) ** 2 : 0;
    const camZ = z - rig.back + 1.5 * settle;
    const height = rig.height + 0.7 * settle;
    const ahead = 12;
    camera.position.set(x * (reducedMotion ? 0 : 0.45), height, camZ);
    camera.lookAt(x * (reducedMotion ? 0 : 0.2), height - Math.tan(rig.pitch) * ahead - 0.3 * settle, camZ + ahead);
    renderer.render(scene, camera);
  }

  /** 鏡頭位置：主角後方多遠、多高，往下看幾度 */
  const rig = { back: 7.4, height: 4.3, pitch: Math.atan(3.3 / 16.4) };
  function resize() {
    // 暫停中換尺寸（轉手機、全螢幕）：畫布會被清掉，下一格要重畫一次（模擬與轉場時間仍然凍結）
    pausedDrawn = false;
    const w = parent.clientWidth || 1;
    const h = parent.clientHeight || 1;
    renderer.setSize(w, h, false);
    const aspect = w / h;
    camera.aspect = aspect;
    // 比較寬的視窗要把鏡頭視角收窄，不然三條線會變得太小；
    // 比 3:4 更細長的手機畫面固定水平視角（和 3:4 時一樣寬），多出來的高度往上下延伸，三條線不會被切掉
    const HALF = Math.tan(((55 / 2) * Math.PI) / 180) * 0.75;
    camera.fov = aspect > 0.9 ? 46 : aspect >= 0.75 ? 55 : (2 * Math.atan(HALF / aspect) * 180) / Math.PI;
    camera.updateProjectionMatrix();
    if (aspect < 0.75) {
      // 直式手機（設計稿 A1～A6 的構圖）：鏡頭高一點、近一點，遠方消失點在畫面上方約 38%、主角在下方約 73%，
      // 主角身後露出的地板少，被超過的東西很快離開畫面；三條線在主角身旁仍完整
      const t = Math.tan(((camera.fov / 2) * Math.PI) / 180);
      rig.back = 6.2;
      rig.height = 5;
      rig.pitch = Math.atan(0.24 * t);
    } else {
      rig.back = 7.4;
      rig.height = 4.3;
      rig.pitch = Math.atan(3.3 / 16.4);
    }
  }
  resize();

  // 佈景都是程式建的，不用等圖片下載；下一格才開始畫，讓畫面元件先掛好
  queueMicrotask(() => {
    if (disposed.value) return;
    applyTheme(session.sim.segment >= 3 && !afterElevator() ? 2 : Math.min(session.sim.segment, 3));
    raf = requestAnimationFrame(frame);
    options.onReady();
  });

  /** 同一個種子重新開始（R、暫停選單）：清掉上一局的物件、撿過的道具、衝出大門與被追上的狀態、彩帶 */
  function resetRun() {
    for (const actor of actors.values()) removeActor(actor);
    actors.clear();
    carriers.clear();
    hidden.clear();
    finishAt = -1;
    caughtAt = -1;
    doorSide = 0;
    doorRetry = false;
    if (confetti) {
      scene.remove(confetti);
      confetti.geometry.dispose();
      (confetti.material as THREE.Material).dispose();
      confetti = null;
      confettiVel = null;
    }
    particleCount = 0;
    if (bossCatch) bossCatch.root.visible = bossCatch.shadow.visible = false;
    runnerAction = "ready";
    runnerT = 0;
  }

  function onSimEvent(event: SimEvent) {
    if ((event as { type: string }).type === "restart") {
      resetRun();
      return;
    }
    if (event.type === "door") doorRetry = !event.passed;
    if (event.type === "hit" || event.type === "pickup") {
      const id = event.type === "hit" ? `o${event.id}` : `i${event.id}`;
      if (event.type === "pickup") {
        hidden.add(id);
        const actor = actors.get(id);
        if (actor) {
          scene.remove(actor.root);
          dispose(actor.root);
          actors.delete(id);
        }
      } else {
        const actor = actors.get(id);
        if (actor) {
          actor.hitAt = time;
        }
      }
    }
  }

  const headBox = new THREE.Box3();
  const headPoint = new THREE.Vector3();
  /** 找出這次突發事件是誰在說話：主管找目前這段離主角最近的視線區，其他找這段的事件點 */
  function speakerOf(pool: LinePool): THREE.Object3D | null {
    const sim = session.sim;
    if (pool === "boss") {
      let best: { root: THREE.Object3D; d: number } | null = null;
      for (const zone of LAYOUT.gazes) {
        const actor = actors.get(`g${zone.id}`);
        if (zone.segment !== sim.segment || !actor?.extra) continue;
        const d = Math.abs(zone.z + zone.length / 2 - sim.z);
        if (!best || d < best.d) best = { root: actor.extra, d };
      }
      return best?.root ?? null;
    }
    const spot = LAYOUT.events.find((item) => item.pool === pool && item.segment === sim.segment);
    return spot ? (actors.get(`s${spot.z}`)?.root ?? null) : null;
  }
  function speakerAnchor(pool: LinePool) {
    const root = speakerOf(pool);
    if (!root) return null;
    headBox.setFromObject(root);
    if (headBox.isEmpty()) return null;
    headBox.getCenter(headPoint);
    headPoint.y = headBox.max.y + 0.15;
    headPoint.project(camera);
    // 在鏡頭後面或離開畫面太遠就不跟著角色
    if (headPoint.z > 1 || Math.abs(headPoint.x) > 1.2 || Math.abs(headPoint.y) > 1.2) return null;
    return { x: (headPoint.x + 1) / 2, y: (1 - headPoint.y) / 2 };
  }

  return {
    destroy() {
      disposed.value = true;
      cancelAnimationFrame(raf);
      for (const actor of actors.values()) removeActor(actor);
      actors.clear();
      // 佈景由自己的資源管理釋放（先移出場景，後面遍歷場景時不會再釋放一次）
      environment.dispose();
      dispose(scene);
      renderer.dispose();
      // 馬上釋放 WebGL context，重複進出遊戲不會累積（H7）
      renderer.forceContextLoss();
      renderer.domElement.remove();
    },
    refresh: resize,
    onSimEvent,
    speakerAnchor,
    get particles() {
      return particleCount;
    },
  };
}

export { JUMPABLE, DOOR_STEP_SECONDS };
