import * as THREE from "three";
import { blocksView, drawCamera, followFactor, outwardOf, walkCamera, type CameraPose } from "@/lib/games/monk-soup-tower/camera";
import { CAMERA, DECAL, ENDING, FADE, FX, MECH, QUALITY, TEMP, TICKS, TOWER, WALK } from "@/lib/games/monk-soup-tower/config";
import { groundAt, hammerAngle, sprayOn, sprayWet, windOn, type Layout, type Vec2 } from "@/lib/games/monk-soup-tower/layouts";
import { sampleAt, type Path } from "@/lib/games/monk-soup-tower/path";
import type { MonkSession, Phase, SessionEvent } from "@/lib/games/monk-soup-tower/session";
import { distanceAt, monkPose } from "@/lib/games/monk-soup-tower/sim";
import { SKY, buildMonk, buildTower, disposeTree, goalRing, puddleMesh, soupDecal, type MonkModel, type TowerModel } from "./tower-model";

/**
 * 和尚端湯上塔的 3D 場景（three.js，第 2 版）。場景是遊戲的時鐘：每一格呼叫 session.update，
 * 再依 session 的狀態擺和尚、鏡頭、路線、腳印、機關、湯漬。判定都在 lib/games/monk-soup-tower（純邏輯），這裡只負責畫出來。
 *
 * 鏡頭（F4、F5、G1、G5）：
 * - 畫線（draw、ready）：整層近俯視（俯角 70°、垂直視角 36°、水平放進 11.5 單位）
 * - 出發後（walk）：0.7 秒移到塔外斜上方跟拍（仰角 52°、距離 12），之後用每秒 4 的指數平滑跟著和尚
 * - 開始一層（intro）：從下一層繞塔螺旋上升 1.6 秒
 * - 送達塔頂（summit）：拉到塔外，鐘晃、塔剎發光
 * 走路時擋在鏡頭和和尚之間的柱子 0.1 秒內淡到 25%（F6）。
 * 減少動態效果時鏡頭直接切換、沒有湯滴與慢動作（G6）；湯面與機關照樣動（是遊戲資訊）。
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
  /** 鏡頭的位置與看的點（測試 F4、F5 用） */
  camera: { pos: [number, number, number]; fov: number };
};

/** 機關的音效：bell-swing（鐘槌擺過中間）、wind-gust（開始吹）、eave-spray（開始噴） */
export type MechSound = "bell-swing" | "wind-gust" | "eave-spray";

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
  readonly stats: SceneStats;
};

