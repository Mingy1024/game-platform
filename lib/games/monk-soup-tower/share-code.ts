import { LIMITS, RULES_VERSION, SEED, TEMP } from "./config";
import { displayTemp, gradeOf, legacyGradeOf, legacyScoreOf, legacyTempFactor, scoreOf, tempBand, type Grade, type TempBand } from "./scoring";
import type { Mode } from "./tower";

/**
 * 成績代碼（J3）：把送達塔頂的一局編進網址，分享連結不需要資料庫。
 * 第 2、3 版的內容是規則版本、模式、塔號（隨機模式）、湯量（千分比）、溫度（0.1℃）、總時間、得分與是否破紀錄。
 * 溫度不能從時間算出來（只在走路時降），所以直接編進去；得分一定要等於「湯量與溫度算出來的分數」。
 * 第 1 版（2026-11-28～11-30）、第 2 版（11-30～12-06）分享出去的代碼照舊解得開，但標成舊版（J8）：
 * 顯示「這是舊版的成績」、不提供挑戰同一座塔，分數與評級照當時的規則算。
 * 被改過、格式不對都回傳 null。
 */
const V1 = 1;
const V2 = 2;
const V1_BYTES = 1 + 1 + 4 + 2 + 4 + 2 + 1;
const BYTES = 1 + 1 + 4 + 2 + 2 + 4 + 2 + 1;

export type SharedRun = {
  mode: Mode;
  /** 隨機模式的塔號；固定關卡是 null */
  seed: number | null;
  /** 剩下的湯（千分比） */
  soup: number;
  /** 送到時的溫度（1 位小數） */
  temp: number;
  timeMs: number;
  score: number;
  newRecord: boolean;
};

export type DecodedRun = SharedRun & { band: TempBand; grade: Grade; /** 舊版（第 1、2 版）規則的成績 */ legacy: boolean };

function checksum(bytes: Uint8Array, length: number): number {
  let sum = 0x6b;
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

const tenths = (celsius: number) => Math.max(0, Math.min(TEMP.start * 10, Math.round(celsius * 10)));

export function encodeRun(run: SharedRun, version: number = RULES_VERSION): string {
  const bytes = new Uint8Array(BYTES);
  const view = new DataView(bytes.buffer);
  view.setUint8(0, version);
  view.setUint8(1, (run.mode === "random" ? 1 : 0) | (run.newRecord ? 2 : 0));
  view.setUint32(2, run.mode === "random" ? (run.seed ?? 0) : 0);
  view.setUint16(6, Math.max(0, Math.min(1000, Math.round(run.soup))));
  view.setUint16(8, tenths(run.temp));
  view.setUint32(10, Math.max(0, Math.round(run.timeMs)));
  view.setUint16(14, Math.max(0, Math.min(1000, Math.round(run.score))));
  bytes[BYTES - 1] = checksum(bytes, BYTES - 1);
  return toBase64Url(bytes);
}

/** 第 1 版的規則：溫度從開局就每秒降 0.3℃（含畫線），評級 820／680／480 */
const v1Temp = (ms: number) => Math.max(0, TEMP.start - (0.3 * ms) / 1000);
const v1Display = (ms: number) => Math.floor(v1Temp(ms) * 10 + 1e-9) / 10;
const v1Score = (soup: number, ms: number) => Math.max(0, Math.min(1000, Math.round(Math.max(0, Math.min(1000, soup)) * legacyTempFactor(v1Temp(ms)))));

/** 第 1 版的代碼（測試用：產生一個舊版代碼） */
export function encodeLegacyRun(run: Omit<SharedRun, "temp">): string {
  const bytes = new Uint8Array(V1_BYTES);
  const view = new DataView(bytes.buffer);
  view.setUint8(0, V1);
  view.setUint8(1, (run.mode === "random" ? 1 : 0) | (run.newRecord ? 2 : 0));
  view.setUint32(2, run.mode === "random" ? (run.seed ?? 0) : 0);
  view.setUint16(6, Math.max(0, Math.min(1000, Math.round(run.soup))));
  view.setUint32(8, Math.max(0, Math.round(run.timeMs)));
  view.setUint16(12, Math.max(0, Math.min(1000, Math.round(run.score))));
  bytes[V1_BYTES - 1] = checksum(bytes, V1_BYTES - 1);
  return toBase64Url(bytes);
}

function header(view: DataView): { mode: Mode; seed: number | null; newRecord: boolean } | null {
  const flags = view.getUint8(1);
  if (flags > 0b11) return null;
  const mode: Mode = flags & 1 ? "random" : "fixed";
  const rawSeed = view.getUint32(2);
  if (mode === "random" && (rawSeed < SEED.min || rawSeed > SEED.max)) return null;
  if (mode === "fixed" && rawSeed !== 0) return null;
  return { mode, seed: mode === "random" ? rawSeed : null, newRecord: (flags & 2) !== 0 };
}

export function decodeRun(code: string): DecodedRun | null {
  if (typeof code !== "string" || code.length > 64) return null;
  const bytes = fromBase64Url(code);
  if (!bytes || (bytes.length !== BYTES && bytes.length !== V1_BYTES)) return null;
  if (bytes[bytes.length - 1] !== checksum(bytes, bytes.length - 1)) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const version = view.getUint8(0);
  const head = header(view);
  if (!head) return null;

  if (version === V1 && bytes.length === V1_BYTES) {
    const soup = view.getUint16(6);
    const timeMs = view.getUint32(8);
    const score = view.getUint16(12);
    if (soup > 1000 || timeMs < LIMITS.minTimeMs || timeMs > LIMITS.maxTimeMs) return null;
    if (score !== v1Score(soup, timeMs)) return null;
    const run = { ...head, soup, timeMs, score };
    if (encodeLegacyRun(run) !== code) return null;
    const temp = v1Display(timeMs);
    return { ...run, temp, band: tempBand(temp), grade: legacyGradeOf(score, 1), legacy: true };
  }

  if ((version !== RULES_VERSION && version !== V2) || bytes.length !== BYTES) return null;
  const legacy = version === V2;
  const soup = view.getUint16(6);
  const temp = view.getUint16(8) / 10;
  const timeMs = view.getUint32(10);
  const score = view.getUint16(14);
  if (soup > 1000 || temp > TEMP.start || timeMs < LIMITS.minTimeMs || timeMs > LIMITS.maxTimeMs) return null;
  if (score !== (legacy ? legacyScoreOf(soup, temp) : scoreOf(soup, temp))) return null;
  const run: SharedRun = { ...head, soup, temp: displayTemp(temp), timeMs, score };
  // 只接受正規的編碼：同一份成績不能有好幾種寫法
  if (encodeRun(run, version) !== code) return null;
  return { ...run, band: tempBand(run.temp), grade: legacy ? legacyGradeOf(score, 2) : gradeOf(score), legacy };
}
