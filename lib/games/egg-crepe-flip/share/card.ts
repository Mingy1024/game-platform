import { getDictionary } from "@/lib/i18n/dictionaries";
import { fmt, formatNumber } from "@/lib/i18n/format";
import type { Locale } from "@/lib/i18n/locales";
import { CARD_ASSETS, CARD_FONT_FILES, CARD_SIZE, scoreCard, type CardNode } from "../../precise-stop/share/card";
import type { SharedRun } from "../share-code";

/**
 * 早餐店翻蛋餅的成績圖（1200×630，J4；版型和其他遊戲共用：精準停車的 scoreCard）：
 * 遊戲名、總分、「90 秒煎了 N 份，M 份完美」、最長連續與本週名次。背景是早餐店背景（J8）。
 * 字型是只含成績圖用字的子集，文字表有變動時要重新執行 scripts/fetch-share-fonts.mjs。
 */
export { CARD_ASSETS, CARD_FONT_FILES, CARD_SIZE };
export const CREPE_CARD_HERO = "crepe-hero.jpg";

export function cardTree(run: SharedRun, locale: Locale, hero: string): CardNode {
  const dict = getDictionary(locale);
  const text = dict.eggCrepeFlip;
  const n = (value: number) => formatNumber(value, locale);
  const second = [fmt(text.card.streak, { count: n(run.longestStreak) }), run.weekRank !== null ? fmt(text.card.weekRank, { rank: n(run.weekRank) }) : null]
    .filter(Boolean)
    .join("　");
  return scoreCard({
    locale,
    hero,
    title: text.title,
    score: n(run.score),
    unit: dict.preciseStop.card.points,
    lines: [fmt(text.card.line, { dishes: n(run.dishes), perfects: n(run.perfects) }), second],
    invite: text.card.invite,
    badge: run.newRecord ? text.card.newRecord : undefined,
  });
}
