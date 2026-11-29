import { describe, expect, it } from "vitest";
import { ClockFx, FAST_FORWARD_MS, LOST_TAG_MS } from "@/lib/games/office-escape/clock-fx";
import { DELAY, TICKS_PER_SECOND } from "@/lib/games/office-escape/config";

const sec = (s: number) => Math.round(s * TICKS_PER_SECOND);

describe("F4 時鐘快轉", () => {
  it("沒有耽誤時照實顯示、不變紅", () => {
    const fx = new ClockFx();
    const frame = fx.update(500, 0, null, 0);
    expect(frame).toMatchObject({ shown: 500, lostSeconds: null, alert: false });
  });

  it("被拉住時快轉到耽誤結束的時間，等真正的時鐘追上", () => {
    const fx = new ClockFx();
    fx.update(1000, 0, null, 0);
    const left = sec(DELAY.held);
    const start = fx.update(1001, left, "held", 0);
    expect(start.lostSeconds).toBe(DELAY.held);
    expect(start.alert).toBe(true);
    const mid = fx.update(1002, left - 1, "held", FAST_FORWARD_MS / 2);
    expect(mid.shown).toBeGreaterThan(1002);
    expect(mid.shown).toBeLessThan(1001 + left);
    const done = fx.update(1010, left - 9, "held", FAST_FORWARD_MS);
    expect(done.shown).toBe(1001 + left);
    // 耽誤結束、真正的時鐘追上之後恢復照實顯示
    const after = fx.update(1001 + left + 5, 0, null, LOST_TAG_MS + 10);
    expect(after).toMatchObject({ shown: 1001 + left + 5, lostSeconds: null, alert: false });
  });

  it("答錯往前跳 5 秒時改成快轉，顯示損失 5 秒", () => {
    const fx = new ClockFx();
    fx.update(2000, 0, null, 0);
    const jumped = 2001 + sec(DELAY.wrongAnswerJump);
    const start = fx.update(jumped, 0, null, 10);
    expect(start.shown).toBeLessThan(jumped);
    expect(start.lostSeconds).toBe(DELAY.wrongAnswerJump);
    expect(fx.update(jumped + 1, 0, null, 10 + FAST_FORWARD_MS).shown).toBe(jumped + 1);
  });

  it("被主管看到只是停一下，不算被耽誤", () => {
    const fx = new ClockFx();
    fx.update(100, 0, null, 0);
    const frame = fx.update(101, sec(DELAY.gazeStop), "gaze", 0);
    expect(frame).toMatchObject({ shown: 101, lostSeconds: null, alert: false });
  });

  it("顯示的時鐘不倒退；重新開始時歸零", () => {
    const fx = new ClockFx();
    fx.update(100, 0, null, 0);
    fx.update(101, sec(DELAY.door), "door", 0);
    let last = 0;
    for (let t = 0; t <= FAST_FORWARD_MS; t += 16) {
      const { shown } = fx.update(101 + t / 16, sec(DELAY.door) - t / 16, "door", t);
      expect(shown).toBeGreaterThanOrEqual(last);
      last = shown;
    }
    expect(fx.update(0, 0, null, 5000)).toMatchObject({ shown: 0, alert: false });
  });
});
