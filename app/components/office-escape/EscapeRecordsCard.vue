<script setup lang="ts">
import { useExperience } from "~/games/office-escape/shared";
import { LINES_TOTAL } from "@/lib/games/office-escape/config";
import { todayBest } from "@/lib/games/office-escape/records";
import { seenCount } from "@/lib/games/office-escape/seen";
import { fmt, formatNumber } from "@/lib/i18n/format";

/** 我的紀錄（今日最佳、歷史最佳、看過的台詞），旁邊的頁籤是全站排行（EscapeLeaderboard.vue）。 */
const { text, locale, dict } = useExperience();
const records = useEscapeRecords();
const seen = useClientValue(() => seenCount());

const number = (value: number | null) => (value === null ? "—" : formatNumber(value, locale));
const stats = computed(() => [
  { label: text.records.dailyBest, value: number(todayBest(records.value)), testId: "record-daily" },
  { label: text.records.allBest, value: number(records.value.best), testId: "record-all" },
  {
    label: text.records.seenLines,
    value: seen.value === null ? "—" : fmt(text.records.seenCount, { count: formatNumber(seen.value, locale), total: LINES_TOTAL }),
    testId: "record-lines",
  },
]);
</script>

<template>
  <RecordsShell :locale="locale" :account-labels="dict.account" :records="text.records">
    <StatGrid :items="stats" />
    <template #rank><EscapeLeaderboard /></template>
  </RecordsShell>
</template>
