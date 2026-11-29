import { getDictionary } from "@/lib/i18n/dictionaries";
import { fmt, formatNumber } from "@/lib/i18n/format";
import type { Locale } from "@/lib/i18n/locales";
import { CARD_ASSETS, CARD_FONT_FILES, CARD_SIZE, scoreCard, type CardNode } from "../../precise-stop/share/card";
import type { DecodedRun } from "../share-code";
import { secondsText } from "../scoring";
import { seedLabel } from "../tower";

/**
 * 和尚端湯上塔的成績圖（1200×630，J4；版型和四款共用：精準停車的 scoreCard）：
 * 遊戲名、得分、評級與模式（隨機模式加塔號）、湯量／溫度／時間。
 * 實際繪製成 PNG 在伺服器端（server/utils/og-image.ts）。
 * 字型是只含成績圖用字的子集，文字表有變動時要重新執行 scripts/fetch-share-fonts.mjs。
 */
export { CARD_ASSETS, CARD_FONT_FILES, CARD_SIZE };
export const MONK_CARD_HERO = "monk-hero.jpg";

export function cardTree(run: DecodedRun, locale: Locale, hero: string): CardNode {
  const dict = getDictionary(locale);
  const text = dict.monkSoupTower;
  const mode = run.mode === "random" && run.seed !== null ? `${text.modes.random} · ${fmt(text.final.seed, { seed: seedLabel(run.seed) })}` : text.modes.fixed;
  const stats = [
    `${text.card.soup} ${formatNumber(Math.round(run.soup / 10), locale)}%`,
    `${text.card.temp} ${formatNumber(Math.floor(run.temp), locale)}℃`,
    `${text.card.time} ${fmt(text.final.seconds, { time: secondsText(run.timeMs, locale) })}`,
  ].join("\u3000");
  return scoreCard({
    locale,
    hero,
    title: text.title,
    score: formatNumber(run.score, locale),
    unit: dict.preciseStop.card.points,
    lines: [`${fmt(text.card.grade, { grade: run.grade })} · ${mode}`, stats],
    invite: text.card.invite,
    badge: run.newRecord ? text.card.newRecord : undefined,
  });
}
