<script setup lang="ts">
import type { IconName } from "@/lib/icons";

type FilterOption = { slug: string; name: string };

/**
 * 首頁的分類圖示列：全部＋各分類，按了在頁內篩選（不換頁）。
 * 選中的那顆有淺底與朱紅框；手機四顆平均分配寬度。
 */
const icons: Record<string, IconName> = { all: "grid", puzzle: "puzzle", reflex: "zap", casual: "coffee", racing: "flag" };

const { options } = defineProps<{ options: FilterOption[]; label: string }>();
const model = defineModel<string>({ required: true });
</script>

<template>
  <nav :aria-label="label" class="mb-2 mt-5 flex gap-0 border-b border-line pb-5 md:my-[22px] md:flex-wrap md:gap-2">
    <button
      v-for="option in options"
      :key="option.slug"
      type="button"
      :aria-pressed="model === option.slug"
      :class="`flex min-h-11 flex-1 cursor-pointer items-center justify-center gap-[5px] rounded-lg border px-2 py-[9px] text-caption md:flex-none md:gap-[7px] md:px-[15px] md:py-2.5 md:text-sm ${
        model === option.slug ? 'border-hl bg-panel font-extrabold text-hl' : 'border-transparent text-dim hover:text-ink'
      }`"
      @click="model = option.slug"
    >
      <Icon :name="icons[option.slug] ?? 'grid'" :size="17" />
      {{ option.name }}
    </button>
  </nav>
</template>
