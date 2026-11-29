<script setup lang="ts">
import { getDictionary } from "@/lib/i18n/dictionaries";
import type { Locale } from "@/lib/i18n/locales";
import type { ScoringRow } from "../intro/types";

/**
 * 下班逃離辦公室的介紹頁。按下打卡鐘的「下班！」後，整頁換成遊戲畫面（網址不變）。
 * banner 插槽：從朋友的成績連結進來時，顯示對方分數的那一行。
 */
const { locale } = defineProps<{ locale: Locale }>();
const dict = getDictionary(locale);
const text = dict.officeEscape;
const keys = text.howTo.keys;
const keyChips = [
  [keys.touch, keys.touchValue],
  [keys.desktop, keys.desktopValue],
  [keys.answer, keys.answerValue],
  [keys.pause, "P／Esc"],
  [keys.restart, "R"],
  [keys.fullscreen, "F"],
] as const;
const scoring: ScoringRow[] = [
  ...text.scoring.rows.map((row) => ({ label: row.label, value: row.value })),
  ...text.scoring.multipliers.map((row) => ({ label: row.label, value: row.value, tone: "ok" as const })),
];
</script>

<template>
  <OfficeEscapeExperience :locale="locale">
    <GameIntroLayout
      :locale="locale"
      slug="office-escape"
      :title="text.title"
      :lead="text.lead"
      hero="/games/office-escape/0.1.0/hero.webp"
      :hero-alt="text.heroAlt"
      :chip="text.chip"
      :how-to="text.howTo"
      :keys="[...keyChips]"
      :faq="text.faq"
    >
      <template #banner><slot name="banner" /></template>
      <template #board><EscapeBoard /></template>
      <template #records><EscapeRecordsCard /></template>
      <template #scoring>
        <ScoringTable :title="text.scoring.title" :rows="scoring" :note="text.scoring.note" />
      </template>
    </GameIntroLayout>
  </OfficeEscapeExperience>
</template>
