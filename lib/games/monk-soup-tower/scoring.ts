import { SCORE, TEMP } from "./config";

/**
 * 計分（C 組，第 3 版）。湯量用千分比（permille，0～1000）保存，畫面顯示時四捨五入成 %。
 * 溫度只在走路時降（每秒 0.4℃，用模擬時間；畫線、過層、暫停、墜落演出都不降，C1）。
 * 得分 = round(湯量% × 10 × 溫度係數) = round(湯量千分比 × 溫度係數)，0～1000（C4）。
 * 舊版（第 1、2 版）的成績代碼仍要算得回當時的分數（J3），所以另外留一份舊的係數與評級。
 */
export type Grade = "S" | "A" | "B" | "C";
export type TempBand = "hot" | "veryWarm" | "warm" | "cold";

/** 走了 walkMs 毫秒（模擬時間）之後的溫度（C1）。不會低於 0℃ */
export const temperatureAfter = (walkMs: number): number => Math.max(0, TEMP.start - (TEMP.perSecond * walkMs) / 1000);

/** 溫度分段（C2）：70 以上熱騰騰、60～70 還很熱、50～60 溫溫的、低於 50 涼掉了；邊界屬於較熱的一段 */
export function tempBand(celsius: number): TempBand {
  if (celsius >= TEMP.hot) return "hot";
  if (celsius >= TEMP.warm) return "veryWarm";
  if (celsius >= TEMP.cold) return "warm";
  return "cold";
}

/** 溫度係數（C3）：50～80℃ 從 0.5 到 1.0；低於 50℃ 涼掉 0.4 */
export function tempFactor(celsius: number): number {
  if (celsius < TEMP.cold) return SCORE.coldFactor;
  const t = Math.min(TEMP.start, celsius);
  const base = SCORE.factorAt50;
  return base + ((1 - base) * (t - TEMP.cold)) / (TEMP.start - TEMP.cold);
}

/** 第 1、2 版的溫度係數：50～80℃ 從 0.7 到 1.0；低於 50℃ 0.5（舊成績代碼用） */
export function legacyTempFactor(celsius: number): number {
  if (celsius < TEMP.cold) return 0.5;
  const t = Math.min(TEMP.start, celsius);
  return 0.7 + (0.3 * (t - TEMP.cold)) / (TEMP.start - TEMP.cold);
}

/** 舊版的評級門檻：第 1 版 S 820／A 680／B 480，第 2 版 S 740／A 620／B 450 */
const LEGACY_GRADES = {
  1: { S: 820, A: 680, B: 480 },
  2: { S: 740, A: 620, B: 450 },
} as const;

/** 舊版的得分（第 1、2 版的係數相同） */
export function legacyScoreOf(soupPermille: number, celsius: number): number {
  const soup = Math.max(0, Math.min(1000, soupPermille));
  return Math.max(0, Math.min(SCORE.max, Math.round(soup * legacyTempFactor(celsius) + 1e-9)));
}

export function legacyGradeOf(score: number, version: 1 | 2): Grade {
  const g = LEGACY_GRADES[version];
  return score >= g.S ? "S" : score >= g.A ? "A" : score >= g.B ? "B" : "C";
}

/**
 * 顯示用的溫度（1 位小數，無條件捨去）。不能四捨五入：49.97℃ 已經「涼掉了」，顯示成 50℃ 會和分段矛盾。
 * 結算與成績代碼都用這個值算分，分享連結才能從代碼裡的溫度算回同樣的分數（J3）。
 */
export const displayTemp = (celsius: number): number => Math.floor(Math.max(0, celsius) * 10 + 1e-6) / 10;

/** 得分（C4）。soupPermille：剩下的湯（千分比）；celsius：送到時的溫度（用 displayTemp 之後的值） */
export function scoreOf(soupPermille: number, celsius: number): number {
  const soup = Math.max(0, Math.min(1000, soupPermille));
  return Math.max(0, Math.min(SCORE.max, Math.round(soup * tempFactor(celsius) + 1e-9)));
}

/** 評級（C5）：S ≥ 580、A ≥ 480、B ≥ 360、其餘 C */
export function gradeOf(score: number): Grade {
  if (score >= SCORE.grades.S) return "S";
  if (score >= SCORE.grades.A) return "A";
  if (score >= SCORE.grades.B) return "B";
  return "C";
}

/** 兩筆成績誰比較好（C7）：分數高的較好；同分時間短的較好。a 比 b 好回傳負數 */
export const compareRuns = (a: { score: number; timeMs: number }, b: { score: number; timeMs: number }): number =>
  b.score - a.score || a.timeMs - b.timeMs;

/** 顯示用的湯量 %（四捨五入到整數） */
export const soupPercent = (permille: number): number => Math.round(Math.max(0, permille) / 10);

/** 秒數顯示（一位小數），小數點依語系：越南文、葡文是逗號（翻譯版面檢查） */
export const secondsText = (ms: number, locale: string): string =>
  new Intl.NumberFormat(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(Math.round(ms / 100) / 10);
