import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { addPlayer, iso, sqliteD1 } from "@/lib/__tests__/d1-sqlite";
import { mergeGuest } from "@/lib/account/guest-merge";
import { readMonkMine, readMonkTop } from "@/server/utils/leaderboard";
import { dictionaries } from "@/lib/i18n/dictionaries";
import { LOCALES } from "@/lib/i18n/locales";
import { dedupeBests, isAcceptable, overlay, parseAccountRecords, parseSyncBody, type BestEntry } from "../account-records";
import { SCOPES, isScope, parseMine, parseTop, periodOf, topCachePath } from "../leaderboard";
import { localBest } from "../leaderboard-client";
import { gameMetadata, sharedBanner, sharedMetadata } from "../meta";
import { applyRun, emptyRecords, LEGACY_KEYS, loadRecords, mergeLocal, mergeRecords, parseRecords, RECORDS_KEY, saveRun, SUMMIT_FLOOR, type Store } from "../records";
import { scoreOf } from "../scoring";
import { shareable } from "../config";
import { decodeRun, encodeLegacyRun, encodeRun } from "../share-code";
import { AUDIO_READY, SOUND_FILES, sloshGain, soundFor, soundsFor, tickTimes } from "../sound-mix";
import { addToInbox, dropForeignInflight, LEGACY_INBOX_PREFIXES, LEGACY_PENDING_KEYS, loadPending, markInflight, parsePending, prune, readInbox, removeConfirmed, removeInbox, resetPending, runEntries, savePending, withBests } from "../sync-state";

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 10, 28, 4);
const memory = (): Store & { data: Map<string, string>; removeItem(key: string): void; key(i: number): string | null; length: number } => {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, value),
    removeItem: (key) => void data.delete(key),
    key: (i) => [...data.keys()][i] ?? null,
    get length() {
      return data.size;
    },
  };
};
const run = (mode: "fixed" | "random", score: number | null, timeMs = 50_000, floor = SUMMIT_FLOOR) => ({
  mode,
  floor,
  best: score === null ? null : { score, timeMs },
});

describe("J1 J2 本機紀錄", () => {
  it("J1 兩種模式各自比較；分數高的較好，同分時間短的較好；完全平手不算新紀錄", () => {
    const first = applyRun(emptyRecords(), run("fixed", 700));
    expect(first).toMatchObject({ newBest: true, newFloor: true });
    expect(first.records.fixed).toEqual({ score: 700, timeMs: 50_000 });
    expect(first.records.random).toBeNull();
    expect(applyRun(first.records, run("fixed", 700)).newBest).toBe(false);
    expect(applyRun(first.records, run("fixed", 700, 49_000)).newBest).toBe(true);
    expect(applyRun(first.records, run("fixed", 699, 10_000)).newBest).toBe(false);
    expect(applyRun(first.records, run("random", 100)).newBest).toBe(true);
  });
  it("J1 失敗只更新最高到達層數，不動分數；送達塔頂記為塔頂", () => {
    const fell = applyRun(emptyRecords(), run("random", null, 0, 3));
    expect(fell).toMatchObject({ newBest: false, newFloor: true });
    expect(fell.records.floors.random).toBe(3);
    expect(fell.records.random).toBeNull();
    expect(applyRun(fell.records, run("random", null, 0, 2)).newFloor).toBe(false);
    expect(applyRun(fell.records, run("random", 500)).records.floors.random).toBe(SUMMIT_FLOOR);
  });
  it("存進 localStorage、讀得回來；壞資料當作空的；和帳號紀錄合併各取最佳、層數留本機", () => {
    const store = memory();
    saveRun(run("fixed", 810, 40_000), store);
    expect(loadRecords(store).fixed).toEqual({ score: 810, timeMs: 40_000 });
    expect(parseRecords("{bad")).toEqual(emptyRecords());
    expect(parseRecords(JSON.stringify({ fixed: { score: 2000, timeMs: 1 } })).fixed).toBeNull();
    const local = { ...emptyRecords(), fixed: { score: 800, timeMs: 30_000 }, floors: { fixed: 6, random: 2 } };
    const merged = mergeRecords({ fixed: { score: 800, timeMs: 35_000 }, random: { score: 400, timeMs: 1 } }, local);
    expect(merged).toEqual({ fixed: { score: 800, timeMs: 30_000 }, random: { score: 400, timeMs: 1 }, floors: { fixed: 6, random: 2 } });
  });
  it("J2 不能儲存時照常能算（saved: false）", () => {
    const broken: Store = { getItem: () => null, setItem: () => { throw new Error("quota"); } };
    const outcome = saveRun(run("fixed", 600), broken);
    expect(outcome.saved).toBe(false);
    expect(outcome.newBest).toBe(true);
    expect(saveRun(run("fixed", 600), null).saved).toBe(false);
  });
});

