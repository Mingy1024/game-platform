<script setup lang="ts">
/**
 * 出發區下方的預覽清單（辦公室四段路線、礦坑五段深度）：虛線分隔，
 * 每列是「標記｜名稱｜補充」。
 */
defineProps<{ title: string; items: { key: string; name: string; hint: string }[]; testId?: string }>();
</script>

<template>
  <div class="mt-3.5 border-t border-dashed border-line pt-3">
    <p class="mb-2 text-caption font-extrabold text-dim">{{ title }}</p>
    <ol class="flex flex-col gap-1.5">
      <li v-for="item in items" :key="item.name" class="flex items-baseline gap-2.5 text-sm" :data-testid="testId">
        <span class="min-w-[54px] shrink-0 text-caption font-extrabold text-hl tabular-nums">{{ item.key }}</span>
        <span>{{ item.name }}</span>
        <span class="ml-auto text-right text-caption text-dim">{{ item.hint }}</span>
      </li>
    </ol>
  </div>
</template>
