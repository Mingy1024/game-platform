<script setup lang="ts">
import { getDictionary } from "@/lib/i18n/dictionaries";
import type { Locale } from "@/lib/i18n/locales";
import type { ScoringRow } from "../intro/types";

const bands = [
  ["hot", "70℃ ↑"],
  ["veryWarm", "60–70℃"],
  ["warm", "50–60℃"],
  ["cold", "50℃ ↓"],
] as const;

/**
 * 和尚端湯上塔的介紹頁（I1）。區塊順序：主視覺 → 出發區（固定關卡／隨機模式＋我的最佳）→ 我的紀錄（旁邊是全站排行分頁）
 * → 怎麼玩 → 廣告版位（唯一一個，I2）→ 判定與計分 → 常見問題。按下出發後整頁換成遊戲畫面（網址不變）。
 * banner 插槽：從朋友的成績連結進來時，顯示對方分數的那一行（和「挑戰同一座塔」）。
 */
const { locale } = defineProps<{ locale: Locale }>();
const dict = getDictionary(locale);
const text = dict.monkSoupTower;
const keys = text.howTo.keys;
const keyChips = [
  [keys.draw, keys.drawValue],
  [keys.walk, keys.walkValue],
  [keys.redraw, "R"],
  [keys.pause, "Esc"],
] as const;
const scoring: ScoringRow[] = text.scoring.rows.map((row) => ({ label: row.label, value: row.value }));
/** 日文標題沒有空格又長，手機縮一級字才放得進一行（韓文斷行由全站的 :lang(ko) 處理） */
const longTitle = !text.title.includes(" ") && [...text.title].length > 10;
</script>

<template>
  <MonkSoupTowerExperience :locale="locale">
    <GameIntroLayout
      :locale="locale"
      slug="monk-soup-tower"
      :title="text.title"
      :lead="text.lead"
      hero="/games/monk-soup-tower/0.1.0/hero.webp"
      :hero-alt="text.heroAlt"
      :chip="text.chip"
      :how-to="text.howTo"
      :keys="[...keyChips]"
      :faq="text.faq"
      :compact-title="longTitle"
    >
      <template #banner><slot name="banner" /></template>
      <template #board><MonkBoard /></template>
      <template #records><MonkRecordsCard /></template>
      <template #scoring>
        <ScoringTable :title="text.scoring.title" :rows="scoring" :note="text.scoring.note">
          <h3 class="mt-3.5 text-base font-black">{{ text.scoring.bandsTitle }}</h3>
          <ul class="my-2.5 grid grid-cols-2 gap-2 sm:grid-cols-4">
            <li v-for="[band, range] in bands" :key="band" class="flex flex-col rounded-[10px] bg-panel px-2.5 py-2">
              <b class="text-sm">{{ text.bands[band] }}</b>
              <span class="text-micro text-dim tabular-nums">{{ range }}</span>
            </li>
          </ul>
        </ScoringTable>
      </template>
    </GameIntroLayout>
  </MonkSoupTowerExperience>
</template>
