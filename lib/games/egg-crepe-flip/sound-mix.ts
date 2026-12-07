import { DONENESS } from "./config";
import type { SessionEvent } from "./session";

/**
 * 早餐店翻蛋餅的聲音對應（M2）。純邏輯：事件 → 要播的音檔、滋滋聲的音量與音色。
 * 音檔由本機 Stable Audio 3 生成，2026-12-07 使用者在選片頁選定後匯出（M6，紀錄見 docs/sound/egg-crepe-flip-prompts.md）。
 * 音檔載入失敗時播放器安靜地不出聲，遊戲照常可玩（M4）。
 */
export const AUDIO_READY = true;
export const SOUND_BASE = "/games/egg-crepe-flip/0.1.0/sfx/";
export const MUSIC_URL = "/games/egg-crepe-flip/0.1.0/music/bgm.mp3";
export const MUSIC_GAIN = 0.45;

export const SOUND_FILES = [
  "sizzle-loop.wav",
  "toss.mp3",
  "land.mp3",
  "drop.mp3",
  "burn.mp3",
  "plate.mp3",
  "combo.mp3",
  "countdown.mp3",
  "time-up.mp3",
  "ui-click.mp3",
] as const;
export type SoundFile = (typeof SOUND_FILES)[number];

/** 每個事件要播哪些音檔 */
export function soundsFor(event: SessionEvent): SoundFile[] {
  switch (event.type) {
    case "flip":
      return ["toss.mp3"];
    case "land": {
      const v = event.landing.verdict;
      if (v === "out") return ["drop.mp3"];
      if (v === "burnt") return ["burn.mp3"];
      const list: SoundFile[] = ["land.mp3"];
      if (event.landing.base >= 80 && event.landing.multiplier > 1) list.push("combo.mp3");
      return list;
    }
    case "countdown":
      return ["countdown.mp3"];
    case "over":
      return ["time-up.mp3"];
    default:
      return [];
  }
}

/** 上盤切段的聲音在落鍋後幾秒播（和切四刀對齊） */
export const PLATE_SOUND_DELAY = 1.7;

/** 滋滋聲：熟度越高越大、越脆（音量 0.25～1、播放速率 0.9～1.25）；不在煎時是 0 */
export function sizzleMix(doneness: number | null): { gain: number; rate: number } {
  if (doneness === null) return { gain: 0, rate: 1 };
  const k = Math.min(1, Math.max(0, doneness / DONENESS.burnAt));
  return { gain: 0.25 + 0.75 * k, rate: 0.9 + 0.35 * k };
}
