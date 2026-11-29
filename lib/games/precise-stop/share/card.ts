import { palette } from "@/lib/theme/palette";
import { getDictionary } from "@/lib/i18n/dictionaries";
import { fmt, formatNumber } from "@/lib/i18n/format";
import { localeInfo, type Locale } from "@/lib/i18n/locales";
import type { DecodedRun } from "../share-code";

/**
 * 成績圖（1200×630，社群預覽的標準橫式尺寸）。分享面板、下載和社群預覽用的都是這一張，
 * 所以玩家看到的和貼到社群上的完全一樣。四款遊戲共用同一個版型（scoreCard），
 * 版型照「小小卡匣」設計稿的「四款成績圖」畫板：左邊遊戲圖，右邊站名、遊戲名、分數、成績說明、邀請語。
 *
 * 這裡只產生版面（satori 的元素樹，和 React 元素同樣的 { type, props } 形狀），
 * 實際繪製成 PNG 在伺服器端（server/utils/og-image.ts）。
 *
 * 字型是只含成績圖用字的子集（public/share-card/fonts），
 * 文字表或站名有變動時要重新執行 scripts/fetch-share-fonts.mjs。
 */
export const CARD_SIZE = { width: 1200, height: 630 };

export const CARD_ASSETS = "/share-card";
export const CARD_FONT_FILES = ["round", "sc", "kr", "latin"] as const;
type FontName = (typeof CARD_FONT_FILES)[number];

type Style = Record<string, string | number>;
export type CardNode = { type: string; props: { style?: Style; children?: CardChild | CardChild[]; [key: string]: unknown } };
type CardChild = CardNode | string;

function h(type: string, props: { style?: Style; [key: string]: unknown }, ...children: CardChild[]): CardNode {
  if (children.length === 0) return { type, props };
  return { type, props: { ...props, children: children.length === 1 ? children[0] : children } };
}

const div = (style: Style, ...children: CardChild[]) => h("div", { style }, ...children);

/** 讓文字塞進指定寬度的字級：全形字算 1 個字寬，拉丁字母約 0.58 */
function fitSize(label: string, width: number, max: number): number {
  const units = [...label].reduce((sum, char) => sum + (char.charCodeAt(0) > 0x2e7f ? 1 : 0.58), 0);
  return Math.min(max, Math.floor(width / Math.max(1, units)));
}

const primaryFont: Record<Locale, FontName> = {
  "zh-TW": "round",
  ja: "round",
  "zh-CN": "sc",
  ko: "kr",
  en: "latin",
  vi: "latin",
  pt: "latin",
};

/** 右半邊文字區的寬度（1200 − 左邊圖 480 − 左右留白 48×2） */
const TEXT_WIDTH = 624;

export type ScoreCardContent = {
  locale: Locale;
  /** 背景圖（data URL） */
  hero: string;
  title: string;
  /** 已排好格式的分數 */
  score: string;
  /** 分數後面的小字（「分」） */
  unit: string;
  /** 分數下面的粗體說明（一到兩行） */
  lines: string[];
  /** 再下面一行的小字說明（可省略） */
  note?: string;
  invite: string;
  /** 有破紀錄時右上角的徽章文字 */
  badge?: string;
};

/** 四款共用的成績圖版型 */
export function scoreCard(content: ScoreCardContent): CardNode {
  const { locale, hero, title, score, unit, lines, note, invite, badge } = content;
  const brand = getDictionary(locale).brand;
  return div(
    {
      width: "100%",
      height: "100%",
      display: "flex",
      position: "relative",
      background: palette.cream,
      color: palette.ink,
      fontFamily: `${primaryFont[locale]}, round, latin`,
    },
    div(
      { width: 480, height: 630, display: "flex", background: palette.hero, overflow: "hidden" },
      h("img", { src: hero, width: 480, height: 630, style: { width: 480, height: 630, objectFit: "cover" } }),
    ),
    div(
      { width: 720, height: 630, display: "flex", flexDirection: "column", padding: "44px 48px", borderLeft: `2px solid ${palette.line}` },
      div(
        { display: "flex", alignItems: "center", fontSize: 32, fontWeight: 900 },
        div(
          { width: 52, height: 52, borderRadius: 16, background: palette.action, display: "flex", alignItems: "center", justifyContent: "center", marginRight: 16 },
          div({ width: 30, height: 22, borderRadius: 5, border: `4px solid ${palette.white}`, display: "flex" }),
        ),
        brand,
      ),
      div({ display: "flex", fontSize: fitSize(title, TEXT_WIDTH, 48), fontWeight: 900, marginTop: 16 }, title),
      div(
        { display: "flex", alignItems: "flex-end", marginTop: 4 },
        div({ display: "flex", fontSize: 120, fontWeight: 900, lineHeight: 1, color: palette.action }, score),
        div({ display: "flex", fontSize: 40, fontWeight: 900, marginLeft: 8, marginBottom: 8 }, unit),
      ),
      ...lines.map((line) => div({ display: "flex", fontSize: fitSize(line, TEXT_WIDTH, 32), fontWeight: 700, marginTop: 10 }, line)),
      ...(note ? [div({ display: "flex", fontSize: fitSize(note, TEXT_WIDTH, 26), fontWeight: 700, color: palette.dim, marginTop: 8 }, note)] : []),
      div({ display: "flex", fontSize: fitSize(invite, TEXT_WIDTH, 36), fontWeight: 900, marginTop: "auto" }, invite),
    ),
    ...(badge
      ? [
          div(
            {
              position: "absolute",
              top: 32,
              right: 32,
              display: "flex",
              borderRadius: 999,
              background: palette.medalGold,
              color: palette.ink,
              fontSize: 28,
              fontWeight: 900,
              padding: "8px 24px",
            },
            badge,
          ),
        ]
      : []),
  );
}

/** 精準停車的成績圖。hero 是背景圖的 data URL。 */
export function cardTree(run: DecodedRun, locale: Locale, hero: string): CardNode {
  const dict = getDictionary(locale);
  const text = dict.preciseStop;
  const date = new Intl.DateTimeFormat(localeInfo[locale].intl, { month: "numeric", day: "numeric", timeZone: "UTC" }).format(
    new Date(`${run.dateKey}T00:00:00Z`),
  );
  const onTarget = run.results.filter((result) => result.streak > 0).length;
  return scoreCard({
    locale,
    hero,
    title: text.title,
    score: formatNumber(run.total, locale),
    unit: text.card.points,
    lines: [run.mode === "daily" ? `${text.modes.daily} · ${date}` : text.modes.free, fmt(text.card.stopped, { count: onTarget })],
    note: run.mode === "daily" ? text.card.dailyNote : text.card.freeNote,
    invite: text.card.invite,
    badge: run.newRecord ? text.card.newRecord : undefined,
  });
}
