<script setup lang="ts">
import { getDictionary } from "@/lib/i18n/dictionaries";
import type { Locale } from "@/lib/i18n/locales";
import type { ScoringRow } from "../intro/types";

/**
 * 早餐店翻蛋餅的介紹頁（I1）。區塊順序：主視覺 → 出發區（一顆出發鈕＋我的最佳）→ 我的紀錄（旁邊是全站排行分頁）
 * → 怎麼玩 → 廣告版位（唯一一個，I2）→ 判定與計分 → 常見問題。按下出發後整頁換成遊戲畫面（網址不變）。
 */
const { locale } = defineProps<{ locale: Locale }>();
const dict = getDictionary(locale);
const text = dict.eggCrepeFlip;
const keys = text.howTo.keys;
const keyChips = [
  [keys.flip, keys.flipValue],
  [keys.pause, "Esc"],
] as const;
const scoring: ScoringRow[] = text.scoring.rows.map((row) => ({ label: row.label, value: row.value }));
const longTitle = !text.title.includes(" ") && [...text.title].length > 10;
</script>

<template>
  <EggCrepeFlipExperience :locale="locale">
    <GameIntroLayout
      :locale="locale"
      slug="egg-crepe-flip"
      :title="text.title"
      :lead="text.lead"
      hero="/games/egg-crepe-flip/0.1.0/hero.webp"
      :hero-alt="text.heroAlt"
      :chip="text.chip"
      :how-to="text.howTo"
      :keys="[...keyChips]"
      :faq="text.faq"
      :compact-title="longTitle"
    >
      <template #banner><slot name="banner" /></template>
      <template #board><CrepeBoard /></template>
      <template #records><CrepeRecordsCard /></template>
      <template #scoring>
        <ScoringTable :title="text.scoring.title" :rows="scoring" :note="text.scoring.note" />
      </template>
    </GameIntroLayout>
  </EggCrepeFlipExperience>
</template>
