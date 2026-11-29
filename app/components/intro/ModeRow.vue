<script setup lang="ts">
/**
 * 出發區裡的一列模式：左邊名稱、說明與我的最佳，右邊（可選的補充，例如「5 站」）＋出發鈕。
 * 說明要多行時可以用 desc 插槽。
 */
defineProps<{
  name: string;
  desc?: string;
  /** 「最佳」 */
  bestLabel?: string;
  best?: string;
  bestTestId?: string;
  /** 出發鈕左邊的小字 */
  meta?: string;
  depart: string;
  departAria: string;
  departTestId?: string;
}>();
defineEmits<{ start: [] }>();
</script>

<template>
  <div class="flex items-center gap-3 rounded-[14px] bg-panel p-3">
    <div class="min-w-0 flex-1">
      <p class="text-[17px] font-bold">{{ name }}</p>
      <p class="text-caption text-dim">
        <slot name="desc">{{ desc }}</slot>
        <template v-if="bestLabel">
          {{ " · " }}{{ bestLabel }}{{ " " }}<em class="font-black not-italic text-ink tabular-nums" :data-testid="bestTestId">{{ best }}</em>
        </template>
      </p>
    </div>
    <span v-if="meta" class="hidden text-caption text-dim sm:inline">{{ meta }}</span>
    <DepartButton :aria-label="departAria" :data-testid="departTestId" @click="$emit('start')">{{ depart }}</DepartButton>
  </div>
</template>
