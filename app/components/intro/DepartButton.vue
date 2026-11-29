<script setup lang="ts">
/**
 * 出發鈕：朱紅實心、右邊一個播放三角形。alt 是白底朱紅框（手機固定列的第二顆）。
 * 點了發出 click，由外層決定開始哪個模式。
 */
const { alt = false, icon = true } = defineProps<{ alt?: boolean; icon?: boolean }>();
</script>

<template>
  <button
    type="button"
    :class="`press inline-flex min-h-12 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-xl px-5 text-base font-black ${
      alt ? 'bg-card text-hl shadow-[inset_0_0_0_2px_var(--hl)]' : 'bg-action text-on-action hover:bg-action-deep'
    }`"
  >
    <slot />
    <Icon v-if="icon" name="play" :size="13" class="fill-current" />
  </button>
</template>