describe("P4 P5 帳號紀錄的檢查", () => {
  const entry = (over: Partial<BestEntry> = {}): BestEntry => ({ mode: "fixed", score: 800, timeMs: 40_000, achievedAt: NOW, ...over });
  const body = (bests: unknown[]) => ({ rules: 3, syncId: "abcdefgh12", playerId: "p1", bests });
  it("P5 格式或範圍不對整批拒絕：mode 只能 fixed、random；分數 0～1000 整數；時間 1 秒～30 分鐘", () => {
    expect(parseSyncBody(body([entry()]), NOW)?.bests).toHaveLength(1);
    // P12 第 1、2 版的前端不帶規則版本（或帶舊的）：整批拒絕
    const { rules: _rules, ...old } = body([entry()]);
    expect(parseSyncBody(old, NOW)).toBeNull();
    expect(parseSyncBody({ ...body([entry()]), rules: 1 }, NOW)).toBeNull();
    expect(parseSyncBody({ ...body([entry()]), rules: 2 }, NOW)).toBeNull();
    for (const bad of [{ mode: "daily" }, { score: 1001 }, { score: 1.5 }, { timeMs: 999 }, { timeMs: 30 * 60_000 + 1 }, { extra: 1 }]) {
      expect(parseSyncBody(body([entry(), { ...entry(), ...bad }]), NOW), JSON.stringify(bad)).toBeNull();
    }
    expect(parseSyncBody(body([entry({ timeMs: 1000 }), entry({ timeMs: 30 * 60_000 })]), NOW)).not.toBeNull();
  });
  it("P5 創下時間比現在晚超過 1 天只略過那一筆", () => {
    expect(parseSyncBody(body([entry(), entry({ mode: "random", achievedAt: NOW + 2 * DAY })]), NOW)?.bests).toEqual([entry()]);
    expect(isAcceptable(entry({ achievedAt: NOW + DAY - 1 }), NOW)).toBe(true);
  });
  it("P4 每種模式取最佳：分數高、同分時間短、再同先創下的；疊到帳號紀錄上", () => {
    const list = [entry({ score: 700 }), entry({ score: 800, timeMs: 45_000 }), entry({ score: 800, timeMs: 40_000, achievedAt: NOW + 5 }), entry({ score: 800, timeMs: 40_000, achievedAt: NOW })];
    expect(dedupeBests(list)).toEqual([entry({ score: 800, timeMs: 40_000, achievedAt: NOW })]);
    expect(overlay({ fixed: { score: 800, timeMs: 42_000 }, random: null }, [entry()])).toEqual({ fixed: { score: 800, timeMs: 40_000 }, random: null });
    expect(overlay({ fixed: { score: 900, timeMs: 99_000 }, random: null }, [entry()]).fixed).toEqual({ score: 900, timeMs: 99_000 });
    expect(parseAccountRecords({ fixed: { score: 1, timeMs: 2 }, random: null })).toEqual({ fixed: { score: 1, timeMs: 2 }, random: null });
    expect(parseAccountRecords({ score: 1 })).toBeNull();
  });
});

