import { describe, expect, it } from "vitest";
import { DONENESS, FLAVORS, ORDERS, POWER, ROUND, STEP } from "../config";
import { nagFor, nextOrder, STREAM, stream } from "../orders";
import { angleScore, dishPoints, donenessScore, flipScore, isFail, judge, landingScore, multiplierFor, throwOf, verdictOf, zeroDoneVerdict, type Throw } from "../physics";
import { EggCrepeSession, type SessionEvent } from "../session";

/** 物理、計分、點單、一局流程（B、C、D 組與 G12）。都是純邏輯 */
const mid = 0.5; // rand = 0.5 → 落點隨機 0
const ms = (seconds: number) => seconds * 1000;
/** 推進 seconds 秒，回傳期間的事件 */
function advance(session: EggCrepeSession, seconds: number): SessionEvent[] {
  const out: SessionEvent[] = [];
  let left = seconds;
  while (left > 1e-9) {
    const step = Math.min(0.1, left);
    out.push(...session.update(ms(step)));
    left -= step;
  }
  return out;
}
/** 等到熟度到 d（還在等熟） */
function cookTo(session: EggCrepeSession, d: number) {
  let guard = 0;
  while (session.snapshot().doneness < d && guard++ < 10_000) session.update(ms(STEP));
}

describe("B 翻面物理", () => {
  it("B1 按住蓄力每秒 +1.1、上限 1.5", () => {
    const s = new EggCrepeSession("hold", 7);
    s.press();
    advance(s, 0.5);
    expect(s.snapshot().charge).toBeCloseTo(0.55, 1);
    advance(s, 2);
    expect(s.snapshot().charge).toBe(POWER.max);
  });
  it("B2 B3 B4 B6 k = p ÷ 重量；轉角 180k²、飛高 1.7k、空中 0.55 + 0.35k 秒", () => {
    const t = throwOf(1.1, 1.1, mid);
    expect(t.k).toBeCloseTo(1);
    expect(t.rotation).toBeCloseTo(180);
    expect(t.height).toBeCloseTo(1.7);
    expect(t.airTime).toBeCloseTo(0.9);
    const heavy = throwOf(1.2, 1, mid);
    expect(heavy.rotation).toBeCloseTo(180 * 1.44);
    expect(heavy.height).toBeCloseTo(1.7 * 1.2);
    expect(heavy.airTime).toBeCloseTo(0.55 + 0.35 * 1.2);
    // 力道超過上限照 1.5 算
    expect(throwOf(3, 1, mid).k).toBeCloseTo(1.5);
  });
  it("B5 落點偏移：k ≤ 1 係數 1.1、k > 1 係數 2.2，另加 ±0.07", () => {
    expect(throwOf(0.8, 1, mid).offset).toBeCloseTo(-0.22);
    expect(throwOf(1.2, 1, mid).offset).toBeCloseTo(0.44);
    expect(throwOf(1, 1, 0).offset).toBeCloseTo(-0.07);
    expect(throwOf(1, 1, 1).offset).toBeCloseTo(0.07);
  });
  it("B5 同種子同輸入結果相同", () => {
    const play = () => {
      const s = new EggCrepeSession("hold", 1234);
      cookTo(s, 0.95);
      s.flip(1.05);
      advance(s, 2);
      return s.snapshot().landing;
    };
    expect(play()).toEqual(play());
  });
  it("B7 飛出鍋外：k ≥ 1.44 一定飛出、k ≤ 1.36 一定不飛出；太輕不會飛出", () => {
    const outAt = (k: number, rand: number) => judge(throwOf(k, 1, rand), 1).verdict === "out";
    for (const rand of [0, 0.5, 1]) {
      expect(outAt(1.44, rand), `1.44 ${rand}`).toBe(true);
      expect(outAt(1.36, rand), `1.36 ${rand}`).toBe(false);
    }
    // 太輕：轉角不夠，一律是折到
    for (let k = 0; k < 0.82; k += 0.05) expect(judge(throwOf(k, 1, 0), 1).verdict).toBe("fold");
  });
  it("B8 B9 B10 折到 < 120°、轉過頭 > 240°；剛好 120°、240°、|偏移| 0.88 不算失敗", () => {
    const at = (rotation: number, offset = 0): Throw => ({ k: 1, rotation, height: 1, offset, airTime: 1 });
    expect(judge(at(119.9), 1).verdict).toBe("fold");
    expect(judge(at(120), 1).verdict).not.toBe("fold");
    expect(judge(at(240.1), 1).verdict).toBe("over");
    expect(judge(at(240), 1).verdict).not.toBe("over");
    expect(judge(at(180, 0.88), 1).verdict).not.toBe("out");
    expect(judge(at(180, -0.881), 1).verdict).toBe("out");
  });
  it("B11 熟度速率 0.11／0.15／0.20；到金黃與燒焦的秒數", () => {
    expect(DONENESS.rate).toMatchObject({ 1: 0.11, 2: 0.15, 3: 0.2 });
    expect(0.85 / 0.11).toBeCloseTo(7.7, 1);
    expect(0.85 / 0.15).toBeCloseTo(5.7, 1);
    expect(0.85 / 0.2).toBeCloseTo(4.3, 1);
    expect(1.5 / 0.11).toBeCloseTo(13.6, 1);
    expect(1.5 / 0.15).toBeCloseTo(10, 1);
    expect(1.5 / 0.2).toBeCloseTo(7.5, 1);
    const s = new EggCrepeSession("hold", 99);
    const fire = s.snapshot().order.fire;
    advance(s, 2);
    expect(s.snapshot().doneness).toBeCloseTo(DONENESS.rate[fire] * 2, 2);
  });
  it("B12 判定用翻面那一刻的熟度；空中與上盤不再變熟", () => {
    const s = new EggCrepeSession("hold", 5);
    cookTo(s, 0.9);
    const d = s.snapshot().doneness;
    s.flip(s.snapshot().order.weight);
    advance(s, 0.3);
    expect(s.snapshot().doneness).toBe(d);
    expect(s.snapshot().air!.doneness).toBe(d);
    advance(s, 2);
    expect(s.snapshot().doneness).toBe(d);
  });
  it("B13 沒翻、熟度到 1.5 自動燒焦 0 分，計時從那時開始", () => {
    const s = new EggCrepeSession("hold", 5);
    const events = advance(s, 1.5 / 0.11 + 1);
    const land = events.find((e) => e.type === "land");
    expect(land && land.type === "land" && land.landing).toMatchObject({ verdict: "burnt", points: 0 });
    expect(events.some((e) => e.type === "start")).toBe(true);
  });
  it("B14 暫停時不會變熟、計時停止", () => {
    const s = new EggCrepeSession("hold", 5);
    s.press();
    advance(s, 1);
    const before = s.snapshot();
    s.pause();
    advance(s, 5);
    const after = s.snapshot();
    expect(after.doneness).toBe(before.doneness);
    expect(after.timeLeft).toBe(before.timeLeft);
    expect(after.charge).toBe(0);
    s.resume();
    advance(s, 1);
    expect(s.snapshot().doneness).toBeGreaterThan(before.doneness);
  });
  it("B15 口味與重量", () => {
    expect(Object.fromEntries(FLAVORS.map((f) => [f.id, f.weight]))).toEqual({ plain: 1, scallion: 1.02, corn: 1.1, cheese: 1.12, bacon: 1.18, baconCheese: 1.28 });
  });
  it("B17 一份只翻一次：空中、上盤、失敗停留期間按下沒有作用", () => {
    const s = new EggCrepeSession("hold", 5);
    cookTo(s, 0.95);
    expect(s.flip(1)).toBe(true);
    expect(s.flip(1)).toBe(false);
    expect(s.press()).toBe(false);
    advance(s, 1.5);
    expect(s.snapshot().phase).toBe("result");
    expect(s.press()).toBe(false);
    expect(s.flip(1)).toBe(false);
  });
  it("B18 甩手機與按住共用同一條公式", () => {
    const hold = new EggCrepeSession("hold", 77);
    const motion = new EggCrepeSession("motion", 77);
    for (const s of [hold, motion]) cookTo(s, 0.95);
    hold.press();
    advance(hold, 1 / 1.1);
    const p = hold.snapshot().charge;
    hold.release();
    motion.flip(p);
    expect(motion.snapshot().air!.throw).toEqual(hold.snapshot().air!.throw);
  });
});

