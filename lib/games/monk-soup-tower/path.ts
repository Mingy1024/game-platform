import { DRAW, PACE, WALK } from "./config";
import type { Vec2 } from "./layouts";

/**
 * 路線：玩家一筆畫出來的線，放開後自動平滑（B3），並在放開時算好每一點的走路速度（B5、B7）。
 * 1. 原始點（帶時間戳，秒）沿著線每隔 0.3 單位取一點（resample），每一點保留它的時間（內插）。
 * 2. 用 centripetal Catmull-Rom 把取樣點連成曲線，再細分成每 0.05 單位一點，給模擬用；時間跟著內插。
 * 3. 每一點記下累積長度、曲率（轉彎的急緩，驅動湯面，B9），
 *    以及走路速度：前後各 0.15 單位（共 0.3 單位）的畫線速度 × 0.45，限制在 0.8～3.0（B5）。
 * 速度只看「沿線長度 ÷ 時間戳差」，和輸入事件來得多密無關（E3：60 Hz 與 120 Hz 回報結果幾乎相同）。
 */
export type TimedPoint = Vec2 & { t: number };

export type Path = {
  /** 細分後的點 */
  xs: Float64Array;
  zs: Float64Array;
  /** 每一點的累積長度 */
  s: Float64Array;
  /** 每一點的時間（畫線時的時間戳，秒） */
  ts: Float64Array;
  /** 每一點的曲率（帶正負：左轉正、右轉負） */
  kappa: Float64Array;
  /** 每一點的走路速度（單位／秒，0.8～3.0） */
  vt: Float64Array;
  length: number;
  /** 平滑前的取樣點（每 0.3 單位一點），畫面上畫的就是這條線平滑後的樣子 */
  anchors: TimedPoint[];
};

const dist = (a: Vec2, b: Vec2) => Math.hypot(a.x - b.x, a.z - b.z);

/** 沿著折線每隔 step 取一點；保留起點和終點。時間跟著內插（B3：平滑後每一點保留它的時間） */
export function resample(points: TimedPoint[], step: number = DRAW.resample): TimedPoint[] {
  if (points.length === 0) return [];
  const out: TimedPoint[] = [points[0]!];
  let carry = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!;
    const b = points[i]!;
    const seg = dist(a, b);
    if (seg === 0) continue;
    let t = step - carry;
    while (t <= seg) {
      const w = t / seg;
      out.push({ x: a.x + (b.x - a.x) * w, z: a.z + (b.z - a.z) * w, t: a.t + (b.t - a.t) * w });
      t += step;
    }
    carry = seg - (t - step);
  }
  const last = points[points.length - 1]!;
  const tail = out[out.length - 1]!;
  // 最後一段太短（不到半格）就把最後一個取樣點換成終點，不然終點附近會出現急轉
  if (out.length > 1 && dist(tail, last) < step / 2) out[out.length - 1] = last;
  else if (dist(tail, last) > 1e-9) out.push(last);
  return out;
}

/** 畫線中的收點狀態：points 是收下的點；last 是最後一個取樣（不論有沒有收）；stillFrom／still 是筆尖停在 last 位置的起訖時間 */
export type RawDraft = { points: TimedPoint[]; last?: TimedPoint; stillFrom?: number; still: number; stillAt?: Vec2; /** 平常兩次取樣的間隔（秒） */ gap?: number };

/**
 * 畫線時收一個指標取樣點（E3，Codex 第 3 版審查第 1、2 輪）：
 * - 離上一個收下的點不到 0.04 單位就先不收（畫線形狀用），但記住最後一個取樣；
 * - 只有取樣之間幾乎沒動（< 0.005）才算停筆，記下停在那裡的起訖時間；慢慢移動（例如 120 Hz 每次 0.0375）不算停；
 * - 真的移動時，停過就先補「到達停筆位置」與「離開停筆位置」兩個點；瀏覽器在停住時沒有送事件（兩次取樣隔超過 0.05 秒）
 *   也先補上一個取樣的點，停住的時間才會算在停住的位置，不會攤到前一段。
 * - 點數到上限時換掉最後一點，終點仍跟著筆尖。
 */
