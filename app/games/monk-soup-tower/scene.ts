import * as THREE from "three";
import { blocksView, drawCamera, followFactor, outwardOf, walkCamera, type CameraPose } from "@/lib/games/monk-soup-tower/camera";
import { CAMERA, DECAL, ENDING, FADE, FX, MECH, QUALITY, TEMP, TICKS, TOWER } from "@/lib/games/monk-soup-tower/config";
import {
  advanceShow,
  beginShow,
  fallSettled,
  MONK_SCALE,
  monkFallPose,
  fallStartOf,
  safeCamera,
  rotBoxesOf,
  spawnDebris,
  startFall,
  stepDebris,
  World,
  type Debris,
  type FallStart,
  type FallShow,
  type FallState,
} from "@/lib/games/monk-soup-tower/fall";
import { buildTowerGeometry, type TowerGeometry } from "@/lib/games/monk-soup-tower/geometry";
import { groundAt, windOn, type Layout, type Vec2 } from "@/lib/games/monk-soup-tower/layouts";
import { sampleAt, walkTimeline, type Path } from "@/lib/games/monk-soup-tower/path";
import type { MonkSession, Phase, SessionEvent } from "@/lib/games/monk-soup-tower/session";
import { monkPose } from "@/lib/games/monk-soup-tower/sim";
import { buildMonk, type MonkModel } from "./monk-model";
import { HAZE, buildTower, debrisMesh, disposeTree, goalRing, puddleMesh, soupDecal, type TowerModel } from "./tower-model";

/**
 * 和尚端湯上塔的 3D 場景（three.js，第 3 版）。場景是遊戲的時鐘：每一格呼叫 session.update，
 * 再依 session 的狀態擺和尚、鏡頭、路線、腳印、風、湯漬。判定都在 lib/games/monk-soup-tower（純邏輯），這裡只負責畫出來。
 *
 * 鏡頭（F4、F5、G1、G5、G7）：
 * - 畫線（draw、ready）：整層近俯視；這層的屋頂與上面的樓層藏起來（F15）
 * - 出發後（walk）：0.7 秒移到和尚身後的低角度跟拍，之後用每秒 3 的指數平滑跟著和尚
 * - 開始一層（intro）：從下一層繞塔螺旋上升 1.6 秒
 * - 摔下去（falling）：正面特寫 → 跟著往下掉，看他沒入雲海（墜落物理在 fall.ts，鏡頭不會進到任何物體裡，R6）
 * - 送達塔頂（summit）：拉到塔外，塔剎發光
 * 走路時擋在鏡頭和和尚之間的柱子 0.1 秒內淡到 25%（F6）。
 * 減少動態效果時鏡頭直接切換、沒有湯滴與墜落演出（G6），風線只出現、不滑動。
 */
export type SceneStats = {
  calls: number;
  triangles: number;
  shadows: boolean;
  pixelRatio: number;
  drops: number;
  maxDrops: number;
  decals: number;
  /** 畫面上的腳印秒數標籤數（B24） */
  ticks: number;
  /** 現在淡掉的柱子數（F6） */
  faded: number;
  /** 這層的屋頂與上面的樓層有沒有畫出來（F15） */
  upper: boolean;
  /** 墜落演出：開始後的秒數；沒有在摔是 null */
  fall: number | null;
  /** 鏡頭的位置與看的點（測試 F4、F5 用） */
  camera: { pos: [number, number, number]; fov: number };
  /** 墜落鏡頭硬切的時間（墜落開始後的秒數；G7：開始時切到正面、0.55 秒切到塔外）與場景回報 landed 的時間（performance.now） */
  fallCuts: number[];
  /** 硬切發生在墜落開始後的第幾格（1 是第一格） */
  fallCutFrames: number[];
  /** 每次硬切那一格鏡頭移動的距離 */
  fallCutJumps: number[];
  landedAt: number | null;
  /** 場景時鐘（每格最多 0.1 秒，暫停不走）與回報 landed 時的場景時鐘：G7 的「0.6 秒」用這個量 */
  clock: number;
  landedClock: number | null;
};

/** 畫線時的風聲預演（音量 30%，M6）；走路時的風聲由 session 的 gust 事件發出 */
export type MechSound = "wind-gust";

export type SceneHandle = {
  destroy(): void;
  refresh(): void;
  /** 畫面上的一點（client 座標）對應到這一層地面的哪裡；在地面外回傳 null */
  pick(clientX: number, clientY: number): Vec2 | null;
  /** 畫線中的預覽（還沒放開）與筆尖位置 */
  setDraft(points: Vec2[] | null, tip: Vec2 | null): void;
  setReducedMotion(reduced: boolean): void;
  /** 這一層地面上的一點在畫面上的位置（client 座標）；自動測試用來畫線 */
  project(point: Vec2): { x: number; y: number };
  /**
   * 用遊戲同一套場景拍一張圖（開發掛勾用：封面、主視覺、成績圖背景，H1）。
   * 指定鏡頭與輸出尺寸，畫一格後還原；pos／target 是這一層的座標。
   */
  capture(shot: { width: number; height: number; pos: [number, number, number]; target: [number, number, number]; fov: number; type?: string; quality?: number }): string;
  readonly stats: SceneStats;
};

export type SceneOptions = {
  parent: HTMLElement;
  session: () => MonkSession;
  reducedMotion: boolean;
  onEvents(events: SessionEvent[]): void;
  /** 畫線時風開始吹（預演，音量 30%） */
  onMech(name: MechSound, drawing: boolean): void;
  onFrame(): void;
  onReady(): void;
  onError(): void;
};

const INK = 0xe8401f;
const ease = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

type Drop = { mesh: THREE.Mesh; vx: number; vy: number; vz: number; life: number };
type Decal = { group: THREE.Group; steamMat: THREE.MeshBasicMaterial; born: number };
type Pose = { pos: THREE.Vector3; target: THREE.Vector3; fov: number };
type Fall = { start: FallStart; state: FallState | null; show: FallShow | null; out: Vec2; real: number; landed: boolean; bowl: THREE.Object3D; drops: THREE.InstancedMesh; landedAt: number | null; landedClock: number | null };
type Piece = { debris: Debris; mesh: THREE.Mesh; owned: boolean };

/** 墜落一開始的慢動作：物理時間前 0.25 秒用 0.45 倍速（畫面上約 0.55 秒，ENDING.fallCloseSeconds） */

