<script setup lang="ts">
import { BOARD_ID, useExperience } from "~/games/office-escape/shared";
import { SEGMENTS } from "@/lib/games/office-escape/config";
import { todayBest } from "@/lib/games/office-escape/records";
import { fmt, formatFullDate, formatNumber } from "@/lib/i18n/format";
import { taiwanDateKey } from "@/lib/games/office-escape/route";

/**
 * 打卡鐘（出發看板）：一顆「下班！」出發鈕，加上今日最佳、歷史最佳和四段路線。
 * 路線是固定的，所以和日期無關；今日最佳依台灣日期，在瀏覽器端算。
 */
const { text, locale, start } = useExperience();
const records = useEscapeRecords();
const todayKey = useClientValue(taiwanDateKey);

const number = (value: number | null) => (value === null ? "—" : formatNumber(value, locale));
const stats = computed(() => [
  { label: text.board.today, value: number(todayBest(records.value)), testId: "best-daily" },
  { label: text.board.best, value: number(records.value.best), testId: "best-all" },
]);
const segments = computed(() =>
  text.segments.map((segment, index) => ({
    key: `${index + 1}／${SEGMENTS.length}`,
    name: segment.name,
    hint: fmt(text.board.seconds, { count: SEGMENTS[index]!.target }),
  })),
);
</script>

<template>
  <StartBoard :id="BOARD_ID" :title="text.board.title" :aside="todayKey ? formatFullDate(todayKey, locale) : ''" :subtitle="text.board.subtitle">
    <BoardStats :items="stats" :depart="text.board.depart" :depart-aria="text.board.departAria" @start="start" />
    <BoardList :title="text.board.routeTitle" :items="segments" test-id="route-segment" />

    <template #sticky>
      <DepartButton class="flex-1" :icon="false" @click="start">{{ text.board.depart }}</DepartButton>
    </template>
  </StartBoard>
</template>