describe("P8 待上傳的狀態（冪等的取最佳）", () => {
  it("送達塔頂產生一筆候選；inbox 收進 pending 後刪掉來源", () => {
    const store = memory();
    addToInbox(store, runEntries({ mode: "fixed", score: 800, timeMs: 40_000 }, NOW), "run1");
    addToInbox(store, runEntries({ mode: "fixed", score: 820, timeMs: 50_000 }, NOW + 1), "run2");
    const inbox = readInbox(store);
    expect(inbox.batch).toEqual([{ mode: "fixed", score: 820, timeMs: 50_000, achievedAt: NOW + 1 }]);
    const state = withBests(loadPending(store, () => "guestsync01"), inbox.batch);
    expect(savePending(store, state)).toBe(true);
    removeInbox(store, inbox.keys);
    expect(readInbox(store).keys).toHaveLength(0);
    expect(parsePending(store.getItem("game-station:monk-soup-tower:pending:v3"))?.bests).toHaveLength(1);
    resetPending(store);
  });
  it("送出成功只移除不比送出那筆好的（送出期間新增的更好的留著）", () => {
    const sent = [{ mode: "fixed" as const, score: 800, timeMs: 40_000, achievedAt: NOW }];
    const state = { guestSyncId: "guestsync01", bests: [{ mode: "fixed" as const, score: 800, timeMs: 39_000, achievedAt: NOW + 1 }, { mode: "random" as const, score: 10, timeMs: 9000, achievedAt: NOW }] };
    expect(removeConfirmed(state, sent).bests.map((e) => e.mode)).toEqual(["fixed", "random"]);
    expect(removeConfirmed({ ...state, bests: sent }, sent).bests).toEqual([]);
    expect(prune({ guestSyncId: "guestsync01", bests: [{ ...sent[0]!, achievedAt: NOW + 3 * DAY }] }, NOW).bests).toEqual([]);
    expect(parsePending('{"guestSyncId":"x","bests":[]}')).toBeNull();
  });
});

describe("同步強化（docs/plans/sync-hardening.md）", () => {
  const e = (score: number, mode: "fixed" | "random" = "fixed", timeMs = 40_000) => ({ mode, score, timeMs, achievedAt: NOW });
  it("#1 送給 A、沒確認的那一批：目標換成 B 時不再送；目標還是 A 時照常重送", () => {
    const base = { guestSyncId: "guestsync01", bests: [e(800), e(300, "random")] };
    const sent = markInflight(base, "A", base.bests);
    expect(sent.inflight).toEqual({ owner: "A", bests: base.bests });
    expect(dropForeignInflight(sent, "A")).toBe(sent);
    const toB = dropForeignInflight(sent, "B");
    expect(toB.bests).toEqual([]);
    expect(toB.inflight).toBeNull();
    // 送出期間又玩出更好的成績：那一筆不屬於送給 A 的那一批，照樣送給 B
    const better = withBests(sent, [e(900)]);
    expect(dropForeignInflight(better, "B").bests).toEqual([e(900)]);
    // 存進瀏覽器、讀得回來
    const store = memory();
    savePending(store, sent);
    expect(parsePending(store.getItem("game-station:monk-soup-tower:pending:v3"))?.inflight).toEqual(sent.inflight);
    resetPending(store);
    // 同一個 owner 之前沒確認的一起算
    expect(markInflight(sent, "A", [e(850)]).inflight?.bests).toEqual([e(850), e(300, "random")]);
  });
  it("#7 結算時以磁碟與快取取最佳：另一個分頁剛存的紀錄不會被蓋掉", () => {
    const disk = { ...emptyRecords(), random: { score: 500, timeMs: 1 }, floors: { fixed: null, random: 6 } };
    const cache = { ...emptyRecords(), fixed: { score: 700, timeMs: 2 }, floors: { fixed: 3, random: 2 } };
    expect(mergeLocal(disk, cache)).toEqual({ fixed: { score: 700, timeMs: 2 }, random: { score: 500, timeMs: 1 }, floors: { fixed: 3, random: 6 } });
  });
});

