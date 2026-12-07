import { isInputKind, LIMITS } from "./config";
import { compareBest, type AccountRecords, type Best, type Records } from "./types";

export type { Best, Records };

/**
 * 本機紀錄（J1）：最佳總分（含份數、操作方式、達成時間）、最多份數、最長連續。
 * 瀏覽器不允許儲存（無痕模式、關閉 Cookie）時，讀寫都安靜地失敗，遊戲照常能玩（J2）。
 */
const KEY = "game-station:egg-crepe-flip:v1";

export const emptyRecords = (): Records => ({ best: null, mostDishes: null, longestStreak: null });

export type Store = Pick<Storage, "getItem" | "setItem"> & Partial<Pick<Storage, "removeItem">>;

export function getStore(): Store | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

const int = (value: unknown, min: number, max: number): value is number =>
  typeof value === "number" && Number.isInteger(value) && value >= min && value <= max;

export function parseBest(value: unknown): Best | null {
  const v = value as Partial<Best> | null;
  if (!v || !int(v.dishes, 1, LIMITS.maxDishes) || !int(v.score, 0, Math.min(LIMITS.maxScore, v.dishes * 150))) return null;
  if (!isInputKind(v.input) || typeof v.achievedAt !== "number" || !Number.isFinite(v.achievedAt)) return null;
  return { score: v.score, dishes: v.dishes, input: v.input, achievedAt: v.achievedAt };
}

export function parseRecords(raw: string | null): Records {
  if (!raw) return emptyRecords();
  try {
    const data = JSON.parse(raw) as Partial<Records>;
    return {
      best: parseBest(data.best),
      mostDishes: int(data.mostDishes, 1, LIMITS.maxDishes) ? data.mostDishes : null,
      longestStreak: int(data.longestStreak, 1, LIMITS.maxDishes) ? data.longestStreak : null,
    };
  } catch {
    return emptyRecords();
  }
}

export function loadRecords(store: Store | null = getStore()): Records {
  if (!store) return emptyRecords();
  try {
    return parseRecords(store.getItem(KEY));
  } catch {
    return emptyRecords();
  }
}

/** 一局的結果 */
export type RunRecord = Best & { longestStreak: number };

export type SaveOutcome = {
  records: Records;
  /** 這一局之前的紀錄 */
  previous: Records;
  /** 破了最佳總分（第一局也算；同分份數少也算；完全平手不算，J7） */
  newBest: boolean;
  /** 有沒有成功寫進瀏覽器 */
  saved: boolean;
};

/** a 比 b 好嗎；平手（分數、份數都一樣）不算 */
export const better = (a: Best, b: Best | null): boolean => b === null || a.score > b.score || (a.score === b.score && a.dishes < b.dishes);

const higher = (a: number | null, b: number | null) => (a === null ? b : b === null ? a : Math.max(a, b));
const positive = (value: number) => (value > 0 ? value : null);

/** 套用一局的結果，回傳新的紀錄（不寫入）。總分 0 的局不算最佳 */
export function applyRun(records: Records, run: RunRecord): Omit<SaveOutcome, "saved"> {
  const best: Best = { score: run.score, dishes: run.dishes, input: run.input, achievedAt: run.achievedAt };
  const newBest = run.score > 0 && run.dishes > 0 && better(best, records.best);
  return {
    records: {
      best: newBest ? best : records.best,
      mostDishes: higher(records.mostDishes, positive(run.dishes)),
      longestStreak: higher(records.longestStreak, positive(run.longestStreak)),
    },
    previous: records,
    newBest,
  };
}

/** base：目前以哪一份紀錄為準（儲存失敗時是記憶體裡的那份）；沒給就讀磁碟 */
export function saveRun(run: RunRecord, store: Store | null = getStore(), base?: Records): SaveOutcome {
  const outcome = applyRun(base ?? loadRecords(store), run);
  return { ...outcome, saved: writeRecords(outcome.records, store) };
}

/** 整份換掉。回傳有沒有成功寫進瀏覽器 */
export function writeRecords(records: Records, store: Store | null = getStore()): boolean {
  if (!store) return false;
  try {
    store.setItem(KEY, JSON.stringify(records));
    return true;
  } catch {
    return false;
  }
}

const bestOf = (a: Best | null, b: Best | null): Best | null => (a === null ? b : b === null ? a : compareBest(b, a) < 0 ? b : a);

/** 帳號紀錄和本機紀錄各取最佳；最多份數、最長連續只有本機有 */
export const mergeRecords = (account: AccountRecords, local: Records): Records => ({ ...local, best: bestOf(account.best, local.best) });

/** 兩份本機紀錄各取最佳（結算時合併磁碟與這一頁的快取） */
export const mergeLocal = (a: Records, b: Records): Records => ({
  best: bestOf(a.best, b.best),
  mostDishes: higher(a.mostDishes, b.mostDishes),
  longestStreak: higher(a.longestStreak, b.longestStreak),
});

export const RECORDS_KEY = KEY;
