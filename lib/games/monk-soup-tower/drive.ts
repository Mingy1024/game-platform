import { WALK } from "./config";
import { inPuddle, rotAt, type Layout, type Vec2 } from "./layouts";
import { buildPath, routeLine, timeLine, type TimedPoint } from "./path";

/**
 * 「用某種畫法畫一條線」：把參考路線（版型裡的近路、遠路）加上畫線的時間戳。自動駕駛、平衡測試（C7）與 E2E 用。
 * - good：畫得好的玩家。轉彎前放慢（轉彎驅動 9·v²·κ 壓在 turnLimit 以下），直線放快，腐板上快步衝過（≥ rotSpeed）；
 *   加減速每秒最多 4，所以轉彎前要提早放慢（從後往前掃一遍）。
 * - sprint：整條線用最快的速度（疾奔 3.0）。
 * - stroll：整條線用最慢的速度（徐行 0.8）。
 * - 數字：整條線同一個走路速度。
 */
export type DriveStyle = "good" | "sprint" | "stroll" | number;

/** 畫得好的玩家把轉彎驅動壓在多少以下（門檻 0.42 × k 30 ≈ 12.6，留一點餘裕） */
const TURN_LIMIT = 6.5;
/** 畫得好的玩家在腐板上至少走多快 */
const ROT_SPEED = 2.0;
/** 畫得好的玩家直線上走多快 */
const CRUISE = 3.0;
/** 畫得好的玩家起步多快 */
const START_SPEED = 1.3;
/** 前後放慢時用的加減速（比上限 4 小一點） */
const BRAKE = 3;

export function drawnLine(layout: Layout, waypoints: Vec2[], style: DriveStyle): TimedPoint[] {
  const raw = routeLine(waypoints);
  if (style === "sprint") return timeLine(raw, WALK.max);
  if (style === "stroll") return timeLine(raw, WALK.min);
  if (typeof style === "number") return timeLine(raw, style);
  // good：先用不帶時間的曲線算每一點的曲率，決定每一點想走的速度
  const shape = buildPath(timeLine(raw, 1));
  const n = shape.xs.length;
  const want = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const k = Math.abs(shape.kappa[i]!);
    const p = { x: shape.xs[i]!, z: shape.zs[i]! };
    // 水窪上 a 加倍：轉彎再放慢
    const limit = layout.puddles.some((q) => inPuddle(q, p)) ? TURN_LIMIT / 2 : TURN_LIMIT;
    const turn = k > 1e-6 ? Math.sqrt(limit / (9 * k)) : WALK.max;
    let v = Math.max(WALK.min, Math.min(CRUISE, turn));
    // 出發的第一段慢慢起步（起步太快湯會往後晃）
    if (shape.s[i]! < 0.6) v = Math.min(v, START_SPEED);
    // 腐板：前後各 0.2 單位都用快步衝過
    for (const d of [-0.2, 0, 0.2]) {
      const j = Math.max(0, Math.min(n - 1, i + Math.round(d / 0.05)));
      if (rotAt(layout, { x: shape.xs[j]!, z: shape.zs[j]! }) >= 0) v = Math.max(v, ROT_SPEED);
    }
    want[i] = v;
  }
  // 從後往前：轉彎前提早放慢；從前往後：轉彎後慢慢加速
  for (let i = n - 2; i >= 0; i--) {
    const ds = shape.s[i + 1]! - shape.s[i]!;
    want[i] = Math.min(want[i]!, Math.sqrt(want[i + 1]! ** 2 + 2 * BRAKE * ds));
  }
  for (let i = 1; i < n; i++) {
    const ds = shape.s[i]! - shape.s[i - 1]!;
    want[i] = Math.min(want[i]!, Math.sqrt(want[i - 1]! ** 2 + 2 * BRAKE * ds));
  }
  // 腐板上不能被放慢（快步衝過優先）
  for (let i = 0; i < n; i++) if (rotAt(layout, { x: shape.xs[i]!, z: shape.zs[i]! }) >= 0) want[i] = Math.max(want[i]!, ROT_SPEED);
  const points: Vec2[] = [];
  const speeds: number[] = [];
  for (let i = 0; i < n; i++) {
    points.push({ x: shape.xs[i]!, z: shape.zs[i]! });
    speeds.push(want[i]!);
  }
  return timeLine(points, (_p, i) => (speeds[i - 1]! + speeds[i]!) / 2);
}