describe("J3 J8 成績代碼", () => {
  it("J3 編碼後解碼：規則版本、模式、塔號、湯量、溫度、時間、得分；得分由湯量與溫度算出", () => {
    const shared = { mode: "random" as const, seed: 4321, soup: 960, temp: 68, timeMs: 40_000, score: scoreOf(960, 68), newRecord: true };
    const code = encodeRun(shared);
    expect(Buffer.from(code.replace(/-/g, "+").replace(/_/g, "/"), "base64")[0]).toBe(3);
    expect(decodeRun(code)).toMatchObject({ ...shared, score: 768, grade: "S", band: "veryWarm", legacy: false });
    const fixed = decodeRun(encodeRun({ mode: "fixed", seed: null, soup: 1000, temp: 59.5, timeMs: 30_000, score: scoreOf(1000, 59.5), newRecord: false }))!;
    expect(fixed).toMatchObject({ seed: null, temp: 59.5, score: 658 });
  });
  it("J3 P5 能上傳、能分享的時間範圍和伺服器一致：1 秒～30 分鐘（超過的照常結算，但不送、不分享）", () => {
    expect([shareable(999), shareable(1000), shareable(30 * 60_000), shareable(30 * 60_000 + 1)]).toEqual([false, true, true, false]);
    const tooLong = { mode: "fixed" as const, seed: null, soup: 500, temp: 60, timeMs: 30 * 60_000 + 1, score: scoreOf(500, 60), newRecord: false };
    expect(decodeRun(encodeRun(tooLong))).toBeNull();
    expect(parseSyncBody({ rules: 3, syncId: "abcdefgh12", playerId: "p", bests: [{ mode: "fixed", score: 250, timeMs: 30 * 60_000 + 1, achievedAt: NOW }] }, NOW)).toBeNull();
  });
  it("J3 分數對不上、被改過、格式不對都回傳 null，不丟錯誤；溫度編碼最多 80℃", () => {
    const run = { mode: "fixed" as const, seed: null, soup: 900, temp: 58.4, timeMs: 50_000, score: scoreOf(900, 58.4), newRecord: false };
    const good = encodeRun(run);
    expect(decodeRun(good)?.score).toBe(576);
    expect(decodeRun(encodeRun({ ...run, score: 999 }))).toBeNull();
    expect(decodeRun(encodeRun({ ...run, temp: 81, score: scoreOf(900, 80) }))?.temp).toBe(80);
    expect(decodeRun(encodeRun({ ...run, mode: "random", seed: 0 }))).toBeNull();
    expect(decodeRun(encodeRun({ ...run, timeMs: 10 }))).toBeNull();
    expect(decodeRun(`${good.slice(0, -2)}AA`)).toBeNull();
    expect(decodeRun("not-a-code")).toBeNull();
    expect(decodeRun("")).toBeNull();
  });
  it("J8 第 1 版的成績代碼照樣解得開，標成舊版（評級用第 1 版的門檻）", () => {
    // 第 1 版：湯 960、40 秒 → 68℃、845 分 S
    const code = encodeLegacyRun({ mode: "random", seed: 4321, soup: 960, timeMs: 40_000, score: 845, newRecord: false });
    expect(decodeRun(code)).toMatchObject({ legacy: true, score: 845, grade: "S", temp: 68, seed: 4321 });
    expect(decodeRun(encodeLegacyRun({ mode: "fixed", seed: null, soup: 960, timeMs: 40_000, score: 846, newRecord: false }))).toBeNull();
  });
  it("J8 第 2 版的成績代碼（dbafd90 的程式實際產出）照樣解得開，分數與評級用第 2 版規則，標成舊版", () => {
    // 湯 800、62℃：第 2 版 656 分 A；第 3 版規則會是 560 分 B
    expect(decodeRun("AgEAABDhAyACbAAAyyACkOU")).toMatchObject({ legacy: true, mode: "random", seed: 4321, soup: 800, temp: 62, timeMs: 52_000, score: 656, grade: "A" });
    expect(scoreOf(800, 62)).toBe(560);
    // 第 2 版代碼改成第 3 版的分數就對不上
    expect(decodeRun(encodeRun({ mode: "random", seed: 4321, soup: 800, temp: 62, timeMs: 52_000, score: 560, newRecord: false }, 2))).toBeNull();
  });
});

