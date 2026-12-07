import type { InputKind } from "./config";

/**
 * 最佳紀錄的格式。獨立成一個檔案：伺服器端的程式也要用這個型別，不能順便引入 records.ts（它用到瀏覽器的 localStorage）。
 * 比較規則（T2）：總分高的較好；同分份數少的較好；再同先達成的較好。
 */
export type Best = { score: number; dishes: number; input: InputKind; achievedAt: number };
/** 帳號紀錄（伺服器存的）：歷史最佳一筆 */
export type AccountRecords = { best: Best | null };
/** 本機紀錄：帳號紀錄＋最多份數、最長連續（只存本機，P2） */
export type Records = AccountRecords & { mostDishes: number | null; longestStreak: number | null };

/** a 和 b 誰比較好：負數表示 a 較好 */
export function compareBest(a: Pick<Best, "score" | "dishes" | "achievedAt">, b: Pick<Best, "score" | "dishes" | "achievedAt">): number {
  if (a.score !== b.score) return b.score - a.score;
  if (a.dishes !== b.dishes) return a.dishes - b.dishes;
  return a.achievedAt - b.achievedAt;
}