export function createScene(options: SceneOptions): SceneHandle {
  const { parent } = options;
  let reduced = options.reducedMotion;
  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: "high-performance" });
  } catch (error) {
    console.error(error);
    options.onError();
    return {
      destroy() {},
      refresh() {},
      pick: () => null,
      setDraft() {},
      setReducedMotion() {},
      capture: () => "",
      project: () => ({ x: 0, y: 0 }),
      stats: { calls: 0, triangles: 0, shadows: false, pixelRatio: 1, drops: 0, maxDrops: 0, decals: 0, ticks: 0, faded: 0, upper: false, fall: null, camera: { pos: [0, 0, 0], fov: 0 }, fallCuts: [], fallCutFrames: [], fallCutJumps: [], landedAt: null, clock: 0, landedClock: null },
    };
  }
  let pixelRatio = Math.min(window.devicePixelRatio || 1, QUALITY.maxPixelRatio);
  renderer.setPixelRatio(pixelRatio);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.domElement.style.cssText = "position:absolute;inset:0;width:100%;height:100%;display:block;touch-action:none";
  renderer.domElement.setAttribute("aria-hidden", "true");
  parent.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(HAZE);
  scene.fog = new THREE.Fog(HAZE, 50, 330);
  const camera = new THREE.PerspectiveCamera(36, 1, 0.1, 2000);
  scene.add(new THREE.HemisphereLight(0xdfe8ef, 0x5a5346, 1.0));
  const sun = new THREE.DirectionalLight(0xfff0da, 2.7);
  sun.castShadow = true;
  sun.shadow.mapSize.set(QUALITY.shadowMapSize, QUALITY.shadowMapSize);
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 0.025;
  Object.assign(sun.shadow.camera, { left: -8, right: 8, top: 8, bottom: -8, near: 1, far: 60 });
  sun.position.set(-8, 14, 7);
  sun.target.position.set(0, 0, 0);
  scene.add(sun, sun.target);

  const monk: MonkModel = buildMonk(true);
  scene.add(monk.group);

  // ---- 這一層：塔（和墜落物理共用的幾何）、水窪、湯漬、終點 ----
  let tower: TowerModel | null = null;
  let geo: TowerGeometry | null = null;
  let world: World | null = null;
  let walkWorld: World | null = null;
  let floorGroup: THREE.Group | null = null;
  let builtFor: { tower: unknown; index: number } | null = null;
  let decals: Decal[] = [];
  let decalCount = 0;
  let layout: Layout;
  let clock = 0;
  let pieces: Piece[] = [];

  function buildFloor(session: MonkSession) {
    if (tower) {
      scene.remove(tower.group);
      disposeTree(tower.group);
    }
    if (floorGroup) {
      scene.remove(floorGroup);
      disposeTree(floorGroup);
    }
    clearPieces();
    clearFall();
    layout = session.layout;
    geo = buildTowerGeometry(session.tower.floors, session.index);
    world = new World(geo);
    // 走路時藏起來的部分（目前這層腰高以上的牆）不擋鏡頭
    walkWorld = new World(geo, ["upper"]);
    tower = buildTower(geo, renderer.shadowMap.enabled);
    scene.add(tower.group);
    floorGroup = new THREE.Group();
    for (const p of layout.puddles) floorGroup.add(puddleMesh(layout, p));
    floorGroup.add(goalRing(layout));
    windGroup = buildWind(layout);
    if (windGroup) floorGroup.add(windGroup.mesh);
    scene.add(floorGroup);
    decals = [];
    decalCount = 0;
    builtFor = { tower: session.tower, index: session.index };
    clearRibbons();
    clearTicks();
    pathBuilt = null;
    ticksFor = null;
    windWas = false;
    monk.reset();
  }

  // ---- 路線：朱紅毛筆筆觸，起筆略粗、收筆漸細；走過的部分變淡（F13） ----
  const inkMat = new THREE.MeshBasicMaterial({ color: INK, fog: false, transparent: true, opacity: 1, depthWrite: false, side: THREE.DoubleSide });
  const inkDone = new THREE.MeshBasicMaterial({ color: INK, fog: false, transparent: true, opacity: 0.3, depthWrite: false, side: THREE.DoubleSide });
  const haloMat = new THREE.MeshBasicMaterial({ color: 0xfff6e8, fog: false, transparent: true, opacity: 0.4, depthWrite: false, side: THREE.DoubleSide });
  const ribbons: THREE.Mesh[] = [];
  let pathBuilt: Path | null = null;
  let doneAt = -1;

  function clearRibbons() {
    for (const mesh of ribbons) {
      scene.remove(mesh);
      mesh.geometry.dispose();
    }
    ribbons.length = 0;
  }

  /** 沿著點列做一條帶狀網格。width 是半寬；taper 決定起筆與收筆的粗細 */
  function ribbon(points: { x: number; z: number; y: number; t: number }[], width: number, mat: THREE.Material, order: number) {
    if (points.length < 2) return;
    const pos: number[] = [];
    const idx: number[] = [];
    for (let i = 0; i < points.length; i++) {
      const p = points[i]!;
      const a = points[Math.max(0, i - 1)]!;
      const b = points[Math.min(points.length - 1, i + 1)]!;
      let tx = b.x - a.x;
      let tz = b.z - a.z;
      const len = Math.hypot(tx, tz) || 1;
      tx /= len;
      tz /= len;
      const taper = Math.min(1, p.t / 0.04) * Math.min(1, Math.max(0.15, (1 - p.t) / 0.12));
      const w = width * (0.55 + 0.45 * taper) * (1 + 0.12 * Math.sin(p.t * 47));
      pos.push(p.x - tz * w, p.y, p.z + tx * w, p.x + tz * w, p.y, p.z - tx * w);
      if (i < points.length - 1) {
        const k = i * 2;
        idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    geometry.setIndex(idx);
    const mesh = new THREE.Mesh(geometry, mat);
    mesh.renderOrder = order;
    scene.add(mesh);
    ribbons.push(mesh);
  }

  function pathPoints(path: Path, from: number, to: number) {
    const out: { x: number; z: number; y: number; t: number }[] = [];
    const step = 0.06;
    const n = Math.max(2, Math.ceil((to - from) / step));
    for (let i = 0; i <= n; i++) {
      const s = from + ((to - from) * i) / n;
      const p = sampleAt(path, s);
      out.push({ x: p.x, z: p.z, y: groundAt(layout, p).height + 0.03, t: path.length > 0 ? s / path.length : 0 });
    }
    return out;
  }

  function buildPathRibbons(path: Path, walked: number) {
    clearRibbons();
    ribbon(pathPoints(path, 0, path.length), 0.17, haloMat, 1);
    if (walked > 0.02) ribbon(pathPoints(path, 0, walked), 0.13, inkDone, 3);
    if (walked < path.length - 0.02) ribbon(pathPoints(path, walked, path.length), 0.13, inkMat, 3);
    pathBuilt = path;
    doneAt = walked;
  }

  // ---- 腳印與秒數（B24）：畫好線後每走 1 秒一對小腳印＋秒數標籤，標籤在線外側；出發後收掉 ----
  const footMat = new THREE.MeshBasicMaterial({ color: 0x23302d, fog: false, transparent: true, opacity: 0.85, depthWrite: false });
  const footGeo = new THREE.CircleGeometry(1, 12).rotateX(-Math.PI / 2);
  // 腳印一個 InstancedMesh、秒數標籤合成一個 mesh（數字圖集），整組只花 2 個 draw call（H8）
  const TICK_MAX = 40;
  const tickGroup = new THREE.Group();
  scene.add(tickGroup);
  const feet = new THREE.InstancedMesh(footGeo, footMat, TICK_MAX * 2);
  feet.count = 0;
  feet.renderOrder = 4;
  feet.frustumCulled = false;
  tickGroup.add(feet);
  const ATLAS_COLS = 8;
  const labelAtlas = (() => {
    const cell = 64;
    const canvas = document.createElement("canvas");
    canvas.width = cell * ATLAS_COLS;
    canvas.height = cell * (TICK_MAX / ATLAS_COLS);
    const g = canvas.getContext("2d")!;
    g.font = "900 36px Nunito, system-ui, sans-serif";
    g.textAlign = "center";
    g.textBaseline = "middle";
    for (let n = 1; n <= TICK_MAX; n++) {
      const cx = ((n - 1) % ATLAS_COLS) * cell + cell / 2;
      const cy = Math.floor((n - 1) / ATLAS_COLS) * cell + cell / 2;
      g.fillStyle = "rgba(244,247,245,0.94)";
      g.beginPath();
      g.arc(cx, cy, 28, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = "#23302d";
      g.fillText(String(n), cx, cy + 3);
    }
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    return texture;
  })();
  const labelMat = new THREE.MeshBasicMaterial({ map: labelAtlas, fog: false, transparent: true, depthWrite: false, depthTest: false });
  const labels = new THREE.Mesh(new THREE.BufferGeometry(), labelMat);
  labels.renderOrder = 6;
  labels.frustumCulled = false;
  tickGroup.add(labels);
  let ticksFor: Path | null = null;
  let tickCount = 0;
  function clearTicks() {
    feet.count = 0;
    labels.geometry.dispose();
    labels.geometry = new THREE.BufferGeometry();
    labels.visible = false;
    tickCount = 0;
  }
  const tickMatrix = new THREE.Matrix4();
  const tickQuat = new THREE.Quaternion();
  const tickPos = new THREE.Vector3();
  const tickScale = new THREE.Vector3();
  function buildTicks(path: Path) {
    clearTicks();
    ticksFor = path;
    // 標籤正對畫線鏡頭（畫線時鏡頭不動）
    camera.updateMatrixWorld();
    const right = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0);
    const up = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 1);
    const positions: number[] = [];
    const uvs: number[] = [];
    const index: number[] = [];
    // 每走 1 秒的位置：和模擬同一套加減速規則（B25）
    const { marks } = walkTimeline(path);
    for (const [k, s] of marks.entries()) {
      const n = k + 1;
      if (s > path.length - 0.2 || n > TICK_MAX) break;
      const p = sampleAt(path, s);
      const y = groundAt(layout, p).height;
      const h = Math.atan2(p.tx, p.tz);
      for (const side of [-1, 1]) {
        tickQuat.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, h);
        tickPos.set(p.x + p.tz * 0.07 * side, y + 0.04, p.z - p.tx * 0.07 * side);
        tickScale.set(0.055, 1, 0.09);
        feet.setMatrixAt(feet.count++, tickMatrix.compose(tickPos, tickQuat, tickScale));
      }
      // 標籤放在線的外側（離塔心遠的那一邊）；在塔中央附近放左手邊
      let nx = -p.tz;
      let nz = p.tx;
      if (Math.hypot(p.x, p.z) > 1.2 && nx * p.x + nz * p.z < 0) {
        nx = -nx;
        nz = -nz;
      }
      const c = new THREE.Vector3(p.x + nx * TICKS.labelOffset, y + 0.25, p.z + nz * TICKS.labelOffset);
      const half = 0.21;
      const base = positions.length / 3;
      for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
        positions.push(c.x + (right.x * sx + up.x * sy) * half, c.y + (right.y * sx + up.y * sy) * half, c.z + (right.z * sx + up.z * sy) * half);
      }
      const col = (n - 1) % ATLAS_COLS;
      const row = Math.floor((n - 1) / ATLAS_COLS);
      const rows = TICK_MAX / ATLAS_COLS;
      const u0 = col / ATLAS_COLS;
      const u1 = (col + 1) / ATLAS_COLS;
      const v1 = 1 - row / rows;
      const v0 = 1 - (row + 1) / rows;
      uvs.push(u0, v0, u1, v0, u1, v1, u0, v1);
      index.push(base, base + 1, base + 2, base, base + 2, base + 3);
      tickCount += 1;
    }
    feet.instanceMatrix.needsUpdate = true;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(index);
    labels.geometry.dispose();
    labels.geometry = geo;
    labels.visible = tickCount > 0;
  }

  // 畫線中的預覽與筆尖（E1）
  let draft: Vec2[] | null = null;
  let draftDirty = false;
  const tip = new THREE.Mesh(
    new THREE.RingGeometry(0.1, 0.16, 24).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: 0x23302d, fog: false, transparent: true, opacity: 0.85, depthWrite: false }),
  );
  tip.renderOrder = 7;
  tip.visible = false;
  scene.add(tip);

  function buildDraft() {
    clearRibbons();
    pathBuilt = null;
    if (!draft || draft.length < 2) return;
    let total = 0;
    const lengths = [0];
    for (let i = 1; i < draft.length; i++) lengths.push((total += Math.hypot(draft[i]!.x - draft[i - 1]!.x, draft[i]!.z - draft[i - 1]!.z)));
    const points = draft.map((p, i) => ({ x: p.x, z: p.z, y: groundAt(layout, p).height + 0.03, t: total > 0 ? Math.min(0.85, lengths[i]! / Math.max(total, 3)) : 0 }));
    ribbon(points, 0.17, haloMat, 1);
    ribbon(points, 0.13, inkMat, 3);
  }

  // ---- 湯滴（G2）：固定上限的物件池 ----
  const dropMat = new THREE.MeshStandardMaterial({ color: 0xc7862e, roughness: 0.3 });
  const dropGeo = new THREE.SphereGeometry(0.03, 8, 6);
  const drops: Drop[] = [];
  let maxDrops = 0;
  function spawnDrops(dx: number, dz: number, count = 6) {
    if (reduced) return;
    const origin = new THREE.Vector3();
    monk.bowl.getWorldPosition(origin);
    for (let i = 0; i < count && drops.length < FX.maxDrops; i++) {
      const mesh = new THREE.Mesh(dropGeo, dropMat);
      mesh.position.copy(origin).add(new THREE.Vector3(0, 0.1, 0));
      const spread = (i - (count - 1) / 2) * 0.25;
      drops.push({ mesh, vx: dx * 1.4 - dz * spread, vy: 1.4 + (i % 3) * 0.3, vz: dz * 1.4 + dx * spread, life: FX.dropSeconds });
      scene.add(mesh);
    }
    maxDrops = Math.max(maxDrops, drops.length);
  }
  function updateDrops(dt: number) {
    for (let i = drops.length - 1; i >= 0; i--) {
      const d = drops[i]!;
      d.life -= dt;
      d.vy -= 9 * dt;
      d.mesh.position.x += d.vx * dt;
      d.mesh.position.y += d.vy * dt;
      d.mesh.position.z += d.vz * dt;
      if (d.life <= 0) {
        scene.remove(d.mesh);
        drops.splice(i, 1);
      }
    }
  }

  // ---- 腐板塌掉、欄杆撞斷：方塊變成會掉下去的碎片（R5） ----
  function clearPieces() {
    for (const p of pieces) {
      scene.remove(p.mesh);
      p.mesh.geometry.dispose();
      (p.mesh.material as THREE.Material).dispose();
    }
    pieces = [];
  }
  /** owned：碎片由墜落演出的 stepFall 推進，這裡只同步網格 */
  function addPieces(list: Debris[], owned = false) {
    if (!geo || !tower) return;
    for (const debris of list) {
      tower.hideBox(debris.boxId);
      const mesh = debrisMesh(geo.boxes[debris.boxId]!, debris.size, renderer.shadowMap.enabled);
      scene.add(mesh);
      pieces.push({ debris, mesh, owned });
    }
  }
  function updatePieces(dt: number) {
    if (!world || pieces.length === 0) return;
    if (dt > 0)
      stepDebris(
        world,
        pieces.filter((p) => !p.owned).map((p) => p.debris),
        dt,
      );
    for (const p of pieces) {
      const b = p.debris.body;
      p.mesh.position.set(b.pos.x, b.pos.y, b.pos.z);
      p.mesh.quaternion.set(b.q.x, b.q.y, b.q.z, b.q.w);
    }
  }

  // ---- 風（B17、B18，第 4、5 層）：吹的時候一道道白色細線順著風向滑過風區 ----
  type Wind = { mesh: THREE.InstancedMesh; mat: THREE.MeshBasicMaterial; spots: { x: number; y: number; z: number; dx: number; dz: number; len: number; v: number }[] };
  let windGroup: Wind | null = null;
  let windWas = false;
  function buildWind(l: Layout): Wind | null {
    if (l.wind.length === 0) return null;
    const mat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, depthWrite: false, fog: false });
    const spots: Wind["spots"] = [];
    let seed = 5;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (const zone of l.wind) {
      const r = zone.rect;
      for (let i = 0; i < 18; i++) spots.push({ x: r.x0 + rnd() * (r.x1 - r.x0), y: 0.25 + rnd() * 1.6, z: r.z0 + rnd() * (r.z1 - r.z0), dx: zone.dx, dz: zone.dz, len: Math.max(r.x1 - r.x0, r.z1 - r.z0), v: 3 + rnd() * 3 });
    }
    const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(0.014, 0.014, 0.9), mat, spots.length);
    mesh.renderOrder = 4;
    mesh.frustumCulled = false;
    return { mesh, mat, spots };
  }
  const windMatrix = new THREE.Matrix4();
  const windQuat = new THREE.Quaternion();
  const windPos = new THREE.Vector3();
  const windScale = new THREE.Vector3(1, 1, 1);
  const windAxis = new THREE.Vector3(0, 1, 0);
  function updateWind(session: MonkSession) {
    if (!windGroup) return;
    const t = session.mechClock ?? 0;
    const phase = livePhase(session);
    const drawing = phase === "draw" || phase === "ready";
    const running = drawing || phase === "walk";
    const on = running && windOn(t);
    if (on && !windWas && drawing && session.phase !== "paused") options.onMech("wind-gust", true);
    windWas = on;
    windGroup.mat.opacity = on ? 0.55 : 0;
    if (!on) return;
    windGroup.spots.forEach((s, i) => {
      // 吹的時候細線順著風向滑過；減少動態效果時只留細線、不滑動
      const slide = reduced ? 0 : (((t * s.v) / s.len + i * 0.137) % 1) * 2.4 - 1.2;
      windQuat.setFromAxisAngle(windAxis, Math.atan2(s.dx, s.dz));
      windMatrix.compose(windPos.set(s.x + s.dx * slide, s.y, s.z + s.dz * slide), windQuat, windScale);
      windGroup!.mesh.setMatrixAt(i, windMatrix);
    });
    windGroup.mesh.instanceMatrix.needsUpdate = true;
  }

  // ---- 墜落（R1–R9、G7）：物理在 fall.ts，這裡照物理的結果擺和尚、碗、湯滴、碎片 ----
  let fall: Fall | null = null;
  const fallDropGeo = new THREE.SphereGeometry(0.03, 6, 4);
  function clearFall() {
    if (!fall) return;
    scene.remove(fall.bowl, fall.drops);
    fall.drops.dispose();
    fall = null;
    monk.reset();
  }
  function beginFall(session: MonkSession, event: Extract<SessionEvent, { type: "fall" }>) {
    if (!world || !geo) return;
    const start: FallStart = fallStartOf(geo, event);
    const rho = Math.hypot(event.x, event.z) || 1;
    const out = outwardOf({ x: event.x, z: event.z }, { x: event.x / rho, z: event.z / rho });
    const bowl = monk.bowlMesh.clone();
    bowl.scale.setScalar(MONK_SCALE);
    const drops = new THREE.InstancedMesh(fallDropGeo, dropMat, 10);
    drops.frustumCulled = false;
    scene.add(bowl, drops);
    fall = { start, state: null, show: null, out, real: 0, landed: false, bowl, drops, landedAt: null, landedClock: null };
    if (reduced) {
      // 減少動態效果：不演墜落，畫面停住、淡出後直接結算
      bowl.visible = false;
      drops.visible = false;
      return;
    }
    // 塌掉的板子如果前一格已經自己開始掉，交給墜落演出重新接管
    const handed = new Set(start.rotBoxes ?? []);
    if (handed.size > 0) {
      for (const p of pieces.filter((item) => handed.has(item.debris.boxId))) {
        scene.remove(p.mesh);
        p.mesh.geometry.dispose();
        (p.mesh.material as THREE.Material).dispose();
      }
      pieces = pieces.filter((item) => !handed.has(item.debris.boxId));
    }
    fall.state = startFall(world, start);
    // 墜落演出：物理步數、慢動作、硬切與鏡頭檢查都在 lib 的 advanceShow（和 R7 測試同一份流程）
    fall.show = beginShow(fall.state, start, out, { pos: [pose.pos.x, pose.pos.y, pose.pos.z], target: [pose.target.x, pose.target.y, pose.target.z], fov: pose.fov });
    // 碎片由 stepFall 推進，場景只同步網格（不再另外 stepDebris，第 2 輪 B2）
    addPieces(fall.state.debris, true);
    void session;
  }
  const fallMatrix = new THREE.Matrix4();
  const fallQuat = new THREE.Quaternion();
  const fallScale = new THREE.Vector3(1, 1, 1);
  const fallPos = new THREE.Vector3();
  function updateFall(session: MonkSession, dt: number) {
    if (!fall) return;
    fall.real += dt;
    const state = fall.state;
    if (!state || !fall.show) return;
    // 暫停時 dt = 0：演出不往前
    if (dt > 0) advanceShow(fall.show, dt);
    if (!fall.landed && fallSettled(state)) {
      fall.landed = true;
      fall.landedAt = performance.now();
      fall.landedClock = clock;
      session.landed();
    }
    const pose = monkFallPose(state);
    monk.group.position.set(pose.feet.x, pose.feet.y, pose.feet.z);
    monk.group.quaternion.set(pose.q.x, pose.q.y, pose.q.z, pose.q.w);
    monk.fall(state.time, state.limbs, state.phase);
    // 獨立的碗：碰撞球的中心在碗底上方 0.04
    const b = state.bowl;
    fallQuat.set(b.q.x, b.q.y, b.q.z, b.q.w);
    fall.bowl.quaternion.copy(fallQuat);
    fall.bowl.position.set(b.pos.x, b.pos.y, b.pos.z).sub(fallPos.set(0, 0.04 * MONK_SCALE, 0).applyQuaternion(fallQuat));
    state.drops.forEach((d, i) => {
      fallMatrix.compose(fallPos.set(d.pos.x, d.pos.y, d.pos.z), fallQuat.identity(), fallScale.setScalar(d.alive ? 1 : 0));
      fall!.drops.setMatrixAt(i, fallMatrix);
    });
    fall.drops.instanceMatrix.needsUpdate = true;
  }

  // ---- 事件 ----
  let departFrom: Pose | null = null;
  let walkBlend = 1;
  function onEvents(session: MonkSession, events: SessionEvent[]) {
    if (!builtFor || builtFor.tower !== session.tower || builtFor.index !== session.index) buildFloor(session);
    for (const event of events) {
      if (event.type === "decal" && floorGroup) {
        const { decal } = event;
        const made = soupDecal(decal.x, decal.z, decal.r, groundAt(layout, decal).height);
        floorGroup.add(made.group);
        decals.push({ group: made.group, steamMat: made.steamMat, born: clock });
        decalCount += 1;
      } else if (event.type === "spill") {
        spawnDrops(event.dx, event.dz);
        monk.ouch();
      } else if (event.type === "near") {
        // 往哪一邊晃：危險在和尚的右手邊就往左晃（看起來像往後縮）
        const at = session.sim ? monkPose(session.sim) : null;
        // 差一點的位置就是和尚的位置：往外緣那一邊（離塔心遠的一側）晃
        const side = at ? Math.sign(at.x * -at.tz + at.z * at.tx) || 1 : 1;
        monk.startle(side);
      } else if (event.type === "collapse" && world && geo) {
        // 腐板塌掉：兩截板子往下掉（和尚還在上面的話，接著就是 fall 事件）
        const at = session.sim ? monkPose(session.sim) : null;
        const from = at ? { x: at.x, z: at.z, tx: at.tx, tz: at.tz } : { x: 0, z: 0, tx: 0, tz: 1 };
        // 和尚跟著摔下去時，板子由墜落演出接管（fall 事件帶 rot，同一個固定步長與慢動作，第 3 輪 B3）；只有衝過去、板子在身後塌掉才在這裡自己掉
        const fallsWith = session.sim?.done === "fall" && session.sim.fall === "rot";
        if (!reduced && !fallsWith) addPieces(spawnDebris(world, rotBoxesOf(geo, event.rot), from, at?.v ?? 1));
        else for (const id of rotBoxesOf(geo, event.rot)) tower?.hideBox(id);
      } else if (event.type === "fall") beginFall(session, event);
      else if (event.type === "floor") clearFall();
      else if (event.type === "depart") {
        // 出發：從現在的畫線鏡頭 0.7 秒移到跟拍（G5）；腳印收掉（B24）
        departFrom = { pos: pose.pos.clone(), target: pose.target.clone(), fov: pose.fov };
        walkBlend = reduced ? 1 : 0;
        out = outwardOf(session.layout.start, outwardOf(session.layout.start, { x: 0, z: 1 }));
        clearTicks();
        ticksFor = null;
      }
    }
  }

  // ---- 鏡頭 ----
  const pose: Pose = { pos: new THREE.Vector3(), target: new THREE.Vector3(), fov: 36 };
  let summitBlend = 0;
  let summitFrom: Pose | null = null;
  /** 走路鏡頭的方向（往塔外）：和尚在殿堂中央附近時沿用上一個方向（F5） */
  let out: Vec2 = { x: 0, z: 1 };

  const toVec = (p: CameraPose): Pose => ({ pos: new THREE.Vector3(...p.pos), target: new THREE.Vector3(...p.target), fov: p.fov });
  const livePhase = (session: MonkSession): Phase => (session.phase === "paused" ? (session.resumePhase ?? "draw") : session.phase);

  function walkPose(session: MonkSession): Pose | null {
    const sim = session.sim;
    if (!sim) return null;
    const p = monkPose(sim);
    out = outwardOf(p, out);
    return toVec(walkCamera(p, p.tx, p.tz, p.y, out));
  }

  function placeCamera(session: MonkSession, dt: number) {
    const drawPose = toVec(drawCamera(camera.aspect || 390 / 844));
    const phase = livePhase(session);
    let goal = drawPose;
    let follow = 1;
    if (phase === "intro") {
      const total = reduced ? CAMERA.climbReducedSeconds : CAMERA.climbSeconds;
      const t = reduced ? 1 : ease(1 - session.introLeft / total);
      const k = 1 - t;
      const p = drawPose.pos.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), k * (-Math.PI / 2));
      p.y -= k * TOWER.levelHeight;
      const target = drawPose.target.clone();
      target.y -= k * TOWER.levelHeight;
      goal = { pos: p, target, fov: drawPose.fov };
      summitBlend = 0;
      summitFrom = null;
    } else if (fall?.show && (phase === "falling" || (phase === "over" && session.result?.outcome === "fall"))) {
      // 墜落鏡頭（硬切、跟拍、safeCamera）已經在 advanceShow 算好
      const cam = fall.show.cam;
      pose.pos.set(...cam.pos);
      pose.target.set(...cam.target);
      pose.fov = cam.fov;
      lastSafe = { x: cam.pos[0], y: cam.pos[1], z: cam.pos[2] };
      applyCamera();
      return;
    } else if (phase === "walk" || phase === "falling" || phase === "spilled") {
      const walk = walkPose(session);
      if (walk) {
        if (walkBlend < 1 && departFrom) {
          walkBlend = Math.min(1, walkBlend + dt / CAMERA.toWalkSeconds);
          const t = ease(walkBlend);
          goal = { pos: departFrom.pos.clone().lerp(walk.pos, t), target: departFrom.target.clone().lerp(walk.target, t), fov: departFrom.fov + (walk.fov - departFrom.fov) * t };
        } else {
          goal = walk;
          follow = reduced ? 1 : followFactor(dt);
        }
      }
    } else if (phase === "summit" || (phase === "over" && session.result?.outcome === "summit")) {
      // 從進入塔頂那一刻的鏡頭插值到塔外（起點固定，暫停時 dt = 0 鏡頭就不動）
      summitFrom ??= { pos: pose.pos.clone(), target: pose.target.clone(), fov: pose.fov };
      summitBlend = reduced ? 1 : Math.min(1, summitBlend + dt / ENDING.summitSeconds);
      const m = monk.group.position;
      const dir = new THREE.Vector2(m.x, m.z);
      if (dir.lengthSq() < 1e-6) dir.set(0, 1);
      dir.normalize();
      const outside = { pos: new THREE.Vector3(m.x + dir.x * 7 + dir.y * 3, m.y + 3.2, m.z + dir.y * 7 - dir.x * 3), target: new THREE.Vector3(m.x * 0.5, m.y + 1.6, m.z * 0.5), fov: 44 };
      if (world) {
        const fixed = world.clearView({ x: m.x, y: m.y + 1.2, z: m.z }, { x: outside.pos.x, y: outside.pos.y, z: outside.pos.z });
        outside.pos.set(fixed.x, fixed.y, fixed.z);
      }
      const t = ease(summitBlend);
      const from = summitFrom;
      goal = { pos: from.pos.clone().lerp(outside.pos, t), target: from.target.clone().lerp(outside.target, t), fov: from.fov + (outside.fov - from.fov) * t };
    } else if (phase === "over") {
      goal = { pos: pose.pos.clone(), target: pose.target.clone(), fov: pose.fov };
    } else {
      walkBlend = 1;
      departFrom = null;
      summitBlend = 0;
      summitFrom = null;
    }
    pose.pos.lerp(goal.pos, follow);
    pose.target.lerp(goal.target, follow);
    pose.fov += (goal.fov - pose.fov) * follow;
    // 走路、過層、送達的鏡頭（含插值的中間點）也做最後檢查；畫線的俯視鏡頭在塔外高處，不用檢查
    if (phase !== "draw") {
      const m = monk.group.position;
      keepClear(phase === "walk" || phase === "spilled" ? walkWorld : world, { x: m.x, y: m.y + 1.0, z: m.z });
    } else lastSafe = null;
    applyCamera();
  }
  /** 鏡頭位置的最後一道檢查（R6）：在物體裡就換到安全的位置 */
  let lastSafe: { x: number; y: number; z: number } | null = null;
  function keepClear(w: World | null, anchor: { x: number; y: number; z: number }) {
    if (!w) return;
    const at = safeCamera(w, { x: pose.pos.x, y: pose.pos.y, z: pose.pos.z }, anchor, lastSafe);
    pose.pos.set(at.x, at.y, at.z);
    lastSafe = at;
  }
  function applyCamera() {
    camera.position.copy(pose.pos);
    camera.lookAt(pose.target);
    if (Math.abs(camera.fov - pose.fov) > 1e-3) {
      camera.fov = pose.fov;
      camera.updateProjectionMatrix();
    }
    // 陰影跟著鏡頭看的地方（墜落時塔和山都很大，陰影只照顧畫面中間）
    sun.target.position.copy(pose.target);
    sun.position.copy(pose.target).add(new THREE.Vector3(-8, 14, 7));
  }

  // ---- 這層的屋頂與上面的樓層（F15）：畫線、走路時藏起來，摔下去、送達、過層時畫出來 ----
  function updateUpper(session: MonkSession) {
    if (!tower) return;
    const phase = livePhase(session);
    tower.upper.visible = phase === "falling" || phase === "summit" || phase === "over" || phase === "intro";
  }

  // ---- 擋住和尚的柱子（F6）：0.1 秒內淡到 25%，離開後恢復 ----
  let faded = 0;
  function fadePosts(session: MonkSession, dt: number) {
    if (!tower) return;
    const phase = livePhase(session);
    const active = phase === "walk" || phase === "spilled";
    const cam = { x: camera.position.x, z: camera.position.z };
    const at = { x: monk.group.position.x, z: monk.group.position.z };
    const rate = dt <= 0 ? 0 : Math.min(1, dt / FADE.seconds);
    faded = 0;
    for (const post of tower.posts) {
      const target = active && blocksView(cam, at, post.at, post.half) ? FADE.opacity : 1;
      const material = post.mesh.material as THREE.MeshStandardMaterial;
      const next = reduced ? target : material.opacity + (target - material.opacity) * rate;
      material.opacity = Math.abs(next - target) < 0.01 ? target : next;
      material.depthWrite = material.opacity > 0.99;
      if (target < 1) faded += 1;
    }
  }

  // ---- 和尚與碗 ----
  function placeMonk(session: MonkSession, dt: number) {
    const sim = session.sim;
    const phase = livePhase(session);
    if (fall?.show && (phase === "falling" || phase === "over")) return;
    monk.group.quaternion.identity();
    if (sim) {
      const p = monkPose(sim);
      monk.group.position.set(p.x, p.y, p.z);
      monk.group.rotation.set(0, Math.atan2(p.tx, p.tz), 0);
      // 送達、灑光、減少動態效果的墜落：停在原地
      const moving = session.phase === "walk";
      monk.walk(dt, moving ? sim.v : 0, sim.lat, sim.lon);
    } else {
      // 還沒畫線：面向沿著迴廊、往終點比較近的那一邊
      const s = layout.start;
      const r = Math.hypot(s.x, s.z) || 1;
      let tx = -s.z / r;
      let tz = s.x / r;
      if (tx * (layout.goal.x - s.x) + tz * (layout.goal.z - s.z) < 0) {
        tx = -tx;
        tz = -tz;
      }
      monk.group.position.set(s.x, groundAt(layout, s).height, s.z);
      monk.group.rotation.set(0, Math.atan2(tx, tz), 0);
      monk.idle(dt);
    }
    // 送達塔頂：面向塔外的鏡頭（G4）
    if (phase === "summit" || (session.result && session.result.outcome === "summit")) {
      const m = monk.group.position;
      monk.group.rotation.set(0, Math.atan2(m.x, m.z), 0);
    }
  }
  function placeSoup(session: MonkSession) {
    const sim = session.sim;
    const fraction = Math.max(0, session.soup) / 1000;
    const heat = Math.max(0, (session.temperature - TEMP.cold) / (TEMP.start - TEMP.cold));
    monk.soup(fraction, heat, sim?.lat ?? 0, sim?.lon ?? 0, clock, reduced);
  }

  // ---- 塔頂（G9）：塔剎發光、四角風鐸搖晃（晃 3 秒漸停；減少動態效果時不晃） ----
  let bellClock = 0;
  function updateSummit(session: MonkSession, dt: number) {
    if (!tower) return;
    const phase = livePhase(session);
    const show = session.floor === 5 && (phase === "summit" || (phase === "over" && session.result?.outcome === "summit"));
    tower.spire.emissiveIntensity = show && !reduced ? 0.9 * Math.sin(Math.min(1, summitBlend) * Math.PI * 0.5) : 0;
    bellClock = show ? bellClock + dt : 0;
    const swing = show && !reduced ? 0.45 * Math.exp(-bellClock / 1.4) : 0;
    tower.bells.forEach((bell, i) => {
      const phaseShift = i * 1.3;
      bell.rotation.x = swing * Math.sin(bellClock * 7 + phaseShift);
      bell.rotation.z = swing * 0.6 * Math.cos(bellClock * 6 + phaseShift);
    });
  }

  // ---- 畫質（H5）：連續 2 秒低於 40 fps 時關陰影、倍率降到 1 ----
  let slowFor = 0;
  let degraded = false;
  function watchFps(dt: number) {
    if (degraded || dt <= 0) return;
    if (dt > 0.5) return;
    if (1 / dt < QUALITY.lowFps) slowFor += dt;
    else slowFor = 0;
    if (slowFor >= QUALITY.lowFpsSeconds) degrade();
  }
  function degrade() {
    degraded = true;
    renderer.shadowMap.enabled = false;
    sun.castShadow = false;
    pixelRatio = 1;
    renderer.setPixelRatio(1);
    resize();
    scene.traverse((object) => {
      const material = (object as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
      for (const item of Array.isArray(material) ? material : material ? [material] : []) item.needsUpdate = true;
    });
  }

  // ---- 迴圈 ----
  let width = 0;
  let height = 0;
  function resize() {
    const w = Math.max(1, parent.clientWidth);
    const h = Math.max(1, parent.clientHeight);
    if (w === width && h === height) return;
    width = w;
    height = h;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }

  let raf = 0;
  let last = 0;
  let disposed = false;
  let readySent = false;
  const stats: SceneStats = { calls: 0, triangles: 0, shadows: true, pixelRatio, drops: 0, maxDrops: 0, decals: 0, ticks: 0, faded: 0, upper: false, fall: null, camera: { pos: [0, 0, 0], fov: 36 }, fallCuts: [], fallCutFrames: [], fallCutJumps: [], landedAt: null, clock: 0, landedClock: null };

  function frame(now: number) {
    if (disposed) return;
    raf = requestAnimationFrame(frame);
    const dt = last === 0 ? 0 : Math.min(0.1, (now - last) / 1000);
    last = now;
    const session = options.session();
    try {
      resize();
      const events = session.update(dt * 1000);
      clock += dt * (session.phase === "paused" ? 0 : 1);
      onEvents(session, events);
      if (draftDirty) {
        draftDirty = false;
        buildDraft();
      }
      if (!draft) {
        const path = session.path;
        if (!path) {
          if (pathBuilt || ribbons.length > 0) clearRibbons();
          pathBuilt = null;
        } else {
          const walked = session.sim?.s ?? 0;
          if (pathBuilt !== path || Math.abs(walked - doneAt) > 0.08) buildPathRibbons(path, walked);
        }
      }
      // 腳印：畫好線、還沒出發時才有
      const phase = livePhase(session);
      const showTicks = (phase === "ready" || phase === "draw") && session.path !== null && !draft;
      if (showTicks && ticksFor !== session.path) buildTicks(session.path!);
      else if (!showTicks && ticksFor) {
        clearTicks();
        ticksFor = null;
      }
      // 暫停時畫面停在原處；差一點的慢動作時和尚的動作也跟著放慢
      const live = session.phase === "paused" ? 0 : dt;
      const slowed = live * (session.phase === "walk" ? session.slowScale : 1);
      placeMonk(session, slowed);
      placeSoup(session);
      updateFall(session, live);
      updatePieces(slowed);
      placeCamera(session, live);
      updateUpper(session);
      fadePosts(session, live);
      updateWind(session);
      updateSummit(session, dt);
      updateDrops(slowed);
      tower?.drift(live);
      for (const decal of decals) {
        const age = clock - decal.born;
        decal.steamMat.opacity = age >= DECAL.steamSeconds ? 0 : 0.45 * (1 - age / DECAL.steamSeconds);
      }
      if (session.phase !== "paused") watchFps(dt);
      else slowFor = 0;
      renderer.render(scene, camera);
      stats.calls = renderer.info.render.calls;
      stats.triangles = renderer.info.render.triangles;
      stats.shadows = renderer.shadowMap.enabled;
      stats.pixelRatio = pixelRatio;
      stats.drops = drops.length;
      stats.maxDrops = maxDrops;
      stats.decals = decalCount;
      stats.ticks = tickCount;
      stats.faded = faded;
      stats.upper = tower?.upper.visible ?? false;
      stats.fall = fall ? fall.real : null;
      stats.fallCuts = fall?.show ? [...fall.show.cuts] : [];
      stats.fallCutFrames = fall?.show ? [...fall.show.cutFrames] : [];
      stats.fallCutJumps = fall?.show ? [...fall.show.cutJumps] : [];
      stats.landedAt = fall?.landedAt ?? null;
      stats.landedClock = fall?.landedClock ?? null;
      stats.clock = clock;
      stats.camera = { pos: [camera.position.x, camera.position.y, camera.position.z], fov: camera.fov };
      options.onEvents(events);
      options.onFrame();
      if (!readySent) {
        readySent = true;
        options.onReady();
      }
    } catch (error) {
      console.error(error);
      disposed = true;
      cancelAnimationFrame(raf);
      options.onError();
    }
  }

  try {
    buildFloor(options.session());
    resize();
    placeCamera(options.session(), 0);
  } catch (error) {
    console.error(error);
    options.onError();
  }
  raf = requestAnimationFrame(frame);

  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  const hit = new THREE.Vector3();

  return {
    get stats() {
      return stats;
    },
    pick(clientX, clientY) {
      const rect = renderer.domElement.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return null;
      ndc.set(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
      camera.updateMatrixWorld();
      raycaster.setFromCamera(ndc, camera);
      // 沿著射線從這層最高的地面（迴旋樓梯頂、架高平台）往下走，第一個碰到地面高度的點就是手指指的地方
      plane.constant = 0;
      if (!raycaster.ray.intersectPlane(plane, hit)) return null;
      const top = Math.max(layout.spiral?.rise ?? 0, layout.platform ? TOWER.platformHeight : 0);
      if (top <= 0) return { x: hit.x, z: hit.z };
      const low = hit.clone();
      plane.constant = -top;
      if (!raycaster.ray.intersectPlane(plane, hit)) return { x: low.x, z: low.z };
      const high = hit.clone();
      const at = new THREE.Vector3();
      const steps = 120;
      for (let i = 0; i <= steps; i++) {
        at.lerpVectors(high, low, i / steps);
        if (at.y <= groundAt(layout, { x: at.x, z: at.z }).height + 1e-3) return { x: at.x, z: at.z };
      }
      return { x: low.x, z: low.z };
    },
    setDraft(points, at) {
      draft = points;
      draftDirty = true;
      if (at) {
        tip.position.set(at.x, groundAt(layout, at).height + 0.045, at.z);
        tip.visible = true;
      } else tip.visible = false;
    },
    setReducedMotion(value) {
      reduced = value;
    },
    project(point) {
      const rect = renderer.domElement.getBoundingClientRect();
      const v = new THREE.Vector3(point.x, groundAt(layout, point).height, point.z).project(camera);
      return { x: rect.left + ((v.x + 1) / 2) * rect.width, y: rect.top + ((1 - v.y) / 2) * rect.height };
    },
    refresh() {
      width = 0;
      resize();
    },
    capture(shot) {
      const saved = { pos: camera.position.clone(), quat: camera.quaternion.clone(), fov: camera.fov, ratio: renderer.getPixelRatio() };
      // 只拍場景：腳印、筆尖、路線都藏起來
      const hidden = [tickGroup, tip, ...ribbons].filter((o) => o.visible);
      for (const o of hidden) o.visible = false;
      renderer.setPixelRatio(1);
      renderer.setSize(shot.width, shot.height, false);
      camera.aspect = shot.width / shot.height;
      camera.fov = shot.fov;
      camera.position.set(...shot.pos);
      camera.lookAt(...shot.target);
      camera.updateProjectionMatrix();
      renderer.render(scene, camera);
      const url = renderer.domElement.toDataURL(shot.type ?? "image/png", shot.quality);
      for (const o of hidden) o.visible = true;
      renderer.setPixelRatio(saved.ratio);
      camera.position.copy(saved.pos);
      camera.quaternion.copy(saved.quat);
      camera.fov = saved.fov;
      width = 0;
      resize();
      return url;
    },
    destroy() {
      disposed = true;
      cancelAnimationFrame(raf);
      clearRibbons();
      clearTicks();
      clearPieces();
      clearFall();
      for (const d of drops) scene.remove(d.mesh);
      drops.length = 0;
      disposeTree(scene);
      for (const item of [inkMat, inkDone, haloMat, dropMat, footMat]) item.dispose();
      labelAtlas.dispose();
      labelMat.dispose();
      labels.geometry.dispose();
      feet.dispose();
      dropGeo.dispose();
      footGeo.dispose();
      fallDropGeo.dispose();
      renderer.dispose();
      // 立刻還給瀏覽器 WebGL context，進出遊戲多次也不會累積（H7）
      renderer.forceContextLoss();
      renderer.domElement.remove();
    },
  };
}

/** 畫線時風聲的音量（M6） */
export const DRAW_MECH_VOLUME = MECH.drawVolume;
