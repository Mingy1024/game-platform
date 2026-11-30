import { DECAL, MECH, SOUP, STEP, WALK } from "./config";
import {
  groundAt,
  hammerHead,
  hammerReaches,
  inPuddle,
  inSprayZone,
  inWindZone,
  onBoardwalk,
  sprayIndex,
  sprayOn,
  sprayWet,
  walkable,
  windOn,
  type Layout,
  type Vec2,
} from "./layouts";
import { sampleAt, type Path } from "./path";

/**
 * 一層的走路模擬（B5–B14、B19–B23）：按出發後，和尚用固定速度照著路線走，碗裡的湯面用彈簧阻尼模擬傾斜。
 * 60 Hz 固定步進、沒有任何輸入，所以同一條線一定得到同一個結果（B16）；快轉只是每個畫面多跑幾步（B18）。
 *
 * 湯面 θ 是二維的：lat 是左右（轉彎、風、鐘槌），lon 是前後（起步、坡度、階梯、木棧）。灑不灑看 |θ|。
 *   θ″ = −k·θ − c·θ′ + a
 *   a_lat = turnGain × v² × 曲率 ＋ 風；a_lon = −accelGain × 加速度 + slopeGain × 坡度變化率 + 階梯與木棧的震動
 * 滑區（水窪、湯漬、被噴濕的地）上 a × 2、c × 0.5（B9）；速度不受影響（B5）。
 * 機關的時鐘就是這一層的模擬時間 time（按出發時歸零，B19）。
 */
export type Decal = {
  x: number;
  z: number;
  r: number;
  /** 這一層模擬時間（秒），冒熱氣 3 秒用 */
  at: number;
  /** 灑出時走到路線的哪裡：走離這灘之後再經過才算滑區（B11「之後經過」），剛灑的那一灘不會讓和尚越灑越多 */
  s: number;
};

export type WalkEvent =
  | { type: "step"; slip: boolean; x: number; z: number }
  | { type: "spill"; x: number; z: number; /** 這次灑出的方向（世界座標，單位向量） */ dx: number; dz: number }
  | { type: "decal"; decal: Decal }
  | { type: "hit"; x: number; z: number; dx: number; dz: number; /** 這次直接灑掉的湯（千分比） */ lost: number }
  | { type: "chill"; x: number; z: number }
  | { type: "fall"; x: number; z: number }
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
  /** 這一層走了幾秒（只算模擬步）＝機關時鐘。用步數換算，不累加浮點數（第 120 步剛好是 2 秒） */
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
  spilling: boolean;
  /** 這一層被屋簷噴到降了幾度、最後一次被噴到的是第幾次噴水 */
  chill: number;
  lastSpray: number;
  /** 鐘槌撞到後的冷卻 */
  cooldown: number;
  /** 鐘槌撞到幾次（測試與結算用） */
  hits: number;
  done: "arrive" | "fall" | "empty" | null;
  events: WalkEvent[];
};

/** 腳步間距（單位） */
const STRIDE = 0.42;
/** 算坡度時往前後各看多遠 */
const SLOPE_PROBE = 0.15;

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
    spilling: false,
    chill: 0,
    lastSpray: -1,
    cooldown: 0,
    hits: 0,
    done: null,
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

/** 這一點是滑區嗎：雨水水窪、灑出的湯漬、噴過水的噴水區（B9、B11、B22）。time：機關時鐘；s：走到路線的哪裡 */
export function slippery(sim: Pick<FloorSim, "layout" | "decals" | "time" | "s">, p: Vec2): boolean {
  if (sim.layout.puddles.some((q) => inPuddle(q, p))) return true;
  if (sim.decals.some((d) => sim.s - d.s > 2 * d.r && (p.x - d.x) ** 2 + (p.z - d.z) ** 2 <= d.r * d.r)) return true;
  const m = sim.layout.mechanism;
  return m?.kind === "spray" && sprayWet(sim.time) && inSprayZone(m, p);
}

export const tilt = (sim: Pick<FloorSim, "lat" | "lon">): number => Math.hypot(sim.lat, sim.lon);

/** 出發後 t 秒走了多遠（0.25 秒等加速到 1.6，之後等速；腳印與機關預演用，B24） */
export function distanceAt(t: number): number {
  const ramp = WALK.accelSeconds;
  if (t <= 0) return 0;
  if (t <= ramp) return (WALK.speed * t * t) / (2 * ramp);
  return (WALK.speed * ramp) / 2 + WALK.speed * (t - ramp);
}

/** 走完 length 要幾秒 */
export function secondsFor(length: number): number {
  const ramp = WALK.accelSeconds;
  const rampLength = (WALK.speed * ramp) / 2;
  if (length <= rampLength) return Math.sqrt((2 * ramp * length) / WALK.speed);
  return ramp + (length - rampLength) / WALK.speed;
}

