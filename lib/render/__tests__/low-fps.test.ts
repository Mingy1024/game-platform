import { describe, expect, it } from "vitest";
import { LowFpsWatch } from "@/lib/render/low-fps";

/** 餵 seconds 秒的幀；frame(i) 回傳第 i 幀的 dt */
function feed(watch: LowFpsWatch, seconds: number, frame: (i: number) => number) {
  let t = 0;
  for (let i = 0; t < seconds; i++) {
    const dt = frame(i);
    t += dt;
    if (watch.push(dt)) return t;
  }
  return null;
}

describe("H6 連續 2 秒低於 40 fps", () => {
  it("平均 35 fps、幀時間上下抖（有些幀快過 40 fps）：約 2 秒後回報", () => {
    const watch = new LowFpsWatch(40, 2);
    const at = feed(watch, 5, (i) => (i % 2 ? 1 / 50 : 1 / 27));
    expect(at).not.toBeNull();
    expect(at!).toBeGreaterThanOrEqual(2);
    expect(at!).toBeLessThan(2.6);
  });
  it("穩定 60 fps 不回報；45 fps 也不回報", () => {
    expect(feed(new LowFpsWatch(40, 2), 6, () => 1 / 60)).toBeNull();
    expect(feed(new LowFpsWatch(40, 2), 6, () => 1 / 45)).toBeNull();
  });
  it("慢 1.5 秒、恢復、再慢 1.5 秒：沒有連續 2 秒，不回報", () => {
    const watch = new LowFpsWatch(40, 2);
    expect(feed(watch, 1.5, () => 1 / 30)).toBeNull();
    expect(feed(watch, 1, () => 1 / 60)).toBeNull();
    expect(feed(watch, 1.5, () => 1 / 30)).toBeNull();
  });
  it("只回報一次；切回分頁的長幀不算", () => {
    const watch = new LowFpsWatch(40, 2);
    expect(watch.push(3)).toBe(false);
    expect(feed(watch, 3, () => 1 / 30)).not.toBeNull();
    expect(feed(watch, 3, () => 1 / 30)).toBeNull();
  });
});
