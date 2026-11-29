<script setup lang="ts">
import { getDictionary } from "@/lib/i18n/dictionaries";
import type { Locale } from "@/lib/i18n/locales";
import type { ScoringRow } from "../intro/types";

const scoreRange = {
  perfect: "1,000",
  great: "990–850",
  good: "850–500",
  fair: "500–100",
  miss: "0",
} as const;

/**
 * 精準停車的介紹頁。按下出發看板的「出發」後，整頁換成遊戲畫面（網址不變）。
 * banner 插槽：從朋友的成績連結進來時，顯示對方分數的那一行。
 */
const { locale } = defineProps<{ locale: Locale }>();
const dict = getDictionary(locale);
const text = dict.preciseStop;
const keys = text.howTo.keys;
const keyChips = [
  [keys.touch, keys.touchValue],
  [keys.desktop, keys.desktopValue],
  [keys.pause, "P／Esc"],
  [keys.restart, "R"],
  [keys.fullscreen, "F"],
] as const;
const scoring: ScoringRow[] = (Object.keys(scoreRange) as (keyof typeof scoreRange)[]).map((key) => ({
  label: text.judgement[key],
  value: text.scoring.ranges[key],
  points: scoreRange[key],
}));
</script>

<template>
  <PreciseStopExperience :locale="locale">
    <GameIntroLayout
      :locale="locale"
      slug="precise-stop"
      :title="text.title"
      :lead="text.lead"
      hero="/games/precise-stop/0.1.0/hero.webp"
      :hero-alt="text.heroAlt"
      :chip="text.chip"
      :how-to="text.howTo"
      :keys="[...keyChips]"
      :faq="text.faq"
    >
      <template #banner><slot name="banner" /></template>
      <template #board><DepartureBoard /></template>
      <template #records><RecordsCard /></template>
      <template #scoring>
        <ScoringTable :title="text.scoring.title" :rows="scoring" :note="text.scoring.note" />
      </template>
    </GameIntroLayout>
  </PreciseStopExperience>
</template>
