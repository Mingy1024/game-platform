/** 介紹頁共用元件的資料形狀 */

export type HowToContent = { title: string; steps: readonly { title: string; body: string }[] };

/** [名稱, 按鍵或動作] */
export type KeyChip = readonly [string, string];

export type FaqContent = {
  title: string;
  items: readonly { question: string; answer: string }[];
  changelog: string;
  changelogItems: readonly { date: string; note: string }[];
};

export type ScoringRow = { label: string; value: string; points?: string; tone?: "ok" | "hl" | "dim" | "action" };
