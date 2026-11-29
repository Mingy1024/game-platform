<script setup lang="ts">
import { useExperience } from "~/games/precise-stop/shared";
import { bestOf } from "@/lib/games/precise-stop/records";
import { taiwanDateKey } from "@/lib/games/precise-stop/route";
import { fmt, formatNumber } from "@/lib/i18n/format";

/** 我的紀錄（今日挑戰最佳、自由模式最佳、完美停車次數），旁邊的頁籤是全站排行（LeaderboardPanel.vue）。 */
const { text, locale, dict } = useExperience();
const records = useRecords();
const dateKey = useClientValue(taiwanDateKey);

const number = (value: number | null) => (value === null ? "—" : formatNumber(value, locale));
const stats = computed(() => [
  { label: text.records.dailyBest, value: number(bestOf(records.value, "daily", dateKey.value)), testId: "record-daily" },
  { label: text.records.freeBest, value: number(records.value.free), testId: "record-free" },
  {
    label: text.records.perfectStops,
    value: fmt(text.records.perfectCount, { count: formatNumber(records.value.perfectStops, locale) }),
    testId: "record-perfect",
  },
]);
</script>

<template>
  <RecordsShell :locale="locale" :account-labels="dict.account" :records="text.records">
    <StatGrid :items="stats" />
    <template #rank><LeaderboardPanel /></template>
  </RecordsShell>
</template>
