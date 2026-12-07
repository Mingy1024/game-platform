import { describe, expect, it } from "vitest";
import type { PrismaClient } from "@/generated/prisma/client";
import { applyEggCrepeFlipSync } from "@/server/utils/egg-crepe-flip-records";

type Row = { score: number; dishes: number; achievedAt: Date };

/** 只記下寫進哪些期間的假資料庫（updateMany 一律當作沒有更差的列，讓流程走 findUnique／create） */
function fakeDb() {
  const rows = new Map<string, Row>();
  const db = {
    eggCrepeFlipBest: {
      updateMany: async () => ({ count: 0 }),
      findUnique: async ({ where }: { where: { playerId_period: { period: string } } }) => rows.get(where.playerId_period.period) ?? null,
      create: async ({ data }: { data: Row & { period: string } }) => {
        rows.set(data.period, data);
        return data;
      },
    },
  };
  return { db: db as unknown as PrismaClient, rows };
}

describe("P4 P12 同一筆跨週一重送", () => {
  it("裝置時鐘快 2 分鐘：週日 23:59 第一次送、週一 00:02 重送，只進一週的榜（Codex 審查第 1 輪）", async () => {
    const { db, rows } = fakeDb();
    // 台灣時間 2026-12-07（週一）00:01 = UTC 12-06 16:01
    const achievedAt = Date.UTC(2026, 11, 6, 16, 1);
    const body = { rules: 1 as const, syncId: "s".repeat(8), playerId: null, bests: [{ score: 500, dishes: 6, input: "hold" as const, achievedAt }] };
    await applyEggCrepeFlipSync(db, "p1", body, Date.UTC(2026, 11, 6, 15, 59));
    await applyEggCrepeFlipSync(db, "p1", body, Date.UTC(2026, 11, 6, 16, 2));
    expect([...rows.keys()].sort()).toEqual(["2026-12-07", "all"]);
    // 週榜那一列的達成時間不早於那一週的週一 00:00（台灣時間）
    expect(rows.get("2026-12-07")!.achievedAt.getTime()).toBeGreaterThanOrEqual(Date.UTC(2026, 11, 6, 16, 0));
  });
});