describe("J1 P12 第 1、2 版的本機資料", () => {
  it("J1 讀本機紀錄時刪掉第 1、2 版的鍵，新紀錄存在第 3 版的鍵", () => {
    const store = memory();
    for (const key of LEGACY_KEYS) store.setItem(key, JSON.stringify({ fixed: { score: 900, timeMs: 1 }, random: null, floors: { fixed: 6, random: null } }));
    expect(loadRecords(store)).toEqual(emptyRecords());
    for (const key of LEGACY_KEYS) expect(store.getItem(key)).toBeNull();
    expect(RECORDS_KEY).toBe("game-station:monk-soup-tower:v3");
  });
  it("P12 待上傳佇列裡第 1、2 版的紀錄（舊 pending 與舊 inbox）收走時刪掉、不送", () => {
    const store = memory();
    for (const key of LEGACY_PENDING_KEYS) store.setItem(key, JSON.stringify({ guestSyncId: "guestsync01", bests: [{ mode: "fixed", score: 900, timeMs: 40_000, achievedAt: NOW }] }));
    for (const prefix of LEGACY_INBOX_PREFIXES) store.setItem(`${prefix}old1`, JSON.stringify([{ mode: "fixed", score: 950, timeMs: 40_000, achievedAt: NOW }]));
    addToInbox(store, runEntries({ mode: "fixed", score: 700, timeMs: 40_000 }, NOW), "new1");
    const inbox = readInbox(store);
    expect(inbox.batch).toEqual([{ mode: "fixed", score: 700, timeMs: 40_000, achievedAt: NOW }]);
    removeInbox(store, inbox.keys);
    for (const key of LEGACY_PENDING_KEYS) expect(store.getItem(key)).toBeNull();
    for (const prefix of LEGACY_INBOX_PREFIXES) expect(store.getItem(`${prefix}old1`)).toBeNull();
    resetPending(store);
  });
});

describe("M 音效混音", () => {
  it("M2 事件對應音效；湯晃聲隨 |θ| 變大；跑分音 1.2 秒內播完", () => {
    expect(new Set(SOUND_FILES).size).toBe(SOUND_FILES.length);
    expect(SOUND_FILES).toHaveLength(16);
    for (const gone of ["bell-swing.mp3", "bell-hit.mp3", "eave-spray.mp3"]) expect(SOUND_FILES as readonly string[]).not.toContain(gone);
    expect(soundFor({ type: "near", x: 0, z: 0, why: "edge" })).toBe("heartbeat.mp3");
    expect(soundFor({ type: "relief" })).toBe("relief.mp3");
    expect(soundFor({ type: "collapse", rot: 0 })).toBe("fall.mp3");
    expect(soundFor({ type: "gust", on: true })).toBe("wind-gust.mp3");
    expect(soundFor({ type: "gust", on: false })).toBeNull();
    expect(soundFor({ type: "step", slip: false, x: 0, z: 0 })).toBe("step-wood.mp3");
    expect(soundFor({ type: "step", slip: true, x: 0, z: 0 })).toBe("step-slip.mp3");
    expect(soundFor({ type: "spill", x: 0, z: 0, dx: 1, dz: 0, lost: 60 })).toBe("spill.mp3");
    expect(soundFor({ type: "fall", kind: "edge", x: 0, z: 0, tx: 0, tz: 1, v: 1, y: 0, rail: null, rot: null })).toBe("fall.mp3");
    // 摔下去：墜落聲＋心跳；腐板塌掉時 collapse 已播墜落聲，fall 只補心跳
    expect(soundsFor({ type: "fall", kind: "edge", x: 0, z: 0, tx: 0, tz: 1, v: 1, y: 0, rail: null, rot: null })).toEqual(["fall.mp3", "heartbeat.mp3"]);
    expect(soundsFor({ type: "fall", kind: "rot", x: 0, z: 0, tx: 0, tz: 1, v: 1, y: 0, rail: null, rot: null })).toEqual(["heartbeat.mp3"]);
    expect(soundsFor({ type: "collapse", rot: 0 })).toEqual(["fall.mp3"]);
    expect(soundsFor({ type: "gust", on: false })).toEqual([]);
    expect(soundFor({ type: "cold" })).toBe("soup-cold.mp3");
    expect(soundFor({ type: "summit" })).toBe("summit-bell.mp3");
    expect(soundFor({ type: "floor", floor: 2 })).toBe("floor-clear.mp3");
    expect(soundFor({ type: "floor", floor: 1 })).toBeNull();
    expect(sloshGain(0)).toBe(0);
    expect(sloshGain(0.4)).toBe(1);
    expect(sloshGain(0.2)).toBeGreaterThan(sloshGain(0.1));
    expect(Math.max(...tickTimes())).toBeLessThan(1.2);
    // 還沒交檔：不送請求
    expect(typeof AUDIO_READY).toBe("boolean");
  });
});

