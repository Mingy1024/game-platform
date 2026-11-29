<script setup lang="ts">
import { BOARD_ID, useExperience } from "~/games/precise-stop/shared";
import { bestOf } from "@/lib/games/precise-stop/records";
import { dailyRoute, taiwanDateKey, type Mode } from "@/lib/games/precise-stop/route";
import { fmt, formatFullDate, formatNumber, formatShortDate } from "@/lib/i18n/format";

/**
 * 出發看板：一列一個模式，附上「我的最佳」和出發鈕，
 * 下面預覽今日挑戰 5 站的天氣、坡度和進站速度。
 * 今日路線依台灣日期決定，所以在瀏覽器端計算（預先產生的頁面是共用的）。
 */
const { text, locale, start } = useExperience();
const records = useRecords();
const todayKey = useClientValue(taiwanDateKey);
const today = computed(() => (todayKey.value ? dailyRoute(todayKey.value) : null));

const dateKey = computed(() => today.value?.dateKey ?? null);
const best = (mode: Mode) => {
  const value = bestOf(records.value, mode, dateKey.value);
  return value === null ? "—" : formatNumber(value, locale);
};
const rows = computed(() => [
  {
    mode: "daily" as const,
    name: text.modes.daily,
    desc: fmt(text.modes.dailyDesc, { date: dateKey.value ? formatShortDate(dateKey.value, locale) : "…" }),
  },
  { mode: "free" as const, name: text.modes.free, desc: text.modes.freeDesc },
]);
</script>

<template>
  <StartBoard :id="BOARD_ID" :title="text.board.title" :aside="dateKey ? formatFullDate(dateKey, locale) : ''">
    <div class="flex flex-col gap-2.5">
      <ModeRow
        v-for="row in rows"
        :key="row.mode"
        :name="row.name"
        :desc="row.desc"
        :best-label="text.board.best"
        :best="best(row.mode)"
        :best-test-id="`best-${row.mode}`"
        :meta="text.board.stops"
        :depart="text.board.depart"
        :depart-aria="fmt(text.board.departMode, { mode: row.name })"
        :depart-test-id="`depart-${row.mode}`"
        @start="start(row.mode)"
      />
    </div>

    <div class="mt-3.5 border-t border-dashed border-line pt-3">
      <p class="mb-2 text-caption font-extrabold text-dim">{{ text.board.routeTitle }}</p>
      <RouteStrip v-if="today" :route="today" detailed :text="text" :locale="locale" />
      <div v-else class="h-[84px]" aria-hidden="true" />
    </div>

    <template #sticky>
      <DepartButton class="flex-[1.4]" :icon="false" @click="start('daily')">{{ fmt(text.board.departMode, { mode: text.modes.daily }) }}</DepartButton>
      <DepartButton class="flex-1" alt :icon="false" @click="start('free')">{{ text.modes.free }}</DepartButton>
    </template>
  </StartBoard>
</template>
