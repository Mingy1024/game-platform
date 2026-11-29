<script setup lang="ts">
import { BOARD_ID, useExperience } from "~/games/mine-descent/shared";
import { ZONES } from "@/lib/games/mine-descent/config";
import { fmt, formatNumber } from "@/lib/i18n/format";

/**
 * 出發看板：一顆「開始逃生」鈕，加上最深紀錄、最高分和五段深度。
 * 手機往下捲、看板離開畫面後，底部出現固定的出發列。
 */
const { text, locale, start } = useExperience();
const records = useMineRecords();

const number = (value: number | null) => (value === null ? "—" : formatNumber(value, locale));
const stats = computed(() => [
  {
    label: text.board.bestDepth,
    value: number(records.value.depth),
    unit: records.value.depth === null ? undefined : text.hud.unit,
    testId: "best-depth",
  },
  { label: text.board.bestScore, value: number(records.value.score), testId: "best-score" },
]);
const zones = computed(() =>
  text.zones.map((zone, index) => ({
    key: fmt(text.board.fromMeters, { count: formatNumber(ZONES[index]!.from, locale) }),
    name: zone.name,
    hint: zone.hint,
  })),
);
</script>

<template>
  <StartBoard :id="BOARD_ID" :title="text.board.title" :subtitle="text.board.subtitle">
    <BoardStats :items="stats" :depart="text.board.depart" :depart-aria="text.board.departAria" @start="start" />
    <BoardList :title="text.board.zonesTitle" :items="zones" test-id="zone" />

    <template #sticky>
      <DepartButton class="flex-1" :icon="false" @click="start">{{ text.board.depart }}</DepartButton>
    </template>
  </StartBoard>
</template>
