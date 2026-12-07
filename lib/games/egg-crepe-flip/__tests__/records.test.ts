import { statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { addPlayer, iso, sqliteD1 } from "@/lib/__tests__/d1-sqlite";
import { mergeGuest } from "@/lib/account/guest-merge";
import { dictionaries } from "@/lib/i18n/dictionaries";
import { LOCALES } from "@/lib/i18n/locales";
import { readCrepeMine, readCrepeTop } from "@/server/utils/leaderboard";
import { dedupeBests, MAX_SYNC_BESTS, overlay, parseAccountRecords, parseSyncBody, weekOf, type BestEntry } from "../account-records";
import { ALL_PERIOD, SCOPES, isScope, parseMine, parseTop, periodOf, topCachePath } from "../leaderboard";
import { localBest } from "../leaderboard-client";
import { gameMetadata, sharedBanner, sharedMetadata } from "../meta";
import { applyRun, emptyRecords, loadRecords, mergeLocal, mergeRecords, parseRecords, RECORDS_KEY, saveRun, type RunRecord, type Store } from "../records";
import { decodeRun, encodeRun, validRun, type SharedRun } from "../share-code";
import { cardTree } from "../share/card";
import { AUDIO_READY, SOUND_FILES, sizzleMix, soundsFor } from "../sound-mix";
import { PENDING_KEY, addToInbox, loadPending, parsePending, readInbox, removeConfirmed, removeInbox, savePending, withBests } from "../sync-state";

const DAY = 86_400_000;
/** 2026-12-09（週三）台灣時間中午 */
const NOW = Date.UTC(2026, 11, 9, 4);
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
const run = (score: number, dishes: number, longestStreak = 3, achievedAt = NOW): RunRecord => ({ score, dishes, input: "hold", achievedAt, longestStreak });
const entry = (score: number, dishes: number, achievedAt = NOW): BestEntry => ({ score, dishes, input: "motion", achievedAt });

describe("J1 J2 本機紀錄", () => {
  it("J1 總分高的較好、同分份數少的較好；完全平手不算新紀錄；最多份數、最長連續各自取最大", () => {
    const first = applyRun(emptyRecords(), run(800, 10, 4));
    expect(first.newBest).toBe(true);
    expect(first.records).toMatchObject({ best: { score: 800, dishes: 10 }, mostDishes: 10, longestStreak: 4 });
    expect(applyRun(first.records, run(800, 10)).newBest).toBe(false);
    expect(applyRun(first.records, run(800, 9)).newBest).toBe(true);
    expect(applyRun(first.records, run(799, 3)).newBest).toBe(false);
    const more = applyRun(first.records, run(500, 14, 9));
    expect(more.newBest).toBe(false);
    expect(more.records).toMatchObject({ best: { score: 800 }, mostDishes: 14, longestStreak: 9 });
  });
  it("J1 總分 0 的局不算最佳", () => {
    expect(applyRun(emptyRecords(), run(0, 5, 0)).records.best).toBeNull();
  });
  it("存進 localStorage、讀得回來；壞資料當作空的；和帳號紀錄合併取最佳", () => {
    const store = memory();
    saveRun(run(600, 8), store);
    expect(loadRecords(store).best?.score).toBe(600);
    expect(store.data.has(RECORDS_KEY)).toBe(true);
    expect(parseRecords("{bad")).toEqual(emptyRecords());
    expect(parseRecords(JSON.stringify({ best: { score: -1, dishes: 0, input: "x", achievedAt: 1 } })).best).toBeNull();
    const local = loadRecords(store);
    expect(mergeRecords({ best: entry(900, 9) }, local).best?.score).toBe(900);
    expect(mergeRecords({ best: entry(100, 9) }, local).best?.score).toBe(600);
    expect(mergeLocal(local, { ...emptyRecords(), mostDishes: 20 }).mostDishes).toBe(20);
  });
  it("J2 不能儲存時照常結算，saved 是 false", () => {
    const broken: Store = {
      getItem: () => null,
      setItem: () => {
        throw new Error("quota");
      },
    };
    expect(saveRun(run(300, 4), broken)).toMatchObject({ saved: false, newBest: true });
    expect(saveRun(run(300, 4), null).saved).toBe(false);
  });
});

describe("J3 成績代碼", () => {
  const sample: SharedRun = { score: 1234, dishes: 14, perfects: 5, longestStreak: 7, input: "motion", newRecord: true, weekRank: 12 };
  it("編碼解碼還原；沒有本週名次時是 null", () => {
    expect(decodeRun(encodeRun(sample))).toEqual(sample);
    const none = { ...sample, weekRank: null, input: "desktop" as const, newRecord: false };
    expect(decodeRun(encodeRun(none))).toEqual(none);
  });
  it("範圍不合理或格式不對回傳 null", () => {
    expect(validRun({ ...sample, score: 14 * 150 + 1 })).toBe(false);
    expect(validRun({ ...sample, perfects: 15 })).toBe(false);
    expect(validRun({ ...sample, longestStreak: 15 })).toBe(false);
    expect(validRun({ ...sample, dishes: 0 })).toBe(false);
    expect(decodeRun("abc")).toBeNull();
    expect(decodeRun("")).toBeNull();
    const code = encodeRun(sample);
    const flipped = code.slice(0, 3) + (code[3] === "A" ? "B" : "A") + code.slice(4);
    expect(decodeRun(flipped)).toBeNull();
  });
  it("J5 成績連結的社群預覽：noindex、成績圖 1200×630；無效代碼退回一般頁", () => {
    const code = encodeRun(sample);
    const meta = sharedMetadata("zh-TW", "egg-crepe-flip", code);
    expect(meta.noindex).toBe(true);
    expect(meta.openGraph?.images?.[0]).toMatchObject({ width: 1200, height: 630 });
    expect(sharedBanner("en", code)).toContain("1,234");
    expect(sharedBanner("en", "bad")).toBeNull();
    expect(sharedMetadata("zh-TW", "egg-crepe-flip", "bad").noindex).toBe(true);
    expect(gameMetadata("ja", "egg-crepe-flip").title).toBe(dictionaries.ja.eggCrepeFlip.title);
  });
  it("J4 J8 成績圖文字七種語言都有：遊戲名、總分、份數與完美、最長連續、本週名次", () => {
    for (const locale of LOCALES) {
      const tree = JSON.stringify(cardTree(sample, locale, "hero.jpg"));
      expect(tree, locale).toContain(dictionaries[locale].eggCrepeFlip.title);
      expect(tree, locale).toMatch(/1[,.\s\u202f]?234/);
      expect(tree, locale).toContain("14");
      expect(tree, locale).toContain("12");
    }
  });
});

describe("P 帳號同步", () => {
  it("P5 同步請求的範圍：份數 1～60、總分 ≤ 份數 × 150 且 ≤ 9000、操作方式三種；未來超過 1 天的那一筆略過", () => {
    const body = (bests: unknown[]) => ({ rules: 1, syncId: "abcdefgh12", playerId: null, bests });
    expect(parseSyncBody(body([entry(900, 6)]), NOW)?.bests).toHaveLength(1);
    expect(parseSyncBody(body([entry(901, 6)]), NOW)).toBeNull();
    expect(parseSyncBody(body([entry(100, 0)]), NOW)).toBeNull();
    expect(parseSyncBody(body([entry(100, 61)]), NOW)).toBeNull();
    expect(parseSyncBody(body([{ ...entry(100, 3), input: "keyboard" }]), NOW)).toBeNull();
    expect(parseSyncBody(body([entry(9001, 60)]), NOW)).toBeNull();
    expect(parseSyncBody(body([{ ...entry(100, 3), extra: 1 }]), NOW)).toBeNull();
    expect(parseSyncBody(body(Array.from({ length: MAX_SYNC_BESTS + 1 }, () => entry(1, 1))), NOW)).toBeNull();
    expect(parseSyncBody({ ...body([]), rules: 2 }, NOW)).toBeNull();
    expect(parseSyncBody(body([entry(100, 3, NOW + 2 * DAY), entry(200, 3)]), NOW)?.bests.map((e) => e.score)).toEqual([200]);
  });
  it("P12 週用達成時間換台灣時間的週一：週日 23:59 算上週、週一 00:01 算本週", () => {
    expect(weekOf(NOW)).toBe("2026-12-07");
    expect(weekOf(Date.UTC(2026, 11, 6, 15, 59))).toBe("2026-11-30");
    expect(weekOf(Date.UTC(2026, 11, 6, 16, 1))).toBe("2026-12-07");
    expect(periodOf("week", NOW)).toBe("2026-12-07");
    expect(periodOf("all", NOW)).toBe(ALL_PERIOD);
  });
  it("P4 待上傳去重：同一週只留最好的（總分高、同分份數少、再同先達成），不同週都留", () => {
    const lastWeek = NOW - 7 * DAY;
    const out = dedupeBests([entry(500, 8), entry(500, 6), entry(300, 2), entry(900, 9, lastWeek), entry(500, 6, NOW - 1000)]);
    expect(out).toHaveLength(2);
    expect(out.find((e) => weekOf(e.achievedAt) === "2026-12-07")).toMatchObject({ score: 500, dishes: 6, achievedAt: NOW - 1000 });
    expect(out.find((e) => weekOf(e.achievedAt) === "2026-11-30")?.score).toBe(900);
  });
  it("P4 晚到的回應：帳號、pending 取最佳，不蓋掉新的", () => {
    expect(overlay({ best: entry(300, 3) }, [entry(500, 5)]).best?.score).toBe(500);
    expect(overlay({ best: entry(800, 3) }, [entry(500, 5)]).best?.score).toBe(800);
    expect(parseAccountRecords({ best: null })).toEqual({ best: null });
    expect(parseAccountRecords({ best: { score: 1 } })).toBeNull();
  });
  it("P4 送出成功只移除同一週、不比送出那筆好的；期間新增更好的留著", () => {
    const state = withBests({ guestSyncId: "g", bests: [] }, [entry(400, 4), entry(700, 7, NOW - 7 * DAY)]);
    const after = removeConfirmed(withBests(state, [entry(600, 6, NOW - 10)]), [entry(400, 4)]);
    expect(after.bests.map((e) => e.score).sort()).toEqual([600, 700]);
  });
  it("P8 pending 與 inbox 存在 localStorage，新頁面讀得回來；壞資料當作沒有", () => {
    const store = memory();
    const pending = loadPending(store, () => "sync-id-123");
    savePending(store, withBests(pending, [entry(300, 3)]));
    expect(loadPending(store, () => "other").bests).toHaveLength(1);
    expect(parsePending("{bad")).toBeNull();
    addToInbox(store, [entry(500, 5)], "a1");
    addToInbox(store, [entry(200, 2)], "a2");
    const inbox = readInbox(store);
    expect(inbox.batch.map((e) => e.score)).toEqual([500]);
    removeInbox(store, inbox.keys);
    expect(readInbox(store).keys).toHaveLength(0);
  });
  it("超出範圍的高分（6 份 901 分）讀取時就濾掉，不會擠掉同一週有效的 500 分（Codex 審查第 3 輪）", () => {
    const store = memory();
    const bad = entry(901, 6);
    store.setItem(PENDING_KEY, JSON.stringify({ guestSyncId: "sync-id-123", bests: [bad] }));
    expect(loadPending(store, () => "x").bests).toHaveLength(0);
    addToInbox(store, [bad], "b1");
    addToInbox(store, [entry(500, 6)], "b2");
    expect(readInbox(store).batch.map((e) => e.score)).toEqual([500]);
  });
});

describe("P7 P10 T 伺服器資料表與排行", () => {
  const insert = (raw: ReturnType<typeof sqliteD1>["raw"], player: string, period: string, score: number, dishes: number, at: number, input = "hold") =>
    raw.prepare("INSERT INTO egg_crepe_flip_bests (player_id, period, score, dishes, input, achieved_at) VALUES (?, ?, ?, ?, ?, ?)").run(player, period, score, dishes, input, iso(at));

  it("T1 T2 T4 兩張榜各自排序：總分高、同分份數少、再同先達成；回應不帶玩家 ID", async () => {
    const { d1, raw } = sqliteD1();
    for (const id of ["a", "b", "c", "d"]) addPlayer(raw, id, id === "d" ? "guest" : "google");
    insert(raw, "a", "all", 900, 10, NOW - 3000);
    insert(raw, "b", "all", 900, 9, NOW - 2000);
    insert(raw, "c", "all", 900, 9, NOW - 1000, "motion");
    insert(raw, "d", "all", 1200, 12, NOW - 9 * DAY);
    insert(raw, "a", "2026-12-07", 500, 5, NOW - 3000);
    insert(raw, "c", "2026-12-07", 900, 9, NOW - 1000, "motion");
    insert(raw, "d", "2026-11-30", 1200, 12, NOW - 9 * DAY);
    const all = await readCrepeTop(d1, "all", NOW);
    expect(all.rows.map((r) => [r.score, r.dishes])).toEqual([
      [1200, 12],
      [900, 9],
      [900, 9],
      [900, 10],
    ]);
    expect(all.rows[0]).toMatchObject({ guest: true, rank: 1 });
    expect(all.rows[2]).toMatchObject({ input: "motion" });
    expect(JSON.stringify(all)).not.toMatch(/"(a|b|c|d)"|player/);
    expect(parseTop(all)).not.toBeNull();
    const week = await readCrepeTop(d1, "week", NOW);
    expect(week).toMatchObject({ period: "2026-12-07", total: 2 });
    expect(week.rows.map((r) => r.score)).toEqual([900, 500]);
    const mine = await readCrepeMine(d1, "all", "a", NOW);
    expect(mine).toMatchObject({ period: "all", rank: 4, score: 900, dishes: 10, total: 4 });
    expect(parseMine(mine)).not.toBeNull();
    expect(await readCrepeMine(d1, "week", "b", NOW)).toMatchObject({ period: "2026-12-07", rank: null, score: null, total: 2 });
  });
  it("T5 快取路徑帶規則版本與期間；範圍只有 week、all", () => {
    expect(SCOPES).toEqual(["week", "all"]);
    expect(isScope("day")).toBe(false);
    expect(topCachePath("week", "2026-12-07")).toContain("/v1/week/2026-12-07");
  });
  it("T7 讀不到名次時顯示自己的最佳", () => {
    expect(localBest({ ...emptyRecords(), best: entry(400, 4) })?.score).toBe(400);
  });
  it("P7 訪客登入時併進帳號（各期間取最佳），訪客刪除", async () => {
    const { d1, raw } = sqliteD1();
    addPlayer(raw, "acc", "google");
    addPlayer(raw, "g", "guest");
    insert(raw, "acc", "all", 800, 8, NOW - 5000);
    insert(raw, "g", "all", 900, 9, NOW - 4000);
    insert(raw, "acc", "2026-12-07", 700, 7, NOW - 3000);
    insert(raw, "g", "2026-12-07", 600, 6, NOW - 2000);
    insert(raw, "g", "2026-11-30", 300, 3, NOW - 8 * DAY);
    await mergeGuest(d1, "g", "acc");
    const rows = raw.prepare("SELECT period, score FROM egg_crepe_flip_bests WHERE player_id = 'acc' ORDER BY period").all() as { period: string; score: number }[];
    expect(rows).toEqual([
      { period: "2026-11-30", score: 300 },
      { period: "2026-12-07", score: 700 },
      { period: "all", score: 900 },
    ]);
    expect(raw.prepare("SELECT COUNT(*) AS n FROM egg_crepe_flip_bests WHERE player_id = 'g'").get()).toEqual({ n: 0 });
    expect(raw.prepare("SELECT COUNT(*) AS n FROM players WHERE id = 'g'").get()).toEqual({ n: 0 });
  });
  it("P10 刪除玩家時最佳紀錄一起刪", () => {
    const { raw } = sqliteD1();
    addPlayer(raw, "x", "google");
    insert(raw, "x", "all", 100, 1, NOW);
    raw.prepare("DELETE FROM players WHERE id = 'x'").run();
    expect(raw.prepare("SELECT COUNT(*) AS n FROM egg_crepe_flip_bests").get()).toEqual({ n: 0 });
  });
});

describe("M 聲音對應", () => {
  it("M2 事件對應到音檔；滋滋聲熟度越高越大、越脆", () => {
    expect(soundsFor({ type: "flip", throw: { k: 1, rotation: 180, height: 1.7, offset: 0, airTime: 0.9 } })).toEqual(["toss.mp3"]);
    const land = (verdict: "perfect" | "out" | "burnt", multiplier = 1) => soundsFor({ type: "land", landing: { verdict, base: 96, points: 96, streak: 3, multiplier, offset: 0, rotation: 180 } });
    expect(land("out")).toEqual(["drop.mp3"]);
    expect(land("burnt")).toEqual(["burn.mp3"]);
    expect(land("perfect")).toEqual(["land.mp3"]);
    expect(land("perfect", 1.2)).toEqual(["land.mp3", "combo.mp3"]);
    expect(soundsFor({ type: "countdown", second: 3 })).toEqual(["countdown.mp3"]);
    expect(sizzleMix(null).gain).toBe(0);
    expect(sizzleMix(1.2).gain).toBeGreaterThan(sizzleMix(0.2).gain);
    expect(sizzleMix(1.2).rate).toBeGreaterThan(sizzleMix(0.2).rate);
    expect(SOUND_FILES).toContain("sizzle-loop.wav");
  });
  it("M6 H9 選定的音檔已匯出：每個檔都在；音效合計 ≤ 700 KB、背景音樂 ≤ 750 KB", () => {
    expect(AUDIO_READY).toBe(true);
    const dir = join(process.cwd(), "public/games/egg-crepe-flip/0.1.0");
    const sfx = SOUND_FILES.map((name) => statSync(join(dir, "sfx", name)).size);
    expect(sfx.reduce((a, b) => a + b, 0)).toBeLessThanOrEqual(700 * 1024);
    expect(statSync(join(dir, "music/bgm.mp3")).size).toBeLessThanOrEqual(750 * 1024);
  });
});

describe("K 多語系", () => {
  it("K4 K7 口味、評語、五種失敗、催單四句、開局提醒七種語言都有；內用與第 N 份的寫法", () => {
    for (const locale of LOCALES) {
      const t = dictionaries[locale].eggCrepeFlip;
      expect(Object.keys(t.flavors), locale).toHaveLength(6);
      expect(Object.keys(t.verdicts), locale).toHaveLength(8);
      expect(t.nags, locale).toHaveLength(4);
      expect(t.calibrate.title.length, locale).toBeGreaterThan(0);
      expect(t.hud.ticket, locale).toContain("{no}");
      expect(t.hud.dish, locale).toContain("{count}");
    }
  });
  it("K5 簡體中文沒有殘留繁體字；非漢字語言沒有殘留中文", () => {
    const flat = (value: unknown): string => (typeof value === "string" ? value : Array.isArray(value) ? value.map(flat).join(" ") : value && typeof value === "object" ? Object.values(value).map(flat).join(" ") : "");
    expect(flat(dictionaries["zh-CN"].eggCrepeFlip)).not.toMatch(/[餅蔥鍋單熱轉麵點時間這們個鬆記錄]/);
    for (const locale of ["en", "vi", "pt"] as const) expect(flat(dictionaries[locale].eggCrepeFlip), locale).not.toMatch(/[一-鿿]/);
    expect(flat(dictionaries.ko.eggCrepeFlip)).not.toMatch(/[一-鿿]/);
  });
});
