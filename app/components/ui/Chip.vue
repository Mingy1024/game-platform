<script setup lang="ts">
/** 小標籤。給 to 時是連結（例如介紹頁的分類），點擊範圍往上下撐到 44px。 */
defineProps<{ to?: string }>();
const look = "relative inline-flex min-h-[34px] items-center gap-1.5 rounded-full bg-panel px-[13px] py-1 text-caption font-bold text-ink";
</script>

<template>
  <NuxtLink v-if="to" :to="to" :class="`${look} before:absolute before:inset-x-0 before:-inset-y-[5px] hover:bg-hero`"><slot /></NuxtLink>
  <span v-else :class="look"><slot /></span>
</template>
