<script setup lang="ts">
import type { IconName } from "@/lib/icons";

/** 我的紀錄頁的一張遊戲紀錄卡：圖示＋遊戲名稱（連到介紹頁），下面一排數字。 */
defineProps<{
  to: string;
  icon: IconName;
  title: string;
  stats: { label: string; value: string; testId?: string }[];
}>();
</script>

<template>
  <NuxtLink :to="to" class="press block rounded-[18px] border border-line bg-card px-[18px] py-4 text-ink hover:bg-panel">
    <span class="mb-2.5 flex items-center gap-2.5 text-[17px] font-black">
      <span class="grid size-[38px] shrink-0 place-items-center rounded-xl bg-panel text-hl"><Icon :name="icon" /></span>
      <span class="min-w-0 flex-1">{{ title }}</span>
      <Icon name="right" :size="18" class="text-dim" />
    </span>
    <dl class="flex flex-wrap gap-[18px]">
      <div v-for="stat in stats" :key="stat.label" class="min-w-0">
        <dt class="text-micro text-dim">{{ stat.label }}</dt>
        <dd class="text-xl font-black tabular-nums" :data-testid="stat.testId">{{ stat.value }}</dd>
      </div>
    </dl>
  </NuxtLink>
</template>