export type SceneOptions = {
  parent: HTMLElement;
  session: () => MonkSession;
  reducedMotion: boolean;
  onEvents(events: SessionEvent[]): void;
  /** 機關的聲音；drawing：畫線時的預演（音量 30%，M6） */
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
      project: () => ({ x: 0, y: 0 }),
      stats: { calls: 0, triangles: 0, shadows: false, pixelRatio: 1, drops: 0, maxDrops: 0, decals: 0, ticks: 0, faded: 0, camera: { pos: [0, 0, 0], fov: 0 } },
    };
  }
  let pixelRatio = Math.min(window.devicePixelRatio || 1, QUALITY.maxPixelRatio);
  renderer.setPixelRatio(pixelRatio);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.domElement.style.cssText = "position:absolute;inset:0;width:100%;height:100%;display:block;touch-action:none";
  renderer.domElement.setAttribute("aria-hidden", "true");
  parent.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(SKY);
  scene.fog = new THREE.FogExp2(SKY, 0.016);
  const camera = new THREE.PerspectiveCamera(36, 1, 0.1, 300);
  scene.add(new THREE.HemisphereLight(0xf3f7ef, 0x6d7d62, 1.15));
  const sun = new THREE.DirectionalLight(0xfff1d6, 2.1);
  sun.castShadow = true;
  sun.shadow.mapSize.set(QUALITY.shadowMapSize, QUALITY.shadowMapSize);
  sun.shadow.bias = -0.0008;
  sun.shadow.normalBias = 0.03;
  Object.assign(sun.shadow.camera, { left: -9, right: 9, top: 9, bottom: -9, near: 1, far: 80 });
  sun.position.set(-5.5, 16, 10);
  sun.target.position.set(0.5, 0, 0.5);
  scene.add(sun, sun.target);

  const monk: MonkModel = buildMonk(true);
  scene.add(monk.group);

  // ---- 這一層：塔、水窪、湯漬、金色圓圈 ----
  let tower: TowerModel | null = null;
  let floorGroup: THREE.Group | null = null;
  let builtFor: { tower: unknown; index: number } | null = null;
  let decals: Decal[] = [];
  let decalCount = 0;
  let layout: Layout;
  let clock = 0;

  function buildFloor(session: MonkSession) {
    if (tower) {
      scene.remove(tower.group);
      disposeTree(tower.group);
    }
    if (floorGroup) {
      scene.remove(floorGroup);
      disposeTree(floorGroup);
    }
    layout = session.layout;
    tower = buildTower(layout, session.floor, renderer.shadowMap.enabled);
    scene.add(tower.group);
    floorGroup = new THREE.Group();
    for (const p of layout.puddles) floorGroup.add(puddleMesh(layout, p));
    floorGroup.add(goalRing(layout));
    scene.add(floorGroup);
    decals = [];
    decalCount = 0;
    builtFor = { tower: session.tower, index: session.index };
    clearRibbons();
    clearTicks();
    pathBuilt = null;
    ticksFor = null;
    mechLast = null;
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
  const tickGroup = new THREE.Group();
  scene.add(tickGroup);
  const labelTextures = new Map<number, THREE.CanvasTexture>();
  let ticksFor: Path | null = null;
  let tickCount = 0;
  function labelTexture(n: number) {
    const cached = labelTextures.get(n);
    if (cached) return cached;
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 64;
    const g = canvas.getContext("2d")!;
    g.fillStyle = "rgba(244,247,245,0.94)";
    g.beginPath();
    g.arc(32, 32, 28, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = "#23302d";
    g.font = "900 36px Nunito, system-ui, sans-serif";
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText(String(n), 32, 35);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    labelTextures.set(n, texture);
    return texture;
  }
  function clearTicks() {
    for (const child of tickGroup.children) if (child instanceof THREE.Sprite) child.material.dispose();
    tickGroup.clear();
    tickCount = 0;
  }
  function buildTicks(path: Path) {
    clearTicks();
    ticksFor = path;
    for (let n = 1; ; n++) {
      const s = distanceAt(n);
      if (s > path.length - 0.2) break;
      const p = sampleAt(path, s);
      const y = groundAt(layout, p).height;
      const h = Math.atan2(p.tx, p.tz);
      for (const side of [-1, 1]) {
        const foot = new THREE.Mesh(footGeo, footMat);
        foot.rotation.y = h;
        foot.scale.set(0.055, 1, 0.09);
        foot.position.set(p.x + p.tz * 0.07 * side, y + 0.04, p.z - p.tx * 0.07 * side);
        foot.renderOrder = 4;
        tickGroup.add(foot);
      }
      // 標籤放在線的外側（離塔心遠的那一邊）；在塔中央附近放左手邊
      let nx = -p.tz;
      let nz = p.tx;
      if (Math.hypot(p.x, p.z) > 1.2 && nx * p.x + nz * p.z < 0) {
        nx = -nx;
        nz = -nz;
      }
      const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: labelTexture(n), fog: false, depthWrite: false, depthTest: false }));
      sprite.position.set(p.x + nx * TICKS.labelOffset, y + 0.25, p.z + nz * TICKS.labelOffset);
      sprite.scale.setScalar(0.42);
      sprite.renderOrder = 6;
      tickGroup.add(sprite);
      tickCount += 1;
    }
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
  const dropMat = new THREE.MeshStandardMaterial({ color: 0xe0a43a, roughness: 0.2 });
  const dropGeo = new THREE.SphereGeometry(0.05, 8, 6);
  const drops: Drop[] = [];
  let maxDrops = 0;
  function spawnDrops(dx: number, dz: number, count = 6) {
    if (reduced) return;
    const origin = new THREE.Vector3();
    monk.bowl.getWorldPosition(origin);
    for (let i = 0; i < count && drops.length < FX.maxDrops; i++) {
      const mesh = new THREE.Mesh(dropGeo, dropMat);
      mesh.position.copy(origin).add(new THREE.Vector3(0, 0.22, 0));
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

  // ---- 事件 ----
  let departFrom: Pose | null = null;
  let walkBlend = 1;
  function onEvents(session: MonkSession, events: SessionEvent[]) {
    for (const event of events) {
      if (event.type === "decal" && floorGroup) {
        const { decal } = event;
        const made = soupDecal(decal.x, decal.z, decal.r, groundAt(layout, decal).height);
        floorGroup.add(made.group);
        decals.push({ group: made.group, steamMat: made.steamMat, born: clock });
        decalCount += 1;
      } else if (event.type === "spill") spawnDrops(event.dx, event.dz);
      else if (event.type === "hit") spawnDrops(event.dx, event.dz, 9);
      else if (event.type === "floor") fallFrom = null;
      else if (event.type === "fall") fallFrom = { x: event.x, z: event.z, at: clock };
      else if (event.type === "depart") {
        // 出發：從現在的畫線鏡頭 0.7 秒移到塔外跟拍（G5）；腳印收掉（B24）
        departFrom = { pos: pose.pos.clone(), target: pose.target.clone(), fov: pose.fov };
        walkBlend = reduced ? 1 : 0;
        out = outwardOf(session.layout.start, outwardOf(session.layout.start, { x: 0, z: 1 }));
        clearTicks();
        ticksFor = null;
      }
    }
    if (!builtFor || builtFor.tower !== session.tower || builtFor.index !== session.index) buildFloor(session);
  }

  // ---- 鏡頭 ----
  const pose: Pose = { pos: new THREE.Vector3(), target: new THREE.Vector3(), fov: 36 };
  let summitBlend = 0;
  let summitFrom: Pose | null = null;
  let fallFrom: { x: number; z: number; at: number } | null = null;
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
      const outside = { pos: new THREE.Vector3(13, 6.5, 15), target: new THREE.Vector3(0, 3.0, 0), fov: 44 };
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
    camera.position.copy(pose.pos);
    camera.lookAt(pose.target);
    if (Math.abs(camera.fov - pose.fov) > 1e-3) {
      camera.fov = pose.fov;
      camera.updateProjectionMatrix();
    }
  }

  // ---- 擋住和尚的柱子（F6）：0.1 秒內淡到 25%，離開後恢復 ----
  let faded = 0;
  function fadePosts(session: MonkSession, dt: number) {
    if (!tower) return;
    const phase = livePhase(session);
    const active = phase === "walk" || phase === "falling" || phase === "spilled";
    const cam = { x: camera.position.x, z: camera.position.z };
    const at = { x: monk.group.position.x, z: monk.group.position.z };
    const rate = dt <= 0 ? 0 : Math.min(1, dt / FADE.seconds);
    faded = 0;
    for (const post of tower.posts) {
      const target = active && blocksView(cam, at, post.at, post.half) ? FADE.opacity : 1;
      const material = post.mesh.material as THREE.MeshStandardMaterial;
      // 第一格（或減少動態效果）直接到位
      const next = reduced ? target : material.opacity + (target - material.opacity) * rate;
      material.opacity = Math.abs(next - target) < 0.01 ? target : next;
      material.depthWrite = material.opacity > 0.99;
      if (target < 1) faded += 1;
    }
  }

  // ---- 機關（G8）：時鐘來自 session（走路時出發後秒數，畫線時反覆預演） ----
  let mechLast: { t: number; angle: number; wind: boolean; spray: boolean } | null = null;
  function updateMechanism(session: MonkSession) {
    const m = tower?.mech;
    if (!m) return;
    const t = session.mechClock ?? 0;
    const phase = livePhase(session);
    const drawing = phase === "draw" || phase === "ready";
    const running = drawing || phase === "walk" || phase === "falling" || phase === "spilled";
    const prev = mechLast && t >= mechLast.t ? mechLast : null;
    if (m.kind === "hammer") {
      const angle = hammerAngle(t);
      m.swing.rotation.z = angle;
      // 擺過中間（往內或往外）時呼一聲
      if (running && session.phase !== "paused" && prev && Math.sign(angle) !== Math.sign(prev.angle) && prev.angle !== 0) options.onMech("bell-swing", drawing);
      mechLast = { t, angle, wind: false, spray: false };
    } else if (m.kind === "wind") {
      const on = running && windOn(t);
      if (on && prev && !prev.wind && session.phase !== "paused") options.onMech("wind-gust", drawing);
      // 吹的時候風紋沿著往塔外的方向滑過；減少動態效果時只留風紋、不滑動
      m.material.opacity = on ? 0.7 : 0;
      const layoutWind = layout.mechanism?.kind === "wind" ? layout.mechanism : null;
      const dir = layoutWind ? { x: layoutWind.dx, z: layoutWind.dz } : { x: 0, z: 0 };
      const matrix = new THREE.Matrix4();
      const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.atan2(-dir.z, dir.x));
      m.spots.forEach((spot, i) => {
        const slide = reduced ? 0 : (((t * 1.1 + spot.phase) % 1) - 0.5) * 2.2;
        matrix.compose(new THREE.Vector3(spot.x + dir.x * slide, 0.6 + (i % 3) * 0.35, spot.z + dir.z * slide), q, new THREE.Vector3(1, 1, 1));
        m.streaks.setMatrixAt(i, matrix);
      });
      m.streaks.instanceMatrix.needsUpdate = true;
      mechLast = { t, angle: 0, wind: on, spray: false };
    } else {
      const on = running && sprayOn(t);
      if (on && prev && !prev.spray && session.phase !== "paused") options.onMech("eave-spray", drawing);
      // 噴水時一排水柱落下；減少動態效果時水柱改成直接出現的水窪
      m.drops.visible = on && !reduced;
      if (m.drops.visible) {
        const matrix = new THREE.Matrix4();
        const fall = ((t % 1) * 3) % 1;
        m.columns.forEach((c, i) => {
          const y = 3.2 - ((fall + (i % 3) * 0.33) % 1) * 3.2;
          matrix.compose(new THREE.Vector3(c.x, y, c.z), new THREE.Quaternion(), new THREE.Vector3(1, 0.9, 1));
          m.drops.setMatrixAt(i, matrix);
        });
        m.drops.instanceMatrix.needsUpdate = true;
      }
      const wet = running && sprayWet(t);
      for (const mesh of m.wet) mesh.visible = wet;
      mechLast = { t, angle: 0, wind: false, spray: on };
    }
  }

  // ---- 和尚與碗 ----
  let stride = 0;
  function placeMonk(session: MonkSession, dt: number) {
    const sim = session.sim;
    const phase = livePhase(session);
    const finished = session.result;
    monk.setWorried(phase === "falling" || phase === "spilled" || (finished !== null && finished.outcome !== "summit"));
    if (sim) {
      const p = monkPose(sim);
      monk.group.position.set(p.x, p.y, p.z);
      monk.group.rotation.set(0, Math.atan2(p.tx, p.tz), 0);
      if (session.phase === "walk") stride += sim.v * dt * 9 * (session.fast ? WALK.fastForward : 1);
      monk.body.position.y = sim.v > 0.05 ? Math.abs(Math.sin(stride)) * 0.04 : 0;
      monk.body.rotation.z = sim.v > 0.05 ? Math.sin(stride) * 0.04 : 0;
      // 湯面跟著 θ 傾斜（F7）：lat 左右、lon 前後
      monk.soup.rotation.set(sim.lon * 0.8, 0, -sim.lat * 0.8);
    } else {
      // 還沒畫線：面向沿著迴廊、往樓梯口比較近的那一邊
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
      monk.body.position.y = 0;
      monk.body.rotation.z = 0;
      monk.soup.rotation.set(0, 0, 0);
    }
    // 送達塔頂：和尚站上塔頂（第 5 層屋頂的平台），面向塔外的鏡頭（B15、G4）
    if (session.floor === 5 && (phase === "summit" || (finished && finished.outcome === "summit"))) {
      monk.group.position.set(0.55, TOWER.levelHeight + 0.03, 0.75);
      monk.group.rotation.set(0, Math.atan2(13, 15), 0);
      monk.body.position.y = 0;
      monk.body.rotation.z = 0;
      monk.soup.rotation.set(0, 0, 0);
    }
    // 摔下去：0.6 秒慢動作翻出去（減少動態效果時直接結算，不演）
    if (fallFrom && (phase === "falling" || (finished && finished.outcome === "fall"))) {
      const t = reduced ? 1 : Math.min(1, (clock - fallFrom.at) / ENDING.fallSeconds);
      const away = new THREE.Vector2(fallFrom.x, fallFrom.z);
      if (away.lengthSq() < 1e-6) away.set(0, 1);
      away.normalize();
      monk.group.position.set(fallFrom.x + away.x * t * 0.8, -t * t * 2.4, fallFrom.z + away.y * t * 0.8);
      monk.group.rotation.set(t * 1.2, monk.group.rotation.y, t * 1.6);
    }
    // 湯量：湯面高度跟著剩下的湯
    const fraction = Math.max(0, session.soup) / 1000;
    monk.soup.visible = fraction > 0.001;
    const y = 0.06 + 0.14 * fraction;
    monk.soup.position.y = y;
    const r = (0.13 + (y / 0.24) * 0.14) / 0.255;
    monk.soup.scale.set(r, 1, r);
    // 熱氣：溫度越低越淡，涼掉就沒有
    const heat = Math.max(0, (session.temperature - TEMP.cold) / (TEMP.start - TEMP.cold));
    monk.steamMat.opacity = 0.42 * heat;
    for (const [i, puff] of monk.steam.entries()) {
      puff.visible = heat > 0 && fraction > 0;
      if (!reduced) puff.position.y = 0.35 + i * 0.22 + ((clock * 0.35 + i * 0.3) % 0.66) * 0.3;
    }
  }

  // ---- 塔頂（G4） ----
  function updateSummit(session: MonkSession) {
    if (!tower) return;
    const phase = livePhase(session);
    const show = session.floor === 5 && (phase === "summit" || (phase === "over" && session.result?.outcome === "summit"));
    tower.summit.visible = show;
    if (!show) return;
    const t = Math.min(1, summitBlend);
    tower.spire.emissiveIntensity = reduced ? 0 : 0.9 * Math.sin(t * Math.PI * 0.5);
    for (const bell of tower.bells) bell.rotation.z = reduced ? 0 : Math.sin(clock * 6 + (bell.userData.swing as number)) * 0.35 * (1 - t * 0.5);
  }

  // ---- 畫質（H5）：連續 2 秒低於 40 fps 時關陰影、倍率降到 1 ----
  let slowFor = 0;
  let degraded = false;
  function watchFps(dt: number) {
    if (degraded || dt <= 0) return;
    // 分頁在背景、或卡了一大下（例如切回來）不算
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
  const stats: SceneStats = { calls: 0, triangles: 0, shadows: true, pixelRatio, drops: 0, maxDrops: 0, decals: 0, ticks: 0, faded: 0, camera: { pos: [0, 0, 0], fov: 36 } };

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
      // 暫停時畫面停在原處：鏡頭插值、和尚、湯滴都不前進
      const live = session.phase === "paused" ? 0 : dt;
      placeMonk(session, live);
      placeCamera(session, live);
      fadePosts(session, live);
      updateMechanism(session);
      updateSummit(session);
      updateDrops(live);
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
    destroy() {
      disposed = true;
      cancelAnimationFrame(raf);
      clearRibbons();
      clearTicks();
      for (const d of drops) scene.remove(d.mesh);
      drops.length = 0;
      disposeTree(scene);
      for (const item of [inkMat, inkDone, haloMat, dropMat, footMat]) item.dispose();
      for (const texture of labelTextures.values()) texture.dispose();
      dropGeo.dispose();
      footGeo.dispose();
      renderer.dispose();
      // 立刻還給瀏覽器 WebGL context，進出遊戲多次也不會累積（H7）
      renderer.forceContextLoss();
      renderer.domElement.remove();
    },
  };
}

/** 機關音效在畫線時的音量（M6） */
export const DRAW_MECH_VOLUME = MECH.drawVolume;
