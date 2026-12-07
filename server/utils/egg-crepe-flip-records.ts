import { Prisma, type PrismaClient } from "@/generated/prisma/client";
import { UnauthorizedError } from "@/lib/account/player";
import { weekOf, type AccountRecords, type SyncBody } from "@/lib/games/egg-crepe-flip/account-records";
import { isInputKind } from "@/lib/games/egg-crepe-flip/config";
import { ALL_PERIOD } from "@/lib/games/egg-crepe-flip/leaderboard";

/**
 * 早餐店翻蛋餅的帳號紀錄：讀取、合併本機送來的紀錄（P2、P4）。
 * 一筆候選同時更新「歷史」與「達成那一週」兩列，各自取最佳（總分高、同分份數少、再同先達成）。
 * D1 沒有交易，每一步都寫成可以重複執行、彼此搶先也不會出錯的條件更新。
 */

/** 帳號紀錄：歷史最佳一筆 */
export async function readEggCrepeFlipRecords(db: PrismaClient, playerId: string): Promise<AccountRecords> {
  const row = await db.eggCrepeFlipBest.findUnique({ where: { playerId_period: { playerId, period: ALL_PERIOD } } });
  if (!row || !isInputKind(row.input)) return { best: null };
  return { best: { score: row.score, dishes: row.dishes, input: row.input, achievedAt: row.achievedAt.getTime() } };
}

const isCode = (error: unknown, code: string) => error instanceof Prisma.PrismaClientKnownRequestError && error.code === code;

/** 寫入時玩家剛被刪除（外鍵不存在）：當作未登入 */
function rethrow(error: unknown): never {
  if (isCode(error, "P2003")) throw new UnauthorizedError("帳號已刪除");
  throw error;
}

const MAX_ATTEMPTS = 3;

type Data = { score: number; dishes: number; input: string; achievedAt: Date };

/** 某一列取最佳：比較差的才換掉，沒有就建立 */
async function keepBest(db: PrismaClient, playerId: string, period: string, data: Data) {
  const key = { playerId, period };
  const worse = {
    OR: [
      { score: { lt: data.score } },
      { score: data.score, dishes: { gt: data.dishes } },
      { score: data.score, dishes: data.dishes, achievedAt: { gt: data.achievedAt } },
    ],
  };
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const { count } = await db.eggCrepeFlipBest.updateMany({ where: { ...key, ...worse }, data });
    if (count > 0) return;
    const exists = await db.eggCrepeFlipBest.findUnique({ where: { playerId_period: key }, select: { score: true, dishes: true, achievedAt: true } });
    if (exists) {
      const notWorse =
        exists.score > data.score ||
        (exists.score === data.score && (exists.dishes < data.dishes || (exists.dishes === data.dishes && exists.achievedAt <= data.achievedAt)));
      if (notWorse) return;
      continue;
    }
    try {
      await db.eggCrepeFlipBest.create({ data: { ...key, ...data } });
      return;
    } catch (error) {
      if (!isCode(error, "P2002")) rethrow(error);
    }
  }
}

/** 合併一批本機紀錄（P4）。週用達成時間（夾到不晚於現在）換算台灣時間的週一（P12） */
export async function applyEggCrepeFlipSync(db: PrismaClient, playerId: string, body: SyncBody, now: number): Promise<void> {
  for (const entry of body.bests) {
    const at = Math.min(entry.achievedAt, now);
    const data = { score: entry.score, dishes: entry.dishes, input: entry.input, achievedAt: new Date(at) };
    await keepBest(db, playerId, ALL_PERIOD, data);
    await keepBest(db, playerId, weekOf(at), data);
  }
}
