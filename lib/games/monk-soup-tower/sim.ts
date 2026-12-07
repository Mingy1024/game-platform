import { DECAL, DECAY, MECH, NEAR, SOUP, STEP } from "./config";
import { BODY_RADIUS, fallArea, fallKind, groundAt, standHeight, inPuddle, onBoardwalk, railHit, rotAt, walkable, windOn, windZoneAt, type Layout, type Vec2 } from "./layouts";
import { nextSpeed, sampleAt, type Path } from "./path";

/**
 * 一層的走路模擬（B5–B22，第 3 版）：按出發後，和尚照著路線走，每一點的速度是畫那一段的速度（放開時算好，B7），
 * 碗裡的湯面用彈簧阻尼模擬傾斜。60 Hz 固定步進、沒有任何輸入，所以同一條線（含時間）一定得到同一個結果（B23）。
 *
 * 湯面 θ 是二維的：lat 是左右（轉彎、風），lon 是前後（起步、加減速、坡度、階梯、木棧）。灑不灑看 |θ|。
 *   θ″ = −k·θ − c·θ′ + a
 *   a_lat = turnGain × v² × 曲率 ＋ 風；a_lon = −accelGain × 加速度 + slopeGain × 坡度變化率 + 階梯與木棧的震動
 * |θ| 超過 0.42 就灑一次 6%、湯面回彈到門檻的 35%，0.3 秒內不重複（B10）。
 * 滑區（水窪、湯漬）上 a × 2、c × 0.5（B11）；速度不受影響。
 * 腐板（B16）：和尚中心在同一片上累積 0.65 秒就塌。風（B17）的時鐘就是這一層的模擬時間 time（按出發時歸零）。
 * 差一點（B19）只發事件，慢動作由畫面處理，模擬不受影響（B20）。
 */
export type Decal = {
  x: number;
  z: number;
  r: number;
  /** 這一層模擬時間（秒），冒熱氣 3 秒用 */
  at: number;
  /** 灑出時走到路線的哪裡：走離這灘之後再經過才算滑區（B13「之後經過」），剛灑的那一灘不會讓和尚越灑越多 */
  s: number;
};

/** 摔法：踩進破洞（含缺板）、腐板塌掉、走出外緣（F10、R7） */
export type FallKind = "hole" | "rot" | "edge";

export type WalkEvent =
  | { type: "step"; slip: boolean; x: number; z: number }
  | { type: "spill"; x: number; z: number; /** 這次灑出的方向（世界座標，單位向量） */ dx: number; dz: number; lost: number }
  | { type: "decal"; decal: Decal }
  | { type: "creak"; rot: number }
  | { type: "collapse"; rot: number }
  | { type: "near"; x: number; z: number; why: "edge" | "tilt" }
  | { type: "gust"; on: boolean }
  | {
      type: "fall";
      kind: FallKind;
      x: number;
      z: number;
      tx: number;
      tz: number;
      v: number;
      y: number;
      /** 撞斷的欄杆（編號與撞到的點）；不是撞欄杆摔下去是 null */
      rail: { rail: number; at: Vec2 } | null;
      /** 腐板塌掉摔下去時是哪一片（墜落演出接管那片的碎片）；其他摔法是 null */
      rot: number | null;
    }
  | { type: "empty" }
  | { type: "arrive" };

type Kick = { a: number; left: number };

export type FloorSim = {
  layout: Layout;
  path: Path;
  /** 走了多遠（路線上的累積長度） */
  s: number;
  v: number;
  /** 湯面傾斜（rad）與角速度 */
  lat: number;
  lon: number;
  latV: number;
  lonV: number;
  /** 剩下的湯（千分比，0～1000），整局共用一碗（A5） */
  soup: number;
  decals: Decal[];
  /** 這一層走了幾秒（只算模擬步）＝風的時鐘。用步數換算，不累加浮點數（第 120 步剛好是 2 秒） */
  time: number;
  ticks: number;
  slope: number;
  level: number;
  /** 階梯、木棧的震動 */
  kicks: Kick[];
  /** 在木棧上走了多遠（每 0.8 單位彈一下） */
  board: number;
  /** 下一步腳步聲的距離 */
  nextStep: number;
  /** 上一次灑出後的冷卻（秒） */
  spillCooldown: number;
  /** 每片腐板累積停留的步數（用步數，不累加浮點數）與已經塌掉的腐板 */
  rotTicks: number[];
  collapsed: Set<number>;
  /** 現在踩著的腐板（−1 是沒有），換片時發吱嘎聲 */
  onRot: number;
  /** 差一點：這層觸發了幾次、上一次在第幾步 */
  nearCount: number;
  nearTick: number;
  wasNear: boolean;
  gust: boolean;
  /** 灑了幾次（測試與平衡用） */
  spills: number;
  done: "arrive" | "fall" | "empty" | null;
  fall: FallKind | null;
  /** 撞斷的欄杆 */
  brokenRail: { rail: number; at: Vec2 } | null;
  events: WalkEvent[];
};

