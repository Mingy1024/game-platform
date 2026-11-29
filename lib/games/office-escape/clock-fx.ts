import { TICKS_PER_SECOND } from "./config";

/**
 * 儀表時鐘的「快轉」效果（F4）：被耽誤或答錯時，時鐘數字在短時間內快轉到損失後的時間、變紅，
 * 並在時鐘下方顯示「被耽誤 N 秒」，讓玩家看得出損失了幾秒。
 *
 * - 被拉住／跌倒／電梯門關上：模擬裡時鐘照常走、主角原地不動。這裡在耽誤開始時就把顯示的時鐘
 *   快轉到「耽誤結束時」的時間，之後停在那裡等真正的時鐘追上。
 * - 答錯突發事件：模擬裡時鐘一次往前跳 5 秒，這裡把跳躍改成快轉。
 * - 被主管看到（gaze）只是停一下，不算被耽誤，跟原本時鐘不變紅的規則一致。
 *
 * 只影響顯示，判定與計分仍以模擬的 tick 為準。
 */

/** 快轉動畫的長度（毫秒） */
export const FAST_FORWARD_MS = 450;
/** 「被耽誤 N 秒」與紅色時鐘顯示多久（毫秒） */
export const LOST_TAG_MS = 1400;
/** 兩格畫面之間 tick 跳超過這個數量，就當作時鐘被往前撥（答錯） */
const JUMP_TICKS = TICKS_PER_SECOND * 2;

export type StunKind = "held" | "trip" | "door" | "gaze" | null;

export type ClockFxFrame = {
  /** 時鐘要顯示的 tick（快轉結束後不小於真正的 tick） */
  shown: number;
  /** 正在顯示的損失秒數；沒有時是 null */
  lostSeconds: number | null;
  /** 時鐘要不要變紅 */
  alert: boolean;
  /** 這次損失的編號，畫面用來重播進場動畫 */
  lostId: number;
};

export class ClockFx {
  private prevTick = 0;
  private prevStun: StunKind = null;
  private from = 0;
  private to = 0;
  private startMs = -Infinity;
  private lostUntil = -Infinity;
  private lost = 0;
  private lostId = 0;
  private lastShown = 0;
  /** 第一次呼叫（儀表剛出現）只記下目前的時間，不當作跳躍 */
  private primed = false;

  /** 每次快照更新時呼叫：tick、還剩幾個 tick 的耽誤、耽誤種類、現在時間（毫秒） */
  update(tick: number, stunLeft: number, stun: StunKind, nowMs: number): ClockFxFrame {
    if (tick < this.prevTick) this.reset();
    if (!this.primed) {
      this.primed = true;
      this.prevTick = tick;
      this.lastShown = tick;
      this.to = tick;
    }
    const delayed = stun !== null && stun !== "gaze";
    if (tick - this.prevTick > JUMP_TICKS) {
      // 答錯：時鐘一口氣被往前撥
      this.begin(this.lastShown, tick, (tick - this.prevTick) / TICKS_PER_SECOND, nowMs);
    } else if (delayed && this.prevStun !== stun && stunLeft > 0) {
      this.begin(tick, tick + stunLeft, stunLeft / TICKS_PER_SECOND, nowMs);
    }
    this.prevTick = tick;
    this.prevStun = stun;

    const k = Math.min(1, Math.max(0, (nowMs - this.startMs) / FAST_FORWARD_MS));
    const eased = 1 - (1 - k) ** 3;
    const animating = k < 1;
    // 快轉中照動畫走（答錯時可能暫時比真正的時鐘慢），快轉完不小於真正的時鐘
    const shown = animating
      ? Math.max(this.lastShown, Math.round(this.from + (this.to - this.from) * eased))
      : Math.max(tick, this.to, this.lastShown);
    this.lastShown = shown;
    const tagOn = nowMs < this.lostUntil;
    return {
      shown,
      lostSeconds: tagOn ? this.lost : null,
      alert: tagOn || delayed || shown !== tick,
      lostId: this.lostId,
    };
  }

  reset() {
    this.prevTick = 0;
    this.prevStun = null;
    this.from = 0;
    this.to = 0;
    this.startMs = -Infinity;
    this.lostUntil = -Infinity;
    this.lost = 0;
    this.lastShown = 0;
    this.primed = false;
  }

  private begin(from: number, to: number, seconds: number, nowMs: number) {
    this.from = Math.max(from, this.lastShown);
    this.to = Math.max(to, this.to);
    this.startMs = nowMs;
    this.lostUntil = nowMs + LOST_TAG_MS;
    // 顯示到 0.5 秒（1.5、4、5）
    this.lost = Math.round(seconds * 2) / 2;
    this.lostId += 1;
  }
}
