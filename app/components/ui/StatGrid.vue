<script lang="ts">
export type Stat = { label: string; value: string; unit?: string; testId?: string };
</script>

<script setup lang="ts">
/** 數據格：一格一個數字（標籤在上、粗體數字在下）。cols 決定一列幾格。 */
const { cols = 3 } = defineProps<{ items: Stat[]; cols?: 2 | 3 | 4 }>();
const grid = { 2: "grid-cols-2", 3: "grid-cols-3", 4: "grid-cols-2 sm:grid-cols-4" } as const;
</script>

<template>
  <dl :class="`grid gap-2.5 ${grid[cols]}`">
    <div v-for="item in items" :key="item.label" class="min-w-0 rounded-xl bg-panel px-3.5 py-3">
      <dt class="text-caption leading-snug text-dim">{{ item.label }}</dt>
      <dd class="mt-0.5 text-[22px] font-black tabular-nums md:text-2xl" :data-testid="item.testId">
        {{ item.value }}<small v-if="item.unit" class="ml-[3px] text-sm font-bold">{{ item.unit }}</small>
      </dd>
    </div>
  </dl>
</template>
