<script setup lang="ts">
import type { FaqContent } from "./types";

/** 常見問題（第一題預設展開）＋更新紀錄。 */
defineProps<{ content: FaqContent }>();
</script>

<template>
  <section aria-labelledby="faq-title" data-testid="faq">
    <h2 id="faq-title" class="mb-3.5 text-xl font-black tracking-[-.3px] md:text-[22px]">{{ content.title }}</h2>
    <details
      v-for="(item, index) in content.items"
      :key="item.question"
      :open="index === 0"
      class="group mb-2.5 rounded-[14px] border border-line bg-card"
    >
      <summary class="flex min-h-13 cursor-pointer list-none items-center justify-between gap-2.5 px-4 py-3 font-extrabold [&::-webkit-details-marker]:hidden">
        {{ item.question }}
        <Icon name="down" :size="20" class="shrink-0 transition-transform group-open:rotate-180" />
      </summary>
      <p class="px-4 pb-3.5 text-dim">{{ item.answer }}</p>
    </details>
    <h3 class="mt-4 text-base font-black">{{ content.changelog }}</h3>
    <ul class="mt-2 text-sm text-dim">
      <li v-for="entry in content.changelogItems" :key="entry.date">
        <time :datetime="entry.date" class="mr-2 font-extrabold text-ink tabular-nums">{{ entry.date }}</time>{{ entry.note }}
      </li>
    </ul>
  </section>
</template>
