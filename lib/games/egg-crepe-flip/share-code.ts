import { INPUTS, LIMITS, RULES_VERSION, SCORE, type InputKind } from "./config";

/**
 * 成績代碼（J3）：把一局的結果編進網址，分享連結不需要資料庫。
 * 內容：規則版本、總分、份數、完美份數、最長連續、操作方式、是否破紀錄、本週名次（沒有是 0）、檢查碼。
 * 總分不能從其他欄位算出來（每份隨機），所以只檢查範圍：總分 ≤ 份數 × 150、完美與連續 ≤ 份數。
 * 被改過、格式不對都回傳 null。
 */
const BYTES = 1 + 2 + 1 + 1 + 1 + 1 + 1 + 2 + 1;

export type SharedRun = {
  score: number;
  dishes: number;
  perfects: number;
  longestStreak: number;
  input: InputKind;
  newRecord: boolean;
  /** 本週名次（結算時讀到的）；沒有是 null */
  weekRank: number | null;
};

function checksum(bytes: Uint8Array, length: number): number {
  let sum = 0x3c;
  for (let i = 0; i < length; i++) sum = (sum * 31 + bytes[i]!) & 0xff;
  return sum;
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(text: string): Uint8Array | null {
  if (!/^[A-Za-z0-9_-]+$/.test(text)) return null;
  try {
    const binary = atob(text.replace(/-/g, "+").replace(/_/g, "/"));
    return Uint8Array.from(binary, (char) => char.charCodeAt(0));
  } catch {
    return null;
  }
}

/** 範圍合理嗎（J3） */
export function validRun(run: SharedRun): boolean {
  const int = (v: number, min: number, max: number) => Number.isInteger(v) && v >= min && v <= max;
  return (
    int(run.dishes, 1, LIMITS.maxDishes) &&
    int(run.score, 0, Math.min(LIMITS.maxScore, run.dishes * SCORE.dishMax)) &&
    int(run.perfects, 0, run.dishes) &&
    int(run.longestStreak, 0, run.dishes) &&
    (INPUTS as readonly string[]).includes(run.input) &&
    (run.weekRank === null || int(run.weekRank, 1, 65535))
  );
}

export function encodeRun(run: SharedRun): string {
  const bytes = new Uint8Array(BYTES);
  const view = new DataView(bytes.buffer);
  view.setUint8(0, RULES_VERSION);
  view.setUint16(1, run.score);
  view.setUint8(3, run.dishes);
  view.setUint8(4, run.perfects);
  view.setUint8(5, run.longestStreak);
  view.setUint8(6, INPUTS.indexOf(run.input));
  view.setUint8(7, run.newRecord ? 1 : 0);
  view.setUint16(8, run.weekRank ?? 0);
  view.setUint8(10, checksum(bytes, BYTES - 1));
  return toBase64Url(bytes);
}

export function decodeRun(code: string): SharedRun | null {
  const bytes = fromBase64Url(code);
  if (!bytes || bytes.length !== BYTES) return null;
  if (bytes[BYTES - 1] !== checksum(bytes, BYTES - 1)) return null;
  const view = new DataView(bytes.buffer);
  if (view.getUint8(0) !== RULES_VERSION) return null;
  const input = INPUTS[view.getUint8(6)];
  const flag = view.getUint8(7);
  if (!input || flag > 1) return null;
  const rank = view.getUint16(8);
  const run: SharedRun = {
    score: view.getUint16(1),
    dishes: view.getUint8(3),
    perfects: view.getUint8(4),
    longestStreak: view.getUint8(5),
    input,
    newRecord: flag === 1,
    weekRank: rank === 0 ? null : rank,
  };
  return validRun(run) ? run : null;
}
