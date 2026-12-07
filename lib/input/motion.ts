/**
 * 動作感測器的共用模組（驗收 S 組；早餐店翻蛋餅先用，熱炒店倒啤酒之後共用）。
 * - 權限：iOS 13 以後要在使用者點擊時呼叫 DeviceMotionEvent.requestPermission()（S2）；Android 與電腦沒有這個函式，直接可用。
 * - 收不到資料：開始聽之後一段時間（預設 1 秒）沒有任何有效的 devicemotion，就當作沒有感測器（E4）。
 * - 甩動偵測：只看「往上」的加速度（扣掉重力），超過門檻才算；峰值過後才觸發，冷卻 0.4 秒內不重複（E1、E2、S4、S5）。
 * 偵測器（ShakeDetector）是純邏輯，可以直接餵樣本做單元測試；watchMotion 才碰 window。
 */

export type MotionPermission = "granted" | "denied" | "unsupported";

type MotionEventCtor = { requestPermission?: () => Promise<"granted" | "denied" | "default" | "prompt"> };

/** 這個環境有沒有動作感測器 API（非 HTTPS 時瀏覽器不提供，S3） */
export function motionAvailable(): boolean {
  if (typeof window === "undefined") return false;
  if (window.isSecureContext === false) return false;
  return typeof (window as unknown as { DeviceMotionEvent?: unknown }).DeviceMotionEvent !== "undefined";
}

/** 有沒有觸控螢幕（電腦不用感測器） */
export const isTouchDevice = (): boolean => typeof window !== "undefined" && (navigator.maxTouchPoints ?? 0) > 0 && window.matchMedia?.("(pointer: coarse)").matches === true;

/**
 * 請求權限。一定要在點擊事件裡同步呼叫（iOS 規定）。
 * 沒有 API 回 unsupported；Android 沒有 requestPermission，回 granted（之後收不到資料再改用按住）。
 */
export async function requestMotionPermission(): Promise<MotionPermission> {
  if (!motionAvailable()) return "unsupported";
  const ctor = (window as unknown as { DeviceMotionEvent: MotionEventCtor }).DeviceMotionEvent;
  if (typeof ctor.requestPermission !== "function") return "granted";
  try {
    // 只有明確拒絕才算拒絕：Android 的 Chrome 也有這個函式，但回傳 "prompt"（預設允許、不跳詢問），照樣收得到資料；
    // 真的收不到時開始後 1 秒會改成按住（E4）
    return (await ctor.requestPermission()) === "denied" ? "denied" : "granted";
  } catch {
    return "denied";
  }
}

export type ShakeConfig = {
  /** 往上加速度（m/s²，已扣掉重力）超過這個值才算甩動 */
  threshold: number;
  /** 力道 = 峰值 × gain，再限制在 0～maxPower（和按住蓄力同一個尺度） */
  gain: number;
  maxPower: number;
  /** 觸發後幾毫秒內不重複 */
  cooldownMs: number;
  /** 超過門檻後最多等幾毫秒就觸發（避免一直不下降） */
  maxRiseMs: number;
  /** 重力估計的低通係數（每個樣本） */
  gravityAlpha: number;
};

/** 預設值：峰值約 13 m/s² 是力道 1.0（剛好翻半圈），20 m/s² 是 1.5。換算比例試玩後調（人工確認） */
export const SHAKE_DEFAULTS: ShakeConfig = { threshold: 6, gain: 0.075, maxPower: 1.5, cooldownMs: 400, maxRiseMs: 180, gravityAlpha: 0.1 };

export type MotionSample = { t: number; x: number; y: number; z: number };

/** 甩動偵測（純邏輯）。push 一個 accelerationIncludingGravity 樣本，觸發時回傳力道，其餘回傳 null */
export class ShakeDetector {
  private gravity: [number, number, number] | null = null;
  private peak = 0;
  private riseAt = -1;
  private lastFire = -Infinity;
  constructor(private readonly config: ShakeConfig = SHAKE_DEFAULTS) {}

  /** 往上的加速度：讀數減掉重力估計，投影到重力方向（iOS 與 Android 的正負號相反，投影後兩邊一樣） */
  upward(sample: MotionSample): number {
    const r: [number, number, number] = [sample.x, sample.y, sample.z];
    if (!this.gravity) {
      this.gravity = r;
      return 0;
    }
    const g = this.gravity;
    const norm = Math.hypot(g[0], g[1], g[2]) || 1;
    const up = ((r[0] - g[0]) * g[0] + (r[1] - g[1]) * g[1] + (r[2] - g[2]) * g[2]) / norm;
    // 甩動中不更新重力估計，不然峰值會被吃掉
    if (this.riseAt < 0) {
      const a = this.config.gravityAlpha;
      this.gravity = [g[0] + (r[0] - g[0]) * a, g[1] + (r[1] - g[1]) * a, g[2] + (r[2] - g[2]) * a];
    }
    return up;
  }

  push(sample: MotionSample): number | null {
    const up = this.upward(sample);
    const c = this.config;
    if (sample.t - this.lastFire < c.cooldownMs) {
      this.riseAt = -1;
      this.peak = 0;
      return null;
    }
    if (this.riseAt < 0) {
      if (up < c.threshold) return null;
      this.riseAt = sample.t;
      this.peak = up;
      return null;
    }
    if (up > this.peak) this.peak = up;
    // 峰值過後（降到峰值的 60% 以下）或上升太久才觸發（S5）
    if (up < this.peak * 0.6 || sample.t - this.riseAt >= c.maxRiseMs) {
      const power = Math.min(c.maxPower, Math.max(0, this.peak * c.gain));
      this.lastFire = sample.t;
      this.riseAt = -1;
      this.peak = 0;
      return power;
    }
    return null;
  }

  reset() {
    this.gravity = null;
    this.peak = 0;
    this.riseAt = -1;
    this.lastFire = -Infinity;
  }
}

export type MotionWatch = { stop(): void };

/**
 * 開始聽 devicemotion。onShake(力道)；noDataMs 內沒有有效資料就呼叫 onNoData（之後不再聽）。
 * 離開遊戲畫面時一定要 stop()（S6）。
 */
export function watchMotion(
  handlers: { onShake(power: number): void; onNoData(): void },
  options: { config?: ShakeConfig; noDataMs?: number } = {},
): MotionWatch {
  const detector = new ShakeDetector(options.config);
  let got = false;
  let stopped = false;
  const listener = (event: DeviceMotionEvent) => {
    const a = event.accelerationIncludingGravity;
    if (!a || a.x === null || a.y === null || a.z === null) return;
    got = true;
    const power = detector.push({ t: event.timeStamp, x: a.x, y: a.y, z: a.z });
    if (power !== null) handlers.onShake(power);
  };
  window.addEventListener("devicemotion", listener);
  const timer = window.setTimeout(() => {
    if (!got && !stopped) {
      stop();
      handlers.onNoData();
    }
  }, options.noDataMs ?? 1000);
  function stop() {
    stopped = true;
    window.clearTimeout(timer);
    window.removeEventListener("devicemotion", listener);
  }
  return { stop };
}