describe("C 判定與計分", () => {
  it("C1 C2 C3 熟度分", () => {
    expect(donenessScore(0.85)).toBe(60);
    expect(donenessScore(1.1)).toBe(60);
    expect(donenessScore(0.6)).toBe(30);
    expect(donenessScore(0.35)).toBe(0);
    expect(donenessScore(1.3)).toBe(30);
    expect(donenessScore(1.5)).toBe(0);
  });
  it("C4 角度分：±10° 內 25，60° 以外 0，中間線性", () => {
    expect(angleScore(190)).toBe(25);
    expect(angleScore(170)).toBe(25);
    expect(angleScore(215)).toBeCloseTo(12.5);
    expect(angleScore(240)).toBe(0);
    expect(angleScore(110)).toBe(0);
  });
  it("C5 落點分 15 × (1 − |偏移|)，不低於 0", () => {
    expect(landingScore(0)).toBe(15);
    expect(landingScore(0.5)).toBe(7.5);
    expect(landingScore(-1.2)).toBe(0);
  });
  it("C6 基本分 = 熟度＋角度＋落點，最多 100；翻面分合計後才取整", () => {
    expect(judge({ k: 1, rotation: 180, height: 1.7, offset: 0, airTime: 0.9 }, 1).base).toBe(100);
    expect(flipScore(215, 0.5)).toBe(20);
  });
  it("C7 熟度分 0：d < 0.5 還沒熟，否則燒焦", () => {
    expect(zeroDoneVerdict(0.3)).toBe("raw");
    expect(zeroDoneVerdict(1.5)).toBe("burnt");
    const t: Throw = { k: 1, rotation: 180, height: 1.7, offset: 0, airTime: 0.9 };
    expect(judge(t, 0.3)).toMatchObject({ verdict: "raw", base: 0 });
    expect(judge(t, 1.5)).toMatchObject({ verdict: "burnt", base: 0 });
  });
  it("C8 評語：95 完美、80 很好、其他可以", () => {
    expect(verdictOf(95)).toBe("perfect");
    expect(verdictOf(94)).toBe("great");
    expect(verdictOf(80)).toBe("great");
    expect(verdictOf(79)).toBe("ok");
    expect(isFail("ok")).toBe(false);
    expect(["fold", "out", "over", "raw", "burnt"].every((v) => isFail(v as never))).toBe(true);
  });
  it("C9 C10 連續第 3 份 ×1.2、第 5 份 ×1.5；每份最多 150", () => {
    expect([1, 2, 3, 4, 5, 9].map(multiplierFor)).toEqual([1, 1, 1.2, 1.2, 1.5, 1.5]);
    expect(dishPoints(100, 5)).toBe(150);
  });
  it("C9 任一份 < 80 歸零", () => {
    const s = new EggCrepeSession("hold", 3);
    const good = () => {
      cookTo(s, 0.97);
      s.flip(s.snapshot().order.weight);
      advance(s, 4.5);
    };
    good();
    good();
    expect(s.snapshot().streak).toBe(2);
    cookTo(s, 0.5);
    s.flip(0.3); // 折到
    advance(s, 2);
    expect(s.snapshot().streak).toBe(0);
  });
  it("C14 設計稿範例：基本分 92、連續第 3 份 → 110（很好）", () => {
    expect(dishPoints(92, 3)).toBe(110);
    expect(verdictOf(92)).toBe("great");
  });
  it("前景卡住 2 秒：下一格照實際時間補算，倒數不變慢（Codex 審查第 3 輪）", () => {
    const s = new EggCrepeSession("hold", 8);
    s.press();
    s.update(2000);
    expect(s.snapshot().timeLeft).toBeCloseTo(88, 1);
  });
  it("C11 一局 90 秒；第一次按下才開始倒數；上盤 3.4 秒、失敗 1.3 秒都計時", () => {
    const s = new EggCrepeSession("hold", 8);
    advance(s, 3);
    expect(s.snapshot()).toMatchObject({ started: false, timeLeft: 90 });
    s.press();
    advance(s, 1);
    expect(s.snapshot().timeLeft).toBeCloseTo(89, 1);
    s.release();
    advance(s, 0.6 + 0.35 * 2);
    expect(s.snapshot().phase).toBe("result");
    const fail = isFail(s.snapshot().landing!.verdict);
    const t0 = s.snapshot().timeLeft;
    advance(s, (fail ? ROUND.failSeconds : ROUND.plateSeconds) + 0.05);
    expect(s.snapshot().phase).toBe("cook");
    expect(t0 - s.snapshot().timeLeft).toBeCloseTo((fail ? ROUND.failSeconds : ROUND.plateSeconds) + 0.05, 1);
  });
  it("C12 C13 時間到時鍋裡那份不算；結算數字含 0 分的份數", () => {
    const s = new EggCrepeSession("hold", 11);
    s.autopilot = true;
    s.press();
    s.cancelHold();
    const events = advance(s, 95);
    const over = events.find((e) => e.type === "over");
    expect(over).toBeDefined();
    const lands = events.filter((e) => e.type === "land");
    const r = s.snapshot().result!;
    expect(r.dishes).toBe(lands.length);
    expect(r.score).toBe(lands.reduce((sum, e) => sum + (e.type === "land" ? e.landing.points : 0), 0));
    expect(r.perfects).toBe(lands.filter((e) => e.type === "land" && e.landing.verdict === "perfect").length);
    expect(r.longestStreak).toBeGreaterThan(0);
    expect(s.snapshot().phase).toBe("over");
    // 結束後再推進不會變
    advance(s, 5);
    expect(s.snapshot().result).toEqual(r);
  });
});