describe("T14 套用 0010 清空第 2 版紀錄；排行榜快取帶規則版本", () => {
  it("T14 快取路徑帶 v3：清空第 2 版紀錄後不會讀到舊的快取", () => {
    expect(topCachePath("fixed", "")).toBe("/__edge-cache/monk-soup-tower/leaderboard/v3/fixed/all");
  });
  it("T14 套到 0009 時放進第 2 版的成績，套用 0010 後公開榜是空的；之後第 3 版的成績照常出現在公開榜", async () => {
    const { d1, raw, migrateRest } = sqliteD1({ before: "0010" });
    addPlayer(raw, "old", "google");
    addPlayer(raw, "new", "google");
    const insert = (id: string, score: number) =>
      raw.prepare("INSERT INTO monk_soup_tower_bests (player_id, mode, score, time_ms, achieved_at) VALUES (?, 'fixed', ?, 50000, ?)").run(id, score, iso(NOW - 1000));
    insert("old", 900);
    expect((await readMonkTop(d1, "fixed", NOW)).rows.map((row) => row.score)).toEqual([900]);
    migrateRest();
    expect((await readMonkTop(d1, "fixed", NOW)).total).toBe(0);
    insert("new", 610);
    const top = await readMonkTop(d1, "fixed", NOW);
    expect(top.rows.map((row) => row.score)).toEqual([610]);
    expect(top.total).toBe(1);
  });
});

