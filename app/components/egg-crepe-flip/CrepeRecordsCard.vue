<script setup lang="ts">
import { useExperience } from "~/games/egg-crepe-flip/shared";
import { fmt, formatNumber } from "@/lib/i18n/format";

/** 我的紀錄（J1）：最佳總分（含份數）、最多份數、最長連續；旁邊的頁籤是全站排行（T13）。 */
const { text, locale, dict } = useExperience();
const records = useCrepeRecords();
const number = (value: number) => formatNumber(value, locale);
const rows = computed(() => {
  const r = records.value;
  const dishes = (count: number) => fmt(text.records.dishes, { count: number(count) });
  return [
    { key: "score", label: text.records.bestScore, value: r.best ? number(r.best.score) : "—", sub: r.best ? dishes(r.best.dishes) : "" },
    { key: "dishes", label: text.records.mostDishes, value: r.mostDishes ? dishes(r.mostDishes) : "—", sub: "" },
    { key: "streak", label: text.records.longestStreak, value: r.longestStreak ? dishes(r.longestStreak) : "—", sub: "" },
  ];
});
</script>

<template>
  <RecordsShell :locale="locale" :account-labels="dict.account" :records="text.records">
    <dl class="grid grid-cols-3 gap-2">
      <div v-for="row in rows" :key="row.key" class="flex flex-col gap-1 rounded-[10px] bg-panel px-3 py-2.5" :data-testid="`record-${row.key}`">
        <dt class="text-micro font-bold text-dim">{{ row.label }}</dt>
        <dd class="text-lg font-black tabular-nums" :data-testid="`record-${row.key}-value`">{{ row.value }}</dd>
        <dd v-if="row.sub" class="text-micro text-dim tabular-nums">{{ row.sub }}</dd>
      </div>
    </dl>
    <template #rank><CrepeLeaderboard /></template>
  </RecordsShell>
</template>
