import { z } from "zod";
import { INPUTS, RULES_VERSION, type InputKind } from "./config";
import {
  AVATAR_COLORS,
  TOP_CACHE_SECONDS,
  TOP_LIMIT,
  TOP_PREVIEW,
  avatarColor,
  pointsToTop,
  weekRange,
  type TopRow as BaseRow,
} from "../precise-stop/leaderboard";
import { taiwanDateKey } from "../precise-stop/route";

/**
 * 早餐店翻蛋餅的全站排行（T 組）：前端和伺服器共用的規則與格式。純邏輯。
 * 兩張榜：本週（台灣時間週一 00:00 重置）與歷史最佳；手機和電腦同榜（T1）。
 * 排序：總分高的在前；同分份數少的在前；再同先達成的在前。每人每張榜一列（T2）。
 */
export { AVATAR_COLORS, TOP_CACHE_SECONDS, TOP_LIMIT, TOP_PREVIEW, avatarColor, pointsToTop };

export const SCOPES = ["week", "all"] as const;
export type Scope = (typeof SCOPES)[number];
export const isScope = (value: unknown): value is Scope => typeof value === "string" && (SCOPES as readonly string[]).includes(value);

/** 一列：比精準停車多份數與操作方式（T3） */
export type TopRow = BaseRow & { dishes: number; input: InputKind };
export type TopResponse = { scope: Scope; period: string; total: number; rows: TopRow[] };
/** 自己的名次。這張榜沒有成績時 rank、score、dishes 是 null */
/** period：實際查的那一期（和前 100 名的 period 比對，跨週時不混用兩週的結果，Codex 審查第 3 輪） */
export type MineResponse = { period: string; rank: number | null; score: number | null; dishes: number | null; total: number; toTop100: number | null };

/** 資料表裡的 period：歷史是 all，本週是那一週週一的台灣日期 */
export const ALL_PERIOD = "all";

/** 這張榜現在的期間：本週是這週週一（換週自動是新的一份快取，T5）、歷史是 all */
export const periodOf = (scope: Scope, now: number): string => (scope === "week" ? weekRange(taiwanDateKey(now)).from : ALL_PERIOD);

/** 排行榜邊緣快取的路徑：帶規則版本與期間 */
export const topCachePath = (scope: Scope, period: string) => `/__edge-cache/egg-crepe-flip/leaderboard/v${RULES_VERSION}/${scope}/${period}`;

const nick = z.object({
  adj: z.number().int().min(0),
  noun: z.number().int().min(0),
  num: z.number().int().min(0),
  custom: z.string().nullable(),
});
const topSchema = z.object({
  scope: z.enum(SCOPES),
  period: z.string(),
  total: z.number().int().min(0),
  rows: z
    .array(
      z.object({
        rank: z.number().int().min(1),
        nick,
        guest: z.boolean(),
        score: z.number().int().min(0),
        dishes: z.number().int().min(0),
        input: z.enum(INPUTS),
        achievedAt: z.string(),
        color: z.number().int().min(0),
      }),
    )
    .max(TOP_LIMIT),
});
const mineSchema = z.object({
  period: z.string().min(1).max(16),
  rank: z.number().int().min(1).nullable(),
  score: z.number().int().min(0).nullable(),
  dishes: z.number().int().min(0).nullable(),
  total: z.number().int().min(0),
  toTop100: z.number().int().min(1).nullable(),
});

/** 伺服器回應的格式檢查；不對就當作讀不到（T7） */
export const parseTop = (raw: unknown): TopResponse | null => (topSchema.safeParse(raw).data ?? null) as TopResponse | null;
export const parseMine = (raw: unknown): MineResponse | null => mineSchema.safeParse(raw).data ?? null;