export function addRawPoint(draft: RawDraft, p: TimedPoint, max: number = DRAW.maxRawPoints, end = false): void {
  const kept = draft.points[draft.points.length - 1];
  if (!kept) {
    draft.points.push(p);
    draft.last = p;
    return;
  }
  const prev = draft.last ?? kept;
  if (p.t - prev.t > 0 && p.t - prev.t <= 0.05) draft.gap = p.t - prev.t;
  if (end && dist(p, prev) < 0.005) {
    // 放開時還停在原地：停住到放開的時間收在停住的位置，終點就是停住的位置
    if (draft.stillFrom === undefined) {
      draft.stillFrom = prev.t;
      draft.stillAt = { x: prev.x, z: prev.z };
    }
    draft.still = Math.max(draft.still, p.t);
  }
  if (!end && dist(p, kept) < 0.04) {
    // 幾乎沒動：記下停在哪裡、從什麼時候停到什麼時候。開始移動後（還沒離上一個收下的點 0.04）保留這段停筆，
    // 等真的收下一個點時再補（120 Hz 恢復移動的頭幾個取樣常常不到 0.04，第 3 輪 A5）
    if (dist(p, prev) < 0.005) {
      if (draft.stillFrom === undefined) {
        draft.stillFrom = prev.t;
        draft.stillAt = { x: prev.x, z: prev.z };
      }
      draft.still = p.t;
    }
    draft.last = p;
    return;
  }
  const push = (q: TimedPoint) => {
    if (draft.points.length >= max) draft.points[draft.points.length - 1] = q;
    else draft.points.push(q);
  };
  const tail = draft.points[draft.points.length - 1]!;
  if (draft.still > 0 && draft.stillFrom !== undefined && draft.stillAt) {
    // 停筆：到達與離開兩個點（停住的位置），之後才是恢復移動的取樣
    const at = draft.stillAt;
    if (draft.points.length < max - 3) {
      if (dist(at, tail) > 1e-9 || draft.stillFrom > tail.t) push({ x: at.x, z: at.z, t: draft.stillFrom });
      push({ x: at.x, z: at.z, t: draft.still });
      if (prev !== tail && dist(prev, at) > 1e-9 && prev.t > draft.still) push(prev);
    }
  } else if (p.t - prev.t > 0.05 && draft.points.length < max - 2) {
    // 停住時沒有事件：上一個取樣就是停住的位置；離開的時間推估為這次取樣的前一個平常間隔
    if (prev !== tail) push(prev);
    const leave = p.t - Math.min(draft.gap ?? 1 / 60, p.t - prev.t);
    if (leave > prev.t) push({ x: prev.x, z: prev.z, t: leave });
  }
  const pending = draft.stillAt;
  draft.stillFrom = undefined;
  draft.stillAt = undefined;
  draft.still = 0;
  // 放開：終點一定收下（和最後一點重合就不重複收）
  const last = draft.points[draft.points.length - 1]!;
  if (end && (dist(p, last) < 1e-6 || (pending && dist(p, pending) < 0.005))) {
    draft.last = p;
    return;
  }
  push(p);
  draft.last = p;
}

/**
 * 放開指標時的終點（B2：用實際放開的位置）：和平常的取樣走同一套流程，先結清還沒收下的停筆與取樣，終點一定收下
 * （Codex 第 3 版審查第 4 輪：原本直接接在最後一點後面，停筆的時間會被攤到最後一段）。
 */
export function endRawPoint(draft: RawDraft, p: TimedPoint, max: number = DRAW.maxRawPoints): void {
  addRawPoint(draft, p, max, true);
}

/**
 * 畫線中的步伐牌（B26）：最後 0.3 單位的畫線速度 → 走路速度，終點時間用「現在」（停住不動時越來越慢）。
 * 和 buildPath 一樣以原始畫線的弧長內插時間。now 和點的 t 同一個時間基準（秒）。
 */
export function liveWalkSpeed(points: TimedPoint[], now: number): number {
  const n = points.length;
  if (n < 2) return WALK.min;
  let along = 0;
  let k = n - 1;
  while (k > 0 && along + dist(points[k]!, points[k - 1]!) < WALK.span) {
    along += dist(points[k]!, points[k - 1]!);
    k -= 1;
  }
  let fromT = points[k]!.t;
  if (k > 0) {
    // 視窗起點落在 k-1 與 k 之間：內插時間
    const seg = dist(points[k]!, points[k - 1]!);
    const need = WALK.span - along;
    const w = seg > 1e-9 ? Math.min(1, need / seg) : 0;
    fromT = points[k]!.t - (points[k]!.t - points[k - 1]!.t) * w;
    along += seg * w;
  }
  const dt = Math.max(now, points[n - 1]!.t) - fromT;
  return walkSpeedOf(along > 1e-6 && dt > 1e-6 ? along / dt : 0);
}

