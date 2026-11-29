<script setup lang="ts">
import type { HowToContent, KeyChip } from "./types";

/** 「怎麼玩」：三個編號步驟卡，下面一排按鍵說明。 */
defineProps<{ content: HowToContent; keys: KeyChip[] }>();
</script>

<template>
  <section aria-labelledby="howto-title" class="mt-[26px] md:mt-[34px]" data-testid="howto">
    <h2 id="howto-title" class="mb-3.5 text-xl font-black tracking-[-.3px] md:text-[22px]">{{ content.title }}</h2>
    <ol class="grid grid-cols-1 gap-3.5 md:grid-cols-3">
      <li v-for="(step, index) in content.steps" :key="step.title" class="flex gap-3 rounded-2xl border border-line bg-card p-4">
        <span aria-hidden="true" class="grid size-8 shrink-0 place-items-center rounded-full bg-action font-black text-on-action">{{ index + 1 }}</span>
        <div>
          <h3 class="mb-0.5 text-base font-black">{{ step.title }}</h3>
          <p class="text-sm text-dim">{{ step.body }}</p>
        </div>
      </li>
    </ol>
    <ul class="mt-3.5 flex flex-wrap gap-2">
      <li v-for="[label, value] in keys" :key="label" class="inline-flex items-center gap-2 rounded-[10px] bg-panel px-3 py-1.5 text-caption">
        <strong class="font-black">{{ label }}</strong>
        <span>{{ value }}</span>
      </li>
    </ul>
  </section>
</template>
