import { inject } from "vue";
import type { InjectionKey, ShallowRef } from "vue";
import type { EggCrepeSession, Snapshot } from "@/lib/games/egg-crepe-flip/session";
import type { Dictionary } from "@/lib/i18n/dictionaries";
import type { Locale } from "@/lib/i18n/locales";

/** 出發區的 id：回到介紹頁時捲到這裡 */
export const BOARD_ID = "crepe-board";

export type GameText = Dictionary["eggCrepeFlip"];

/** 遊戲框內的尺寸單位：設計稿寬 390 px，實際大小跟著遊戲框縮放 */
export const u = (px: number) => `${(px / 3.9).toFixed(3)}cqw`;

/** 介紹頁（出發區、紀錄卡）共用的資料 */
export type ExperienceContext = {
  locale: Locale;
  dict: Dictionary;
  text: GameText;
  start(): void;
};
export const EXPERIENCE: InjectionKey<ExperienceContext> = Symbol("egg-crepe-flip-experience");

/** 遊戲畫面共用的資料。snapshot 每一格都會換 */
export type GameContext = {
  session: EggCrepeSession;
  snapshot: Readonly<ShallowRef<Snapshot>>;
  text: GameText;
  locale: Locale;
};
export const GAME: InjectionKey<ShallowRef<GameContext>> = Symbol("egg-crepe-flip-game");

export function useExperience(): ExperienceContext {
  const value = inject(EXPERIENCE);
  if (!value) throw new Error("useExperience 必須用在 <EggCrepeFlipExperience> 裡面");
  return value;
}

export function useGame() {
  const value = inject(GAME);
  if (!value) throw new Error("useGame 必須用在 <CrepeStage> 裡面");
  return value;
}