/** 畫線速度（單位／秒）→ 走路速度（B5）：× 0.45，限制在 0.8～3.0 */
export const walkSpeedOf = (drawSpeed: number): number => Math.max(WALK.min, Math.min(WALK.max, drawSpeed * WALK.gain));

/** 步伐（B26）：0 徐行、1 快步、2 小跑、3 疾奔；邊界屬於較快的一段 */
export function paceOf(speed: number): 0 | 1 | 2 | 3 {
  const [a, b, c] = PACE.thresholds;
  return speed >= c ? 3 : speed >= b ? 2 : speed >= a ? 1 : 0;
}

/** centripetal Catmull-Rom 的一段（p1 到 p2），t 從 0 到 1 */
function catmull(p0: Vec2, p1: Vec2, p2: Vec2, p3: Vec2, t: number): Vec2 {
  const alpha = 0.5;
  const tj = (a: Vec2, b: Vec2, ti: number) => ti + Math.max(1e-6, dist(a, b) ** alpha);
  const t0 = 0;
  const t1 = tj(p0, p1, t0);
  const t2 = tj(p1, p2, t1);
  const t3 = tj(p2, p3, t2);
  const u = t1 + (t2 - t1) * t;
  const lerp = (a: Vec2, b: Vec2, ta: number, tb: number) => {
    const w = (u - ta) / (tb - ta);
    return { x: a.x + (b.x - a.x) * w, z: a.z + (b.z - a.z) * w };
  };
  const a1 = lerp(p0, p1, t0, t1);
  const a2 = lerp(p1, p2, t1, t2);
  const a3 = lerp(p2, p3, t2, t3);
  const b1 = lerp(a1, a2, t0, t2);
  const b2 = lerp(a2, a3, t1, t3);
  return lerp(b1, b2, t1, t2);
}

/** 曲率的平滑半徑（單位）：取前後各 0.15 單位的方向變化 */
const KAPPA_WINDOW = 0.15;