describe("D 點單與催單", () => {
  it("D1 同一個種子產生的點單序列相同", () => {
    const list = (seed: number) => {
      const r = stream(seed, STREAM.orders);
      return Array.from({ length: 20 }, (_, i) => nextOrder(i, r));
    };
    expect(list(42)).toEqual(list(42));
    expect(list(42)).not.toEqual(list(43));
  });
  it("D2 D3 前 3 份只有原味、蔥花、玉米、火力 1～2；之後六種、火力 1～3", () => {
    const easy = new Set<string>();
    const all = new Set<string>();
    const fires = new Set<number>();
    for (let seed = 1; seed < 400; seed++) {
      const r = stream(seed, STREAM.orders);
      for (let i = 0; i < 12; i++) {
        const o = nextOrder(i, r);
        if (i < 3) {
          easy.add(o.flavor);
          expect(o.fire).toBeLessThanOrEqual(2);
        } else {
          all.add(o.flavor);
          fires.add(o.fire);
        }
      }
    }
    expect([...easy].sort()).toEqual(["corn", "plain", "scallion"]);
    expect(all.size).toBe(6);
    expect([...fires].sort()).toEqual([1, 2, 3]);
  });
  it("D5 催單 45% 機會、四句輪抽；下鍋 0.9 秒後出現、1.8 秒後消失", () => {
    const r = stream(9, STREAM.nag);
    const lines = Array.from({ length: 4000 }, () => nagFor(r));
    const shown = lines.filter((l) => l !== null);
    expect(shown.length / lines.length).toBeCloseTo(ORDERS.nagChance, 1);
    expect(new Set(shown)).toEqual(new Set([0, 1, 2, 3]));
    // 找一個第一份會催單的種子
    let seed = 1;
    while (nagFor(stream(seed, STREAM.nag)) === null) seed++;
    const s = new EggCrepeSession("hold", seed);
    advance(s, 0.85);
    expect(s.snapshot().nag).toBeNull();
    advance(s, 0.1);
    expect(s.snapshot().nag).not.toBeNull();
    advance(s, 1.8);
    expect(s.snapshot().nag).toBeNull();
  });
  it("D6 催單用不同的亂數流，不影響點單序列", () => {
    const a = stream(5, STREAM.orders);
    const b = stream(5, STREAM.orders);
    const nag = stream(5, STREAM.nag);
    const first = [nextOrder(0, a), nextOrder(1, a)];
    nagFor(nag);
    nagFor(nag);
    expect([nextOrder(0, b), nextOrder(1, b)]).toEqual(first);
  });
});

describe("G12 動畫不影響判定", () => {
  it("同樣的種子與輸入，分數相同（畫面不參與 session）", () => {
    const play = () => {
      const s = new EggCrepeSession("desktop", 2026);
      s.autopilot = true;
      s.press();
      s.cancelHold();
      advance(s, 95);
      return s.snapshot().result;
    };
    expect(play()).toEqual(play());
  });
});