/** 腳步間距（單位） */
const STRIDE = 0.42;
/** 算坡度時往前後各看多遠 */
const SLOPE_PROBE = 0.15;
const ROT_TICKS = Math.round(DECAY.rotSeconds * 60);
const NEAR_GAP_TICKS = Math.round(NEAR.gap * 60);
/** 差一點：在 0.35 半徑上看 16 個方向（加上一半半徑的 8 個） */
const RING = Array.from({ length: 16 }, (_, i) => [Math.cos((i / 16) * Math.PI * 2), Math.sin((i / 16) * Math.PI * 2)] as const);

export function createFloorSim(layout: Layout, path: Path, soup: number): FloorSim {
  const start = sampleAt(path, 0);
  return {
    layout,
    path,
    s: 0,
    v: 0,
    lat: 0,
    lon: 0,
    latV: 0,
    lonV: 0,
    soup,
    decals: [],
    time: 0,
    ticks: 0,
    slope: slopeAt(layout, path, 0),
    level: groundAt(layout, start).level,
    kicks: [],
    board: 0,
    nextStep: STRIDE / 2,
    spillCooldown: 0,
    rotTicks: layout.rots.map(() => 0),
    collapsed: new Set<number>(),
    onRot: -1,
    nearCount: 0,
    nearTick: -NEAR_GAP_TICKS,
    wasNear: false,
    gust: false,
    spills: 0,
    done: null,
    fall: null,
    brokenRail: null,
    events: [],
  };
}

function slopeAt(layout: Layout, path: Path, s: number): number {
  const a = sampleAt(path, Math.max(0, s - SLOPE_PROBE));
  const b = sampleAt(path, Math.min(path.length, s + SLOPE_PROBE));
  const run = Math.hypot(b.x - a.x, b.z - a.z);
  if (run < 1e-6) return 0;
  return (groundAt(layout, b).height - groundAt(layout, a).height) / run;
}

/** 這一點是滑區嗎：雨水水窪、灑出的湯漬（B11、B13）。s：走到路線的哪裡 */
export function slippery(sim: Pick<FloorSim, "layout" | "decals" | "s">, p: Vec2): boolean {
  if (sim.layout.puddles.some((q) => inPuddle(q, p))) return true;
  return sim.decals.some((d) => sim.s - d.s > 2 * d.r && (p.x - d.x) ** 2 + (p.z - d.z) ** 2 <= d.r * d.r);
}

export const tilt = (sim: Pick<FloorSim, "lat" | "lon">): number => Math.hypot(sim.lat, sim.lon);

/** 離破洞、缺板或外緣 0.35 以內（B19）：0.35 與 0.175 兩圈上任何一點會摔就算；身體離欄杆 0.35 以內也算（再過去就撞斷欄杆） */
export function nearEdge(layout: Layout, p: Vec2, collapsed: ReadonlySet<number> = new Set()): boolean {
  // 矩形的破洞與塌掉的腐板：直接算到矩形的最近距離（兩圈取樣會漏掉洞角，Codex 第 3 版審查第 3 輪 B4）
  const rects = [...layout.holes, ...layout.rots.filter((_, i) => collapsed.has(i))];
  for (const r of rects) {
    const q = { x: Math.max(r.x0, Math.min(r.x1, p.x)), z: Math.max(r.z0, Math.min(r.z1, p.z)) };
    if (Math.hypot(p.x - q.x, p.z - q.z) > NEAR.margin) continue;
    // 最近點往洞中心挪一點，確認那裡真的會摔（橫樑蓋住的地方不算）
    const cx = (r.x0 + r.x1) / 2;
    const cz = (r.z0 + r.z1) / 2;
    const d = Math.hypot(cx - q.x, cz - q.z) || 1;
    if (fallArea(layout, { x: q.x + ((cx - q.x) / d) * 0.01, z: q.z + ((cz - q.z) / d) * 0.01 }, collapsed)) return true;
  }
  for (const r of [NEAR.margin, NEAR.margin / 2]) {
    for (const [cx, cz] of RING) if (fallArea(layout, { x: p.x + cx * r, z: p.z + cz * r }, collapsed)) return true;
  }
  void BODY_RADIUS;
  return false;
}

