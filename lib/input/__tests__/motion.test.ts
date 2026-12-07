import { afterEach, describe, expect, it, vi } from "vitest";
import { motionAvailable, requestMotionPermission, SHAKE_DEFAULTS, ShakeDetector, type MotionSample } from "../motion";

/** 甩動偵測與權限（驗收 S、E 組）。偵測器是純邏輯，直接餵樣本 */
const G = 9.8;
/** 手機直拿：重力在 y 軸（Android 是 +9.8；iOS 正負相反用 sign = -1） */
function samples(extra: (t: number) => number, ms: number, sign = 1, start = 0): MotionSample[] {
  const out: MotionSample[] = [];
  for (let t = start; t < start + ms; t += 16) out.push({ t, x: 0, y: sign * (G + extra(t - start)), z: 0 });
  return out;
}
/** 一次快速往上抬：峰值 peak m/s²、約 120 ms 的半個正弦 */
const flick = (peak: number) => (t: number) => (t > 200 && t < 320 ? peak * Math.sin(((t - 200) / 120) * Math.PI) : 0);
const feed = (d: ShakeDetector, list: MotionSample[]) => list.map((s) => d.push(s)).filter((p): p is number => p !== null);

describe("S4 E1 甩動偵測扣掉重力", () => {
  it("拿著不動或慢慢移動不觸發", () => {
    const d = new ShakeDetector();
    expect(feed(d, samples(() => 0, 3000))).toEqual([]);
    expect(feed(d, samples((t) => 2 * Math.sin(t / 400), 3000))).toEqual([]);
  });
  it("快速往上抬一下觸發一次；iOS 與 Android 正負相反都一樣", () => {
    for (const sign of [1, -1]) {
      const fired = feed(new ShakeDetector(), samples(flick(13), 800, sign));
      expect(fired, String(sign)).toHaveLength(1);
      expect(fired[0]).toBeGreaterThan(0.7);
    }
  });
  it("往下甩不觸發（只看往上）", () => {
    expect(feed(new ShakeDetector(), samples((t) => -flick(15)(t), 800))).toEqual([]);
  });
});

describe("E3 S5 峰值換算力道、峰值過後才觸發", () => {
  it("力道 = 峰值 × 0.075，上限 1.5；甩越大力道越大", () => {
    expect(SHAKE_DEFAULTS).toMatchObject({ threshold: 6, gain: 0.075, maxPower: 1.5 });
    const [small] = feed(new ShakeDetector(), samples(flick(10), 800));
    const [big] = feed(new ShakeDetector(), samples(flick(16), 800));
    const [huge] = feed(new ShakeDetector(), samples(flick(40), 800));
    expect(big!).toBeGreaterThan(small!);
    expect(huge).toBe(1.5);
  });
  it("加速度還在上升時不觸發", () => {
    const d = new ShakeDetector();
    const rising = samples((t) => (t > 200 ? Math.min(14, (t - 200) * 0.2) : 0), 260);
    expect(feed(d, rising)).toEqual([]);
  });
});

describe("E2 冷卻 0.4 秒", () => {
  it("0.4 秒內第二次不觸發，之後可以", () => {
    const d = new ShakeDetector();
    const first = feed(d, samples(flick(13), 400));
    const soon = feed(d, samples(flick(13), 200, 1, 400).map((s) => ({ ...s, t: s.t - 200 })));
    expect(first).toHaveLength(1);
    expect(soon).toHaveLength(0);
    const later = feed(d, samples(flick(13), 800, 1, 1500));
    expect(later).toHaveLength(1);
  });
});

/** 假的 DeviceMotionEvent 建構子（只需要「存在」與 requestPermission） */
const MotionCtor = <T extends object>(extra: T = {} as T) => Object.assign(function DeviceMotionEvent() {}, extra);

describe("S2 S3 權限與沒有感測器的環境", () => {
  afterEach(() => vi.unstubAllGlobals());
  it("沒有 window 或 DeviceMotionEvent：unsupported，不報錯", async () => {
    expect(motionAvailable()).toBe(false);
    expect(await requestMotionPermission()).toBe("unsupported");
    vi.stubGlobal("window", { isSecureContext: true });
    expect(motionAvailable()).toBe(false);
  });
  it("非 HTTPS 時不可用", () => {
    vi.stubGlobal("window", { isSecureContext: false, DeviceMotionEvent: MotionCtor() });
    expect(motionAvailable()).toBe(false);
  });
  it("Android（沒有 requestPermission）直接 granted；iOS 依使用者回答", async () => {
    vi.stubGlobal("window", { isSecureContext: true, DeviceMotionEvent: MotionCtor() });
    expect(await requestMotionPermission()).toBe("granted");
    const ios = MotionCtor({ requestPermission: vi.fn(async () => "denied" as const) });
    vi.stubGlobal("window", { isSecureContext: true, DeviceMotionEvent: ios });
    expect(await requestMotionPermission()).toBe("denied");
    expect(ios.requestPermission).toHaveBeenCalledTimes(1);
    const chrome = MotionCtor({ requestPermission: vi.fn(async () => "prompt" as const) });
    vi.stubGlobal("window", { isSecureContext: true, DeviceMotionEvent: chrome });
    expect(await requestMotionPermission(), "Android Chrome 回 prompt：照樣試著用").toBe("granted");
    const broken = MotionCtor({ requestPermission: vi.fn(async () => Promise.reject(new Error("no gesture"))) });
    vi.stubGlobal("window", { isSecureContext: true, DeviceMotionEvent: broken });
    expect(await requestMotionPermission()).toBe("denied");
  });
});