/** 前進一步（1/60 秒） */
export function stepFloor(sim: FloorSim): void {
  if (sim.done) return;
  const dt = STEP;
  const layout = sim.layout;

  // ---- 速度（B5）：固定 0.25 秒起步，之後等速；滑區不影響 ----
  const before = sim.v;
  sim.v = Math.min(WALK.speed, sim.v + (WALK.speed / WALK.accelSeconds) * dt);
  const dv = (sim.v - before) / dt;
  const prevS = sim.s;
  sim.s = Math.min(sim.path.length, sim.s + sim.v * dt);
  sim.ticks += 1;
  sim.time = sim.ticks / 60;
  const t = sim.time;

  const at = sampleAt(sim.path, sim.s);
  const slip = slippery(sim, at);
  const ground = groundAt(layout, at);
  // 跨過一級階梯（斜坡上不算，B10）
  if (ground.level !== sim.level && ground.level !== -1 && sim.level !== -1) sim.kicks.push({ a: SOUP.stepKick, left: SOUP.stepPulse });
  sim.level = ground.level;
  // 懸空木棧：每走 0.8 單位彈一下（B23）
  if (onBoardwalk(layout, at)) {
    const before = sim.board;
    sim.board += sim.s - prevS;
    if (Math.floor(sim.board / SOUP.bounceEvery) > Math.floor(before / SOUP.bounceEvery)) sim.kicks.push({ a: SOUP.bounceKick, left: SOUP.stepPulse });
  }
  const slope = slopeAt(layout, sim.path, sim.s);
  const slopeRate = (slope - sim.slope) / dt;
  sim.slope = slope;

  // ---- 驅動 a（B7） ----
  let aLat = SOUP.turnGain * sim.v * sim.v * at.kappa;
  let aLon = -SOUP.accelGain * dv + SOUP.slopeGain * slopeRate;
  for (const kick of sim.kicks) aLon += kick.a;
  sim.kicks = sim.kicks.map((k) => ({ ...k, left: k.left - dt })).filter((k) => k.left > 1e-9);
  // 路線的法向（左手邊）：lat 的正方向
  const nx = -at.tz;
  const nz = at.tx;
  const m = layout.mechanism;
  // 定時風（B21）：在風區裡往塔外推
  if (m?.kind === "wind" && windOn(t) && inWindZone(m, at)) {
    aLat += MECH.wind.push * (m.dx * nx + m.dz * nz);
    aLon += MECH.wind.push * (m.dx * at.tx + m.dz * at.tz);
  }
  const gainA = slip ? SOUP.slipA : 1;
  const c = SOUP.c * (slip ? SOUP.slipC : 1);
  aLat *= gainA;
  aLon *= gainA;

  // 鐘槌（B20）：撞到時直接灑 12%、湯面大晃，1.2 秒內不重複判定；不會摔
  sim.cooldown = Math.max(0, sim.cooldown - dt);
  if (m?.kind === "hammer" && sim.cooldown <= 0 && hammerReaches(m, t, at)) {
    const head = hammerHead(m, t);
    const dx = m.ax * head.dir;
    const dz = m.az * head.dir;
    sim.latV += MECH.hammer.kick * (dx * nx + dz * nz);
    sim.lonV += MECH.hammer.kick * (dx * at.tx + dz * at.tz);
    const lost = Math.min(sim.soup, MECH.hammer.spill);
    sim.soup -= lost;
    sim.cooldown = MECH.hammer.cooldown;
    sim.hits += 1;
    sim.events.push({ type: "hit", x: at.x, z: at.z, dx, dz, lost });
  }
  // 屋簷噴水（B22）：噴水時在噴水區裡降 5℃，同一次噴水只算一次
  if (m?.kind === "spray" && sprayOn(t) && inSprayZone(m, at) && sprayIndex(t) !== sim.lastSpray) {
    sim.lastSpray = sprayIndex(t);
    sim.chill += MECH.spray.chill;
    sim.events.push({ type: "chill", x: at.x, z: at.z });
  }

  // ---- 湯面（B6–B9） ----
  sim.latV += (-SOUP.k * sim.lat - c * sim.latV + aLat) * dt;
  sim.lonV += (-SOUP.k * sim.lon - c * sim.lonV + aLon) * dt;
  sim.lat += sim.latV * dt;
  sim.lon += sim.lonV * dt;

  // ---- 灑出（B8、B11）：超過門檻的部分每 rad 每秒灑掉 25%（千分比 ×10） ----
  const theta = tilt(sim);
  const over = theta - SOUP.thetaMax;
  if (over > 0 && sim.soup > 0) {
    sim.soup = Math.max(0, sim.soup - over * SOUP.spillPerRad * 10 * dt);
    const dx = (at.tx * sim.lon + nx * sim.lat) / theta;
    const dz = (at.tz * sim.lon + nz * sim.lat) / theta;
    if (!sim.spilling) sim.events.push({ type: "spill", x: at.x, z: at.z, dx, dz });
    sim.spilling = true;
    const near = sim.decals.some((d) => (at.x - d.x) ** 2 + (at.z - d.z) ** 2 < DECAL.spacing * DECAL.spacing);
    if (!near && sim.decals.length < DECAL.maxPerFloor) {
      const decal: Decal = { x: at.x, z: at.z, r: DECAL.radius, at: sim.time, s: sim.s };
      sim.decals.push(decal);
      sim.events.push({ type: "decal", decal });
    }
  } else {
    sim.spilling = false;
  }

  // ---- 腳步 ----
  if (sim.s >= sim.nextStep) {
    sim.nextStep += STRIDE;
    sim.events.push({ type: "step", slip, x: at.x, z: at.z });
  }

  // ---- 結束條件（B13–B15） ----
  if (!walkable(layout, at)) {
    sim.done = "fall";
    sim.events.push({ type: "fall", x: at.x, z: at.z });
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
  }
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
  return { x: at.x, z: at.z, tx: at.tx, tz: at.tz, y: groundAt(sim.layout, at).height };
}
