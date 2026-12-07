import { z } from "zod";
import { CLOCK_SKEW_MS, MAX_SYNC_BODY_BYTES } from "../precise-stop/account-records";
import { weekRange } from "../precise-stop/leaderboard";
import { taiwanDateKey } from "../precise-stop/route";
import { INPUTS, LIMITS, RULES_VERSION, SCORE } from "./config";
import { compareBest, type AccountRecords, type Best } from "./types";

/**
 * 早餐店翻蛋餅的帳號紀錄：前端和伺服器共用的格式與檢查（P 組）。
 * 純邏輯，不碰資料庫和瀏覽器。只存取最佳的紀錄，沒有累計次數，所以重送是冪等的。
 * 一筆候選會同時更新「歷史」和「達成那一週」兩張榜，所以待上傳的去重以「達成那一週」為單位（docs/plans/archive/egg-crepe-flip.md）。
 */
export { CLOCK_SKEW_MS, MAX_SYNC_BODY_BYTES };
export type { AccountRecords };
export const MAX_SYNC_BESTS = 8;

/** 一筆候選（就是 Best） */
export type BestEntry = Best;

/** 這筆成績算哪一週：達成時間換成台灣日期，取那一週的週一（P12） */
export const weekOf = (achievedAt: number): string => weekRange(taiwanDateKey(achievedAt)).from;

export type SyncBody = { rules: typeof RULES_VERSION; syncId: string; playerId: string | null; bests: BestEntry[]; consent?: true };

const entry = z
  .strictObject({
    score: z.number().int().min(0).max(LIMITS.maxScore),
    dishes: z.number().int().min(1).max(LIMITS.maxDishes),
    input: z.enum(INPUTS),
    achievedAt: z.number().int().min(0),
  })
  .refine((e) => e.score <= e.dishes * SCORE.dishMax);
const syncSchema = z.strictObject({
  rules: z.literal(RULES_VERSION),
  syncId: z.string().regex(/^[A-Za-z0-9_-]{8,64}$/),
  playerId: z.string().min(1).max(64).nullable(),
  bests: z.array(entry).max(MAX_SYNC_BESTS),
  consent: z.literal(true).optional(),
});

/** 單筆格式與範圍對不對（前端送出前先濾掉，不讓一筆壞資料害整批 400） */
export const validEntry = (e: unknown): e is BestEntry => entry.safeParse(e).success;

/** 創下時間比現在晚超過時鐘誤差（手機時鐘快太多）的略過那一筆，不讓整批被拒（P5） */
export const isAcceptable = (e: BestEntry, now: number): boolean => e.achievedAt <= now + CLOCK_SKEW_MS;

/** 檢查同步請求（只檢查範圍，不重算分數，T12）。格式或範圍不對回傳 null */
export function parseSyncBody(raw: unknown, now: number): SyncBody | null {
  const parsed = syncSchema.safeParse(raw);
  if (!parsed.success) return null;
  return { ...parsed.data, bests: parsed.data.bests.filter((e) => isAcceptable(e, now)) };
}

/** a 比 b 好嗎：總分高、同分份數少、再同先達成（P4） */
export const entryBetter = (a: BestEntry, b: BestEntry): boolean => compareBest(a, b) < 0;

/** 同一週只留最好的一筆 */
export function dedupeBests(entries: BestEntry[]): BestEntry[] {
  const map = new Map<string, BestEntry>();
  for (const e of entries) {
    const key = weekOf(e.achievedAt);
    const current = map.get(key);
    if (!current || entryBetter(e, current)) map.set(key, e);
  }
  return [...map.values()];
}

/** 把還沒存到帳號的紀錄疊到帳號紀錄上（取最佳） */
export function overlay(base: AccountRecords, bests: BestEntry[]): AccountRecords {
  let best = base.best;
  for (const e of bests) if (best === null || compareBest(e, best) < 0) best = e;
  return { best };
}

const bestSchema = z
  .object({ score: z.number().int().min(0), dishes: z.number().int().min(1), input: z.enum(INPUTS), achievedAt: z.number().int().min(0) })
  .nullable();

/** 伺服器回應的格式檢查（前端用）；不對就當作失敗 */
export function parseAccountRecords(raw: unknown): AccountRecords | null {
  const parsed = z.object({ best: bestSchema }).safeParse(raw);
  return parsed.success ? { best: parsed.data.best } : null;
}
