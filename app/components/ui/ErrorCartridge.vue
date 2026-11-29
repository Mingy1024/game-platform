<script setup lang="ts">
/** 錯誤頁的插圖：一個標籤上寫著符號（? 或 !）的卡匣。 */
const { mark = "?" } = defineProps<{ mark?: string }>();
</script>

<template>
  <svg class="mx-auto mb-[18px] w-[180px]" viewBox="0 0 180 120" aria-hidden="true">
    <rect x="30" y="16" width="120" height="84" rx="12" fill="var(--case)" stroke="var(--case-bottom)" stroke-width="4" />
    <path d="M118 16h20l12 12" fill="none" stroke="var(--case-bottom)" stroke-width="4" />
    <rect x="48" y="34" width="84" height="44" rx="6" fill="var(--panel)" stroke="var(--ink)" stroke-width="3" />
    <text x="90" y="65" text-anchor="middle" font-size="26" font-weight="900" fill="var(--action)">{{ mark }}</text>
    <path d="M66 100v12M90 100v12M114 100v12" stroke="var(--ink)" stroke-width="6" stroke-linecap="round" />
  </svg>
</template>
