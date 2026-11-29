<script setup lang="ts">
import type { Category } from "@/lib/catalog/categories";

/** 分類入口：每個分類一張卡片（名稱＋一句話），目前所在的分類有朱紅框。 */
defineProps<{ categories: Category[]; currentSlug?: string }>();
</script>

<template>
  <ul class="grid grid-cols-1 gap-3 md:grid-cols-3">
    <li v-for="category in categories" :key="category.slug">
      <NuxtLink
        :to="`/categories/${category.slug}`"
        :aria-current="category.slug === currentSlug ? 'page' : undefined"
        :class="`flex min-h-11 flex-col gap-0.5 rounded-[14px] px-[18px] py-4 text-ink ${
          category.slug === currentSlug ? 'border-2 border-hl bg-panel' : 'border border-line bg-card hover:bg-panel'
        }`"
      >
        <span class="text-[17px] font-bold">{{ category.name }}</span>
        <span class="text-caption text-dim">{{ category.summary }}</span>
      </NuxtLink>
    </li>
  </ul>
</template>
