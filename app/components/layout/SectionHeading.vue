<script setup lang="ts">
/**
 * 區塊標題：h2，右側可放一個「看更多」連結（action 插槽）。
 * 標題要能被程式聚焦（例如首頁換分類後把焦點移到清單標題）時，用 headingRef 拿到元素。
 */
defineProps<{ id?: string; title: string }>();
const heading = useTemplateRef<HTMLHeadingElement>("heading");
defineExpose({ heading });
</script>

<template>
  <div class="mb-3 mt-[22px] flex items-center justify-between gap-2.5 md:mb-4 md:mt-[25px]">
    <h2 :id="id" ref="heading" tabindex="-1" class="text-xl font-extrabold tracking-[-.6px] md:text-[21px]">{{ title }}</h2>
    <slot name="action" />
  </div>
</template>
