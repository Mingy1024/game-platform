import { DONENESS, FLIP, POWER, SCORE } from "./config";

/**
 * 翻面物理與每份的判定（B2–B10、C1–C9）。純函式。
 * 力道 p ÷ 口味重量 = k；k = 1 剛好翻半圈、落在鍋子中間。
 */

export type Throw = {
  k: number;
  /** 轉角（度） */
  rotation: number;
  /** 飛高（鍋寬單位） */
  height: number;
  /** 落點偏移（判定單位，正的是往鍋子遠側） */
  offset: number;
  /** 空中時間（秒） */
  airTime: number;
};

/** rand：0～1 的均勻亂數（這一局的種子），決定 ±0.07 的落點隨機 */
export function throwOf(power: number, weight: number, rand: number): Throw {
  const p = Math.min(POWER.max, Math.max(0, power));
  const k = p / weight;
  const slope = k > 1 ? FLIP.offsetHeavy : FLIP.offsetLight;
  return {
    k,
    rotation: FLIP.baseRotation * k * k,
    height: FLIP.heightPerK * k,
    offset: (k - 1) * slope + (rand * 2 - 1) * FLIP.jitter,
    airTime: FLIP.airBase + FLIP.airPerK * k,
  };
}

/** 熟度分（C1–C3），四捨五入成整數 */
export function donenessScore(d: number): number {
  if (d >= DONENESS.goldLow && d <= DONENESS.goldHigh) return SCORE.doneMax;
  if (d < DONENESS.goldLow) {
    if (d <= DONENESS.rawBelow) return 0;
    return Math.round((SCORE.doneMax * (d - DONENESS.rawBelow)) / (DONENESS.goldLow - DONENESS.rawBelow));
  }
  if (d >= DONENESS.burnAt) return 0;
  return Math.round((SCORE.doneMax * (DONENESS.burnAt - d)) / (DONENESS.burnAt - DONENESS.goldHigh));
}

/** 角度分（C4），不取整（和落點分加總後才取整） */
export function angleScore(rotation: number): number {
  const error = Math.abs(rotation - 180);
  if (error <= SCORE.angleFull) return SCORE.angleMax;
  if (error >= SCORE.angleZero) return 0;
  return SCORE.angleMax * (1 - (error - SCORE.angleFull) / (SCORE.angleZero - SCORE.angleFull));
}

/** 落點分（C5） */
export const landingScore = (offset: number): number => Math.max(0, SCORE.landingMax * (1 - Math.abs(offset) / FLIP.panRadius));

/** 翻面分（角度＋落點），四捨五入成整數（C6） */
export const flipScore = (rotation: number, offset: number): number => Math.round(angleScore(rotation) + landingScore(offset));

/** 每份的結果 */
export type Verdict = "perfect" | "great" | "ok" | "fold" | "out" | "over" | "raw" | "burnt";
export const FAIL_VERDICTS = ["fold", "out", "over", "raw", "burnt"] as const satisfies readonly Verdict[];
export const isFail = (verdict: Verdict) => (FAIL_VERDICTS as readonly Verdict[]).includes(verdict);

export type Judgement = { verdict: Verdict; /** 基本分 0～100 */ base: number; done: number; flip: number };

/** 評語（C8）：看基本分 */
export const verdictOf = (base: number): Verdict => (base >= SCORE.perfect ? "perfect" : base >= SCORE.great ? "great" : "ok");

/** 熟度分是 0 時是「還沒熟」還是「燒焦」（C7） */
export const zeroDoneVerdict = (d: number): Verdict => (d < DONENESS.rawLabelBelow ? "raw" : "burnt");

/**
 * 落回鍋子時的判定。順序：折到了 → 飛出鍋外 → 轉過頭 → 熟度（2026-12-07 使用者決定：太輕一律折到）。
 * 邊界：轉角剛好 120° 與 240°、|偏移| 剛好 0.88 都不算失敗（B10）。
 */
export function judge(t: Throw, d: number): Judgement {
  const fail = (verdict: Verdict): Judgement => ({ verdict, base: 0, done: 0, flip: 0 });
  if (t.rotation < FLIP.foldBelow) return fail("fold");
  if (Math.abs(t.offset) > FLIP.panRadius - FLIP.outMargin) return fail("out");
  if (t.rotation > FLIP.overAbove) return fail("over");
  const done = donenessScore(d);
  if (done === 0) return fail(zeroDoneVerdict(d));
  const flip = flipScore(t.rotation, t.offset);
  const base = done + flip;
  return { verdict: verdictOf(base), base, done, flip };
}

/** 連續加成倍率（C9）：streak 是含這份在內、連續基本分 ≥ 80 的份數 */
export function multiplierFor(streak: number): number {
  for (const tier of SCORE.streakTiers) if (streak >= tier.from) return tier.multiplier;
  return 1;
}

/** 這份實得分數：基本分 × 加成，四捨五入 */
export const dishPoints = (base: number, streak: number): number => Math.round(base * multiplierFor(streak));