/** 前進一步（1/60 秒） */
export function stepFloor(sim: FloorSim): void {
  if (sim.done) return;
  const dt = STEP;
  const layout = sim.layout;

  // ---- 速度（B5–B7）：照放開時算好的路線速度，0.25 秒起步，之後加減速每秒最多 4 ----
  const before = sim.v;
  sim.ticks += 1;
  sim.time = sim.ticks / 60;
  const target = sampleAt(sim.path, sim.s).vt;
  sim.v = nextSpeed(sim.v, target, sim.time, dt);
  const dv = (sim.v - before) / dt;
  const prevS = sim.s;
  sim.s = Math.min(sim.path.length, sim.s + sim.v * dt);
  const t = sim.time;

  const at = sampleAt(sim.path, sim.s);
  const slip = slippery(sim, at);
  const ground = groundAt(layout, at);
  // 跨過一級階梯（斜坡、迴旋樓梯上不算，B12）
  if (ground.level !== sim.level && ground.level !== -1 && sim.level !== -1) sim.kicks.push({ a: SOUP.stepKick, left: SOUP.stepPulse });
  sim.level = ground.level;
  // 懸空木棧：每走 0.8 單位彈一下（B12）
  if (onBoardwalk(layout, at)) {
    const was = sim.board;
    sim.board += sim.s - prevS;
    if (Math.floor(sim.board / SOUP.bounceEvery) > Math.floor(was / SOUP.bounceEvery)) sim.kicks.push({ a: SOUP.bounceKick, left: SOUP.stepPulse });
  }
  const slope = slopeAt(layout, sim.path, sim.s);
  const slopeRate = (slope - sim.slope) / dt;
  sim.slope = slope;

  // ---- 驅動 a（B9） ----
  let aLat = SOUP.turnGain * sim.v * sim.v * at.kappa;
  let aLon = -SOUP.accelGain * dv + SOUP.slopeGain * slopeRate;
  for (const kick of sim.kicks) aLon += kick.a;
  sim.kicks = sim.kicks.map((k) => ({ ...k, left: k.left - dt })).filter((k) => k.left > 1e-9);
  // 路線的法向（左手邊）：lat 的正方向
  const nx = -at.tz;
  const nz = at.tx;
  // 定時風（B17）：在外緣一帶的風區裡往塔外推，不改變位置
  const blowing = layout.wind.length > 0 && windOn(t);
  if (blowing !== sim.gust) {
    sim.gust = blowing;
    sim.events.push({ type: "gust", on: blowing });
  }
  const zone = blowing ? windZoneAt(layout, at) : null;
  if (zone) {
    aLat += MECH.wind.push * (zone.dx * nx + zone.dz * nz);
    aLon += MECH.wind.push * (zone.dx * at.tx + zone.dz * at.tz);
  }
  const gainA = slip ? SOUP.slipA : 1;
  const c = SOUP.c * (slip ? SOUP.slipC : 1);
  aLat *= gainA;
  aLon *= gainA;

  // ---- 湯面（B8） ----
  sim.latV += (-SOUP.k * sim.lat - c * sim.latV + aLat) * dt;
  sim.lonV += (-SOUP.k * sim.lon - c * sim.lonV + aLon) * dt;
  sim.lat += sim.latV * dt;
  sim.lon += sim.lonV * dt;

  // ---- 灑出（B10、B13）：超過門檻灑一次 6%，回彈到門檻的 35%，0.3 秒內不重複 ----
  sim.spillCooldown = Math.max(0, sim.spillCooldown - dt);
  const theta = tilt(sim);
  if (theta > SOUP.thetaMax && sim.spillCooldown <= 1e-9 && sim.soup > 0) {
    const lost = Math.min(sim.soup, SOUP.spillAmount);
    sim.soup -= lost;
    sim.spills += 1;
    const ux = sim.lon / theta;
    const uz = sim.lat / theta;
    const dx = at.tx * ux + nx * uz;
    const dz = at.tz * ux + nz * uz;
    // 回彈：湯面方向不變、大小變成門檻的 35%，角速度清掉（不然下一步又超過）
    const back = SOUP.thetaMax * SOUP.spillRebound;
    sim.lon = ux * back;
    sim.lat = uz * back;
    sim.lonV = 0;
    sim.latV = 0;
    sim.spillCooldown = SOUP.spillCooldown;
    sim.events.push({ type: "spill", x: at.x, z: at.z, dx, dz, lost });
    const near = sim.decals.some((d) => (at.x - d.x) ** 2 + (at.z - d.z) ** 2 < DECAL.spacing * DECAL.spacing);
    if (!near && sim.decals.length < DECAL.maxPerFloor) {
      const decal: Decal = { x: at.x, z: at.z, r: DECAL.radius, at: sim.time, s: sim.s };
      sim.decals.push(decal);
      sim.events.push({ type: "decal", decal });
    }
  }

  // ---- 腐板（B16）：同一片累積 0.65 秒就塌 ----
  const rot = rotAt(layout, at);
  if (rot !== sim.onRot && rot >= 0 && !sim.collapsed.has(rot)) sim.events.push({ type: "creak", rot });
  sim.onRot = rot;
  if (rot >= 0 && !sim.collapsed.has(rot)) {
    sim.rotTicks[rot] = (sim.rotTicks[rot] ?? 0) + 1;
    if (sim.rotTicks[rot]! >= ROT_TICKS) {
      sim.collapsed.add(rot);
      sim.events.push({ type: "collapse", rot });
    }
  }

  // ---- 腳步 ----
  if (sim.s >= sim.nextStep) {
    sim.nextStep += STRIDE;
    sim.events.push({ type: "step", slip, x: at.x, z: at.z });
  }

  // ---- 結束條件（B15、B21、B22） ----
  // 欄杆不擋人：身體撞到完好的欄杆時，老舊的欄杆斷掉、和尚翻出去（算走出外緣）
  const hit = ground.height < 0.01 ? railHit(layout, at) : null;
  if (!walkable(layout, at, sim.collapsed) || hit) {
    sim.done = "fall";
    sim.fall = hit && walkable(layout, at, sim.collapsed) ? "edge" : rot >= 0 && sim.collapsed.has(rot) ? "rot" : fallKind(layout, at, sim.collapsed);
    sim.brokenRail = hit;
    sim.events.push({ type: "fall", kind: sim.fall, x: at.x, z: at.z, tx: at.tx, tz: at.tz, v: sim.v, y: standHeight(layout, at), rail: hit, rot: sim.fall === "rot" ? rot : null });
    return;
  }
  if (sim.soup <= 0) {
    sim.done = "empty";
    sim.events.push({ type: "empty" });
    return;
  }
  if (sim.s >= sim.path.length - 1e-9) {
    sim.done = "arrive";
    sim.events.push({ type: "arrive" });
    return;
  }

  // ---- 差一點（B19）：離洞或外緣 0.35 以內、或 |θ| 到門檻的 85%；進入那個狀態的瞬間才算，每層最多 3 次、隔 1.2 秒 ----
  const edge = nearEdge(layout, at, sim.collapsed);
  const tipping = tilt(sim) >= SOUP.thetaMax * NEAR.tiltRatio;
  const isNear = edge || tipping;
  if (isNear && !sim.wasNear && sim.nearCount < NEAR.perFloor && sim.ticks - sim.nearTick >= NEAR_GAP_TICKS) {
    sim.nearCount += 1;
    sim.nearTick = sim.ticks;
    sim.events.push({ type: "near", x: at.x, z: at.z, why: edge ? "edge" : "tilt" });
  }
  sim.wasNear = isNear;
}

/** 取出並清空這段期間的事件 */
export function drainWalkEvents(sim: FloorSim): WalkEvent[] {
  const events = sim.events;
  sim.events = [];
  return events;
}

/** 和尚現在的位置、面向與腳下高度（場景用） */
export function monkPose(sim: FloorSim) {
  const at = sampleAt(sim.path, sim.s);
  return { x: at.x, z: at.z, tx: at.tx, tz: at.tz, y: standHeight(sim.layout, at), v: sim.v };
}
