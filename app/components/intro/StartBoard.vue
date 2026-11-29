<script setup lang="ts">
/**
 * 出發區外框：朱紅框的卡片，標題前有一個小方塊，右上可放日期。
 * 內容（各模式的出發列、路線預覽）放預設插槽。
 *
 * 手機往下捲、出發區離開畫面後，底部出現固定的出發列（sticky 插槽放按鈕）；
 * 頁面底部留 96px，固定列不會擋住常見問題與廣告。
 */
defineProps<{ id: string; title: string; aside?: string; subtitle?: string }>();
const stickyVisible = ref(false);
const board = useTemplateRef<HTMLElement>("board");

let observer: IntersectionObserver | undefined;
onMounted(() => {
  if (!board.value) return;
  observer = new IntersectionObserver(
    ([entry]) => {
      if (entry) stickyVisible.value = !entry.isIntersecting && entry.boundingClientRect.bottom < 0;
    },
    { threshold: 0 },
  );
  observer.observe(board.value);
});
onBeforeUnmount(() => observer?.disconnect());
</script>

<template>
  <section
    :id="id"
    ref="board"
    aria-labelledby="board-title"
    data-testid="departure-board"
    class="rounded-[18px] border-2 border-action bg-card p-4 md:p-[18px]"
  >
    <div class="flex items-center justify-between gap-2.5">
      <h2 id="board-title" class="flex items-center gap-2 text-xl font-black">
        <span aria-hidden="true" class="size-2.5 rounded-[3px] bg-action" />
        {{ title }}
      </h2>
      <span v-if="aside" class="text-caption text-dim tabular-nums">{{ aside }}</span>
    </div>
    <p v-if="subtitle" class="mb-3 mt-1 text-sm text-dim">{{ subtitle }}</p>
    <div :class="subtitle ? '' : 'mt-3'"><slot /></div>
  </section>

  <div
    v-if="$slots.sticky"
    data-testid="sticky-depart"
    :hidden="!stickyVisible"
    class="fixed inset-x-0 bottom-0 z-30 flex gap-2 border-t border-line bg-[var(--glass-strong)] px-3.5 pb-4 pt-2.5 shadow-[0_-6px_20px_var(--shadow-soft)] lg:hidden"
  >
    <slot name="sticky" />
  </div>
  <div v-if="$slots.sticky" aria-hidden="true" class="h-24 lg:hidden" :hidden="!stickyVisible" />
</template>