/** 把原始的畫線點（帶時間戳）變成平滑的路線，並算好每一點的走路速度 */
export function buildPath(raw: TimedPoint[]): Path {
  const anchors = resample(raw);
  const fine: TimedPoint[] = [];
  if (anchors.length === 1) fine.push(anchors[0]!);
  for (let i = 0; i < anchors.length - 1; i++) {
    const p1 = anchors[i]!;
    const p2 = anchors[i + 1]!;
    // 兩端用鏡射補一個點，曲線才會剛好通過起點與終點
    const p0 = anchors[i - 1] ?? { x: 2 * p1.x - p2.x, z: 2 * p1.z - p2.z };
    const p3 = anchors[i + 2] ?? { x: 2 * p2.x - p1.x, z: 2 * p2.z - p1.z };
    const n = Math.max(1, Math.ceil(dist(p1, p2) / DRAW.fine));
    for (let k = 0; k < n; k++) fine.push({ ...catmull(p0, p1, p2, p3, k / n), t: p1.t + ((p2.t - p1.t) * k) / n });
  }
  if (anchors.length > 1) fine.push(anchors[anchors.length - 1]!);

  const count = fine.length;
  const xs = new Float64Array(count);
  const zs = new Float64Array(count);
  const s = new Float64Array(count);
  const ts = new Float64Array(count);
  for (let i = 0; i < count; i++) {
    xs[i] = fine[i]!.x;
    zs[i] = fine[i]!.z;
    ts[i] = fine[i]!.t;
    if (i > 0) s[i] = s[i - 1]! + Math.hypot(xs[i]! - xs[i - 1]!, zs[i]! - zs[i - 1]!);
  }
  const length = count > 0 ? s[count - 1]! : 0;
  // 走路速度（B5）：以原始畫線的弧長為準，在 u ± 0.15 單位（一個 0.3 視窗）的兩端精確內插時間，算那一段的畫線速度。
  // 視窗碰到兩端時整個移進線內，線不到一個視窗長時用整條線。停筆不動時原始點會有同一位置、不同時間的兩點，
  // 那段時間就算在停住的位置上（Codex 第 3 版審查第 1 輪 #5）。平滑後的點用弧長比例對回原始弧長
  const vt = new Float64Array(count);
  const rawU: number[] = [];
  const rawT: number[] = [];
  raw.forEach((p, i) => {
    rawU.push(i === 0 ? 0 : rawU[i - 1]! + dist(raw[i - 1]!, p));
    rawT.push(p.t);
  });
  const rawLen = rawU.length > 0 ? rawU[rawU.length - 1]! : 0;
  /** 原始弧長 u 的時間：第一個弧長 ≥ u 的點和前一點之間內插（剛好停在某一點時取抵達的時間） */
  const timeAt = (u: number, leave: boolean) => {
    let lo = 0;
    let hi = rawU.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      // 停筆位置剛好在視窗邊上（差 1e-6 以內）一律算進視窗：不讓浮點捨入決定（Codex 第 3 版審查第 4 輪 A5）
      if (leave ? rawU[mid]! <= u + 1e-6 : rawU[mid]! < u - 1e-6) lo = mid + 1;
      else hi = mid;
    }
    if (lo === 0) return rawT[0]!;
    const u0 = rawU[lo - 1]!;
    const u1 = rawU[lo]!;
    const w = u1 - u0 > 1e-6 ? Math.min(1, Math.max(0, (u - u0) / (u1 - u0))) : 1;
    return rawT[lo - 1]! + (rawT[lo]! - rawT[lo - 1]!) * w;
  };
  const span = Math.min(WALK.span, rawLen);
  for (let i = 0; i < count; i++) {
    if (count < 2 || span < 1e-9) {
      vt[i] = WALK.min;
      continue;
    }
    const u = length > 0 ? (s[i]! / length) * rawLen : 0;
    const from = Math.max(0, Math.min(rawLen - span, u - span / 2));
    const to = from + span;
    // 視窗起點取「離開」那個位置的時間、終點取「抵達」的時間：視窗裡停住的時間都算進去
    const dt = timeAt(to, true) - timeAt(from, false);
    vt[i] = walkSpeedOf(dt > 1e-6 ? span / dt : Infinity);
  }
  const kappa = new Float64Array(count);
  // 方向角（展開成連續的，跨過 ±π 不跳）
  const heading = new Float64Array(count);
  for (let i = 0; i < count; i++) {
    const a = Math.max(0, i - 1);
    const b = Math.min(count - 1, i + 1);
    let angle = Math.atan2(zs[b]! - zs[a]!, xs[b]! - xs[a]!);
    if (i > 0) {
      const prev = heading[i - 1]!;
      while (angle - prev > Math.PI) angle -= 2 * Math.PI;
      while (angle - prev < -Math.PI) angle += 2 * Math.PI;
    }
    heading[i] = angle;
  }
  let lo = 0;
  let hi = 0;
  for (let i = 0; i < count; i++) {
    while (lo < i && s[i]! - s[lo]! > KAPPA_WINDOW) lo++;
    while (hi < count - 1 && s[hi]! - s[i]! < KAPPA_WINDOW) hi++;
    const ds = s[hi]! - s[lo]!;
    // 俯視的 (x, z) 是左手座標：z 往畫面下方。這裡的正負只用來區分左右，大小才是重點
    kappa[i] = ds > 1e-6 ? (heading[hi]! - heading[lo]!) / ds : 0;
  }
  return { xs, zs, s, ts, kappa, vt, length, anchors };
}

