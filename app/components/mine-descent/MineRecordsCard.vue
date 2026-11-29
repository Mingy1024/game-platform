<script setup lang="ts">
import { useExperience } from "~/games/mine-descent/shared";
import { formatNumber } from "@/lib/i18n/format";

/** 我的紀錄（最深、最高分），旁邊的頁籤是全站排行（MineLeaderboard.vue）。 */
const { text, locale, dict } = useExperience();
const records = useMineRecords();

const number = (value: number | null) => (value === null ? "—" : formatNumber(value, locale));
const stats = computed(() => [
  {
    label: text.records.bestDepth,
    value: number(records.value.depth),
    unit: records.value.depth === null ? undefined : text.hud.unit,
    testId: "record-depth",
  },
  { label: text.records.bestScore, value: number(records.value.score), testId: "record-score" },
]);
</script>

<template>
  <RecordsShell :locale="locale" :account-labels="dict.account" :records="text.records">
    <StatGrid :items="stats" :cols="2" />
    <template #rank><MineLeaderboard /></template>
  </RecordsShell>
</template>
