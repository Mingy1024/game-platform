<script setup lang="ts">
import { bestOf } from "@/lib/games/precise-stop/records";
import { taiwanDateKey } from "@/lib/games/precise-stop/route";
import { fmt, formatNumber } from "@/lib/i18n/format";
import { todayBest } from "@/lib/games/office-escape/records";
import { t } from "@/lib/i18n/zh-TW";

/**
 * 我的紀錄頁的「最佳紀錄」區塊，列出精準停車（帳號設計稿第 19 題）：登入時是帳號的紀錄，沒登入是這台裝置的（同一份 useRecords）。
 * 「最近玩過」「收藏」不做（2026-11-22 決定，T21）。
 */

const text = t.preciseStop.records;
const records = useRecords();
const escape = useEscapeRecords();
const mine = useMineRecords();
const monk = useMonkRecords();
const crepe = useCrepeRecords();
const dateKey = useClientValue(taiwanDateKey);
const daily = computed(() => bestOf(records.value, "daily", dateKey.value));
const hasAny = computed(
  () => records.value.free !== null || Object.keys(records.value.daily).length > 0 || records.value.perfectStops > 0,
);
const escapeHasAny = computed(() => escape.value.best !== null || Object.keys(escape.value.daily).length > 0);
const mineHasAny = computed(() => mine.value.score !== null || mine.value.depth !== null);
const mineStats = computed(() => [
  { label: "最深", value: mine.value.depth === null ? "—" : `${formatNumber(mine.value.depth, "zh-TW")} 公尺`, testId: "me-mine-depth" },
  { label: "最高分", value: number(mine.value.score), testId: "me-mine-score" },
]);
const monkHasAny = computed(() => monk.value.fixed !== null || monk.value.random !== null);
const monkStats = computed(() => [
  { label: "固定關卡", value: number(monk.value.fixed?.score ?? null), testId: "me-monk-fixed" },
  { label: "隨機模式", value: number(monk.value.random?.score ?? null), testId: "me-monk-random" },
]);
const crepeHasAny = computed(() => crepe.value.best !== null);
const crepeStats = computed(() => [
  { label: "最佳總分", value: number(crepe.value.best?.score ?? null), testId: "me-crepe-best" },
  { label: "最多份數", value: crepe.value.mostDishes === null ? "—" : `${formatNumber(crepe.value.mostDishes, "zh-TW")} 份`, testId: "me-crepe-dishes" },
]);
const escapeStats = computed(() => [
  { label: "今日最佳", value: number(todayBest(escape.value)), testId: "me-escape-daily" },
  { label: "歷史最佳", value: number(escape.value.best), testId: "me-escape-best" },
]);
const number = (value: number | null) => (value === null ? "—" : formatNumber(value, "zh-TW"));
const stats = computed(() => [
  { label: "今日挑戰", value: number(daily.value), testId: "me-best-daily" },
  { label: "自由模式", value: number(records.value.free), testId: "me-best-free" },
  {
    label: text.perfectStops,
    value: fmt(text.perfectCount, { count: formatNumber(records.value.perfectStops, "zh-TW") }),
    testId: "me-best-perfect",
  },
]);
</script>

<template>
  <section aria-labelledby="bests-title" data-testid="me-bests" class="mt-[26px] md:mt-[34px]">
    <h2 id="bests-title" class="mb-3.5 flex items-center gap-2 text-xl font-black tracking-[-.3px] md:text-[22px]">
      <Icon name="trophy" :size="22" class="text-hl" />
      最佳紀錄
    </h2>
    <div v-if="hasAny || escapeHasAny || mineHasAny || monkHasAny || crepeHasAny" class="grid grid-cols-1 gap-3.5 md:grid-cols-2">
      <BestRecordCard
        v-if="hasAny"
        to="/games/precise-stop"
        icon="train"
        :title="t.preciseStop.title"
        :stats="stats"
        data-testid="me-bests-precise-stop"
      />
      <BestRecordCard
        v-if="escapeHasAny"
        to="/games/office-escape"
        icon="clock"
        :title="t.officeEscape.title"
        :stats="escapeStats"
        data-testid="me-bests-office-escape"
      />
      <BestRecordCard
        v-if="mineHasAny"
        to="/games/mine-descent"
        icon="down"
        :title="t.mineDescent.title"
        :stats="mineStats"
        data-testid="me-bests-mine-descent"
      />
      <BestRecordCard
        v-if="monkHasAny"
        to="/games/monk-soup-tower"
        icon="star"
        :title="t.monkSoupTower.title"
        :stats="monkStats"
        data-testid="me-bests-monk-soup-tower"
      />
      <BestRecordCard
        v-if="crepeHasAny"
        to="/games/egg-crepe-flip"
        icon="star"
        :title="t.eggCrepeFlip.title"
        :stats="crepeStats"
        data-testid="me-bests-egg-crepe-flip"
      />
    </div>
    <Banner v-else tone="info" data-testid="me-bests-empty">還沒有紀錄。完成一局之後，每款遊戲的最佳成績會留在這裡。</Banner>
  </section>
</template>
