import { CHASE, CLOCK, SCORE, TICKS_PER_SECOND } from "./config";

/** 結局：秒速下班、準時下班、加班（被主管追上）；hidden 是另外的旗標（C9） */
export type Ending = "fast" | "ontime" | "overtime";

/** 0.1 秒＝12 個步長 */
const TENTH = TICKS_PER_SECOND / 10;

/** 時間分：比目標早到每 0.1 秒加 10 分，不足 0.1 秒捨去，晚到得 0（C1）。elapsedTicks 是這一段用掉的步長數 */
export function timeScore(targetSeconds: number, elapsedTicks: number): number {
  const early = Math.floor((targetSeconds * TICKS_PER_SECOND - elapsedTicks) / TENTH);
  return Math.max(0, early) * SCORE.perTenth;
}

/** 連續擦身的倍率（C3）：第 1 次 ×1.0、第 2 次 ×1.1，之後每次 +0.1，最高 ×1.5。streak 是含這一次的連續次數 */
export function grazeMultiplier(streak: number): number {
  if (streak <= 1) return 1;
  return Math.min(SCORE.grazeMax, Math.round((1 + SCORE.grazeStep * (streak - 1)) * 100) / 100);
}

export const grazePoints = (streak: number) => Math.round(SCORE.graze * grazeMultiplier(streak));

/** 滑動脫身的得分：成功 300、失敗或超時 0（C4） */
export const escapePoints = (success: boolean) => (success ? SCORE.escape : 0);

/** 衝出大門時的結局：剛好 60.0 秒算秒速下班，之後都是準時下班；加班只有被主管追上（C6） */
export function endingFor(clockTicks: number): Ending {
  return clockTicks <= CLOCK.fastUntil * TICKS_PER_SECOND ? "fast" : "ontime";
}

export const multiplierFor = (ending: Ending): number =>
  ending === "fast" ? CLOCK.fastMultiplier : ending === "ontime" ? CLOCK.onTimeMultiplier : CLOCK.overtimeMultiplier;

/** 各項得分；event 是滑動脫身分，chase 是主管距離分（2026-11-29 新增，舊紀錄沒有這項時當 0） */
export type ScoreParts = { time: number; graze: number; event: number; item: number; chase: number };

/** 主管距離分：衝出大門時剩下的距離（取整數，和畫面上主管距離條顯示的一樣）× 5（滿距離 500），被追上沒有（C7） */
export const chasePoints = (distance: number) => Math.round(Math.max(0, Math.min(CHASE.max, distance))) * CHASE.scorePer;

/** 總分＝（時間分＋閃避分＋脫身分＋道具分＋主管距離分）× 準時倍率，四捨五入（C7） */
export function totalScore(parts: ScoreParts, ending: Ending): number {
  return Math.round((parts.time + parts.graze + parts.event + parts.item + (parts.chase ?? 0)) * multiplierFor(ending));
}

/** 「離大門還有 N 公尺」：剩餘距離進位到整數公尺（C8） */
export const metersLeft = (remainingMeters: number) => Math.max(0, Math.ceil(remainingMeters - 1e-9));

/** 時鐘字串 18:00:24（只用在畫面，tick 轉成時分秒） */
export function clockText(clockTicks: number): string {
  const total = CLOCK.startSeconds + Math.floor(clockTicks / TICKS_PER_SECOND);
  const h = Math.floor(total / 3600) % 24;
  const m = Math.floor(total / 60) % 60;
  const s = total % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

/** 距離「秒速下班 ×2.0」的期限（18:01:00）還剩幾秒（不小於 0） */
export const secondsToFast = (clockTicks: number) => Math.max(0, CLOCK.fastUntil - clockTicks / TICKS_PER_SECOND);