describe("T 排行榜（SQL）", () => {
  let d1: D1Database;
  let raw: ReturnType<typeof sqliteD1>["raw"];
  const best = (id: string, mode: "fixed" | "random", score: number, timeMs: number, at: number) =>
    raw.prepare("INSERT INTO monk_soup_tower_bests (player_id, mode, score, time_ms, achieved_at) VALUES (?, ?, ?, ?, ?)").run(id, mode, score, timeMs, iso(at));
  beforeEach(() => {
    ({ d1, raw } = sqliteD1());
    for (const id of ["a", "b", "c", "d", "g"]) addPlayer(raw, id, id === "g" ? "guest" : "google");
  });

  it("T1 T2 一張固定關卡榜：分數高的在前、同分時間短的在前、再同先創下的在前；隨機模式不上榜；不帶玩家 ID", async () => {
    best("a", "fixed", 800, 50_000, NOW);
    best("b", "fixed", 800, 45_000, NOW);
    best("c", "fixed", 800, 45_000, NOW - 1000);
    best("d", "fixed", 900, 90_000, NOW);
    best("g", "fixed", 100, 10_000, NOW);
    best("a", "random", 999, 10_000, NOW);
    const top = await readMonkTop(d1, "fixed", NOW);
    expect(top.rows.map((r) => [r.rank, r.score, r.timeMs])).toEqual([
      [1, 900, 90_000],
      [2, 800, 45_000],
      [3, 800, 45_000],
      [4, 800, 50_000],
      [5, 100, 10_000],
    ]);
    expect(top.rows[4]!.guest).toBe(true);
    expect(top.total).toBe(5);
    expect(JSON.stringify(top)).not.toMatch(/"a"|player/);
    expect(parseTop(top)?.rows).toHaveLength(5);
    expect(SCOPES).toEqual(["fixed"]);
    expect(isScope("random")).toBe(false);
    expect(periodOf("fixed", NOW)).toBe("");
  });

  it("T5 自己的名次：前 100 名內、同分比時間；沒有成績時是 null", async () => {
    best("a", "fixed", 800, 50_000, NOW);
    best("b", "fixed", 800, 40_000, NOW);
    expect(await readMonkMine(d1, "fixed", "a", NOW)).toEqual({ rank: 2, score: 800, timeMs: 50_000, total: 2, toTop100: null });
    expect(await readMonkMine(d1, "fixed", "c", NOW)).toEqual({ rank: null, score: null, timeMs: null, total: 2, toTop100: null });
    expect(parseMine(await readMonkMine(d1, "fixed", "a", NOW))).toBeTruthy();
    expect(localBest({ ...emptyRecords(), fixed: { score: 7, timeMs: 9000 } }, "fixed")).toEqual({ score: 7, timeMs: 9000 });
  });

  it("T5 100 名外：再 N 分進前 100 名", async () => {
    for (let i = 0; i < 101; i++) {
      addPlayer(raw, `p${i}`, "google");
      best(`p${i}`, "fixed", 500 + i, 60_000, NOW);
    }
    best("a", "fixed", 400, 60_000, NOW);
    const mine = await readMonkMine(d1, "fixed", "a", NOW);
    expect(mine.rank).toBe(102);
    // 第 100 名是 501 分：要比它多 1 分
    expect(mine.toTop100).toBe(501 - 400 + 1);
  });

  it("P7 訪客併進帳號：各取最佳（同分比時間、再同先創下的）、同一個 batch，訪客刪掉", async () => {
    best("a", "fixed", 800, 50_000, NOW);
    best("g", "fixed", 800, 45_000, NOW + 5);
    best("a", "random", 600, 30_000, NOW);
    best("g", "random", 500, 1000, NOW);
    await mergeGuest(d1, "g", "a");
    const rows = raw.prepare("SELECT mode, score, time_ms, achieved_at FROM monk_soup_tower_bests WHERE player_id = 'a' ORDER BY mode").all();
    expect(rows).toEqual([
      { mode: "fixed", score: 800, time_ms: 45_000, achieved_at: iso(NOW + 5) },
      { mode: "random", score: 600, time_ms: 30_000, achieved_at: iso(NOW) },
    ]);
    expect(raw.prepare("SELECT COUNT(*) AS n FROM players WHERE id = 'g'").get()).toEqual({ n: 0 });
    expect(raw.prepare("SELECT COUNT(*) AS n FROM monk_soup_tower_bests WHERE player_id = 'g'").get()).toEqual({ n: 0 });
    const source = readFileSync(join(process.cwd(), "lib/account/guest-merge.ts"), "utf8");
    expect(source).toMatch(/d1\.batch\(\[[\s\S]*monk_soup_tower_bests[\s\S]*DELETE FROM players/);
  });

  it("P10 刪除玩家時最佳紀錄一起刪（ON DELETE CASCADE）", () => {
    best("a", "fixed", 1, 9000, NOW);
    raw.prepare("DELETE FROM players WHERE id = 'a'").run();
    expect(raw.prepare("SELECT COUNT(*) AS n FROM monk_soup_tower_bests").get()).toEqual({ n: 0 });
  });

  it("L3 migration 0008 只建一張表：欄位、主鍵、索引、外鍵 ON DELETE CASCADE", () => {
    const sql = readFileSync(join(process.cwd(), "migrations/0008_add_monk_soup_tower_bests.sql"), "utf8");
    expect(sql.match(/CREATE TABLE/g)).toHaveLength(1);
    expect(sql).not.toMatch(/ALTER|DROP/);
    const columns = (raw.prepare("PRAGMA table_info(monk_soup_tower_bests)").all() as { name: string }[]).map((c) => c.name);
    expect(columns).toEqual(["player_id", "mode", "score", "time_ms", "achieved_at"]);
    expect(sql).toContain('PRIMARY KEY ("player_id", "mode")');
    expect(sql).toContain('ON DELETE CASCADE');
    expect(sql).toContain('("mode", "score" DESC, "time_ms")');
  });
  it("L4 migration 0009 只清空 monk_soup_tower_bests 的資料，不改表結構、不動其他表", () => {
    const sql = readFileSync(join(process.cwd(), "migrations/0009_clear_monk_soup_tower_bests.sql"), "utf8");
    const statements = sql
      .split("\n")
      .filter((line) => !line.trim().startsWith("--") && line.trim() !== "")
      .join("\n")
      .trim();
    expect(statements).toBe('DELETE FROM "monk_soup_tower_bests";');
    // 套用全部 migration 之後表還在、欄位不變
    const columns = (raw.prepare("PRAGMA table_info(monk_soup_tower_bests)").all() as { name: string }[]).map((c) => c.name);
    expect(columns).toEqual(["player_id", "mode", "score", "time_ms", "achieved_at"]);
  });
  it("L5 migration 0010（第 3 版）只清空 monk_soup_tower_bests 的資料，不改表結構、不動其他表", () => {
    const sql = readFileSync(join(process.cwd(), "migrations/0010_clear_monk_soup_tower_bests_v3.sql"), "utf8");
    const statements = sql
      .split("\n")
      .filter((line) => !line.trim().startsWith("--") && line.trim() !== "")
      .join("\n")
      .trim();
    expect(statements).toBe('DELETE FROM "monk_soup_tower_bests";');
  });
});

describe("K SEO 與文字", () => {
  it("K3 每種語言的頁面標題、描述、canonical；成績連結 noindex、預覽圖是成績圖", () => {
    for (const locale of LOCALES) {
      const meta = gameMetadata(locale, "monk-soup-tower");
      expect(meta.title).toBe(dictionaries[locale].monkSoupTower.title);
      expect(meta.description).toBe(dictionaries[locale].monkSoupTower.metaDescription);
      expect(meta.canonical).toContain("/games/monk-soup-tower");
    }
    const code = encodeRun({ mode: "fixed", seed: null, soup: 960, temp: 68, timeMs: 40_000, score: 768, newRecord: false });
    const shared = sharedMetadata("en", "monk-soup-tower", code);
    expect(shared.noindex).toBe(true);
    expect(JSON.stringify(shared.openGraph)).toContain(`/en/games/monk-soup-tower/r/${code}/card`);
    expect(sharedBanner("en", code)).toContain("768");
    expect(sharedBanner("en", "bad")).toBeNull();
  });
  it("K4 遊戲名七種語言用設計稿第 11 節的版本", () => {
    expect(LOCALES.map((locale) => dictionaries[locale].monkSoupTower.title)).toEqual([
      "和尚端湯上塔",
      "和尚端汤上塔",
      "Monk, Soup, Pagoda",
      "お坊さんのスープ塔のぼり",
      "스님의 국 배달 탑 오르기",
      "Sư Bưng Canh Lên Tháp",
      "Monge, Sopa e Pagode",
    ]);
  });
  it("K7 層數牌：中文用國字，其他語言用阿拉伯數字", () => {
    expect(dictionaries["zh-TW"].monkSoupTower.floorNames[2]).toBe("第三層");
    expect(dictionaries["zh-CN"].monkSoupTower.floorNames[2]).toBe("第三层");
    for (const locale of ["en", "ja", "ko", "vi", "pt"] as const) {
      const names = dictionaries[locale].monkSoupTower.floorNames;
      expect(names, locale).toHaveLength(5);
      names.forEach((name, i) => expect(name, locale).toContain(String(i + 1)));
    }
  });
});