/** 路線上第一個累積長度 ≥ at 的索引 */
function indexAt(path: Path, at: number): number {
  let lo = 0;
  let hi = path.s.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (path.s[mid]! < at) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

export type PathSample = { x: number; z: number; tx: number; tz: number; kappa: number; vt: number };

/** 路線上累積長度 at 的位置、單位切線與曲率 */
export function sampleAt(path: Path, at: number): PathSample {
  const n = path.s.length;
  if (n === 0) return { x: 0, z: 0, tx: 1, tz: 0, kappa: 0, vt: WALK.min };
  if (n === 1) return { x: path.xs[0]!, z: path.zs[0]!, tx: 1, tz: 0, kappa: 0, vt: path.vt[0]! };
  const clamped = Math.max(0, Math.min(path.length, at));
  const i = Math.max(1, indexAt(path, clamped));
  const s0 = path.s[i - 1]!;
  const s1 = path.s[i]!;
  const w = s1 > s0 ? (clamped - s0) / (s1 - s0) : 0;
  const x = path.xs[i - 1]! + (path.xs[i]! - path.xs[i - 1]!) * w;
  const z = path.zs[i - 1]! + (path.zs[i]! - path.zs[i - 1]!) * w;
  const dx = path.xs[i]! - path.xs[i - 1]!;
  const dz = path.zs[i]! - path.zs[i - 1]!;
  const len = Math.hypot(dx, dz) || 1;
  const kappa = path.kappa[i - 1]! + (path.kappa[i]! - path.kappa[i - 1]!) * w;
  const vt = path.vt[i - 1]! + (path.vt[i]! - path.vt[i - 1]!) * w;
  return { x, z, tx: dx / len, tz: dz / len, kappa, vt };
}

/**
 * 速度怎麼前後平滑（B6）：出發後 0.25 秒內從 0 線性起步到路線速度，之後加減速每秒最多 4 單位／秒。
 * 模擬（sim.ts）與腳印預告（walkTimeline）用同一個函式，腳印的秒數才會和實際走到的時間一致。
 * v：現在的速度；target：這一點的路線速度；elapsed：出發後幾秒（這一步之後）；dt：一步的秒數
 */
export function nextSpeed(v: number, target: number, elapsed: number, dt: number): number {
  if (elapsed <= WALK.startSeconds + 1e-9) return target * Math.min(1, elapsed / WALK.startSeconds);
  const step = WALK.accel * dt;
  return v + Math.max(-step, Math.min(step, target - v));
}

/**
 * 只算速度、不算湯面的走法（和模擬同一套規則，60 Hz）：每走 1 秒的位置（腳印，B25）與走完要幾秒（風的預演，B18）。
 */
export function walkTimeline(path: Path, dt = 1 / 60): { marks: number[]; seconds: number } {
  const marks: number[] = [];
  let s = 0;
  let v = 0;
  let ticks = 0;
  let next = 1;
  while (s < path.length - 1e-9 && ticks < 60 * 600) {
    ticks += 1;
    v = nextSpeed(v, sampleAt(path, s).vt, ticks * dt, dt);
    s = Math.min(path.length, s + v * dt);
    if (ticks * dt >= next - 1e-9) {
      marks.push(s);
      next += 1;
    }
  }
  return { marks: marks.filter((m) => m < path.length - 1e-9), seconds: ticks * dt };
}

/** 一條線的起點、終點（給起終點檢查用） */
export const firstPoint = (points: Vec2[]): Vec2 | undefined => points[0];
export const lastPoint = (points: Vec2[]): Vec2 | undefined => points[points.length - 1];

/**
 * 參考路線（版型裡的近路、遠路）變成「玩家用手指畫一條漂亮的線」會得到的原始點：
 * 用 Catmull-Rom 把幾個轉折點連成平滑曲線，每 0.1 單位取一點（不帶時間，見 timeLine）。自動駕駛與測試用。
 */
export function routeLine(waypoints: Vec2[]): Vec2[] {
  if (waypoints.length < 2) return [...waypoints];
  const out: Vec2[] = [];
  for (let i = 0; i < waypoints.length - 1; i++) {
    const p1 = waypoints[i]!;
    const p2 = waypoints[i + 1]!;
    const p0 = waypoints[i - 1] ?? { x: 2 * p1.x - p2.x, z: 2 * p1.z - p2.z };
    const p3 = waypoints[i + 2] ?? { x: 2 * p2.x - p1.x, z: 2 * p2.z - p1.z };
    const n = Math.max(1, Math.ceil(dist(p1, p2) / 0.1));
    for (let k = 0; k < n; k++) out.push(catmull(p0, p1, p2, p3, k / n));
  }
  out.push(waypoints[waypoints.length - 1]!);
  return out;
}

/**
 * 幫一串點加上時間戳：speed(p, i) 回傳想要的「走路速度」，換算回畫線速度（÷ 0.45）累加時間。自動駕駛與測試用。
 */
export function timeLine(points: Vec2[], speed: number | ((p: Vec2, i: number, along: number) => number), t0 = 0): TimedPoint[] {
  const out: TimedPoint[] = [];
  let t = t0;
  let along = 0;
  points.forEach((p, i) => {
    if (i > 0) {
      const d = dist(points[i - 1]!, p);
      along += d;
      const walk = typeof speed === "number" ? speed : speed(p, i, along);
      t += d / (walk / WALK.gain);
    }
    out.push({ x: p.x, z: p.z, t });
  });
  return out;
}
