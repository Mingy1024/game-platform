import { getDictionary } from "@/lib/i18n/dictionaries";
import { fmt, formatNumber } from "@/lib/i18n/format";
import type { Locale } from "@/lib/i18n/locales";
import { CARD_ASSETS, CARD_FONT_FILES, CARD_SIZE, scoreCard, type CardNode } from "../../precise-stop/share/card";
import type { DecodedRun } from "../share-code";

/**
 * 礦坑大逃亡的成績圖（1200×630，版型和四款共用：精準停車的 scoreCard）。
 * 分享面板、下載和社群預覽用的都是這一張；實際繪製成 PNG 在伺服器端（server/utils/og-image.ts）。
 * 字型是只含成績圖用字的子集，文字表有變動時要重新執行 scripts/fetch-share-fonts.mjs。
 */
export { CARD_ASSETS, CARD_FONT_FILES, CARD_SIZE };
export const MINE_CARD_HERO = "mine-hero.jpg";

/** 成績圖：下降公尺、總分；最深或最高分破紀錄時有徽章 */
export function cardTree(run: DecodedRun, locale: Locale, hero: string): CardNode {
  const dict = getDictionary(locale);
  const text = dict.mineDescent;
  return scoreCard({
    locale,
    hero,
    title: text.title,
    score: formatNumber(run.total, locale),
    unit: dict.preciseStop.card.points,
    lines: [fmt(text.card.depthLine, { depth: formatNumber(run.depth, locale) })],
    invite: text.card.invite,
    badge: run.newDepth || run.newScore ? text.card.newRecord : undefined,
  });
}
