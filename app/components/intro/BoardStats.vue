<script setup lang="ts">
/**
 * 只有一顆出發鈕的遊戲（辦公室、礦坑）：左邊兩個我的最佳，右邊出發鈕。
 * 數字放 items，出發鈕文字與 aria-label 由外層給。
 */
defineProps<{
  items: { label: string; value: string; unit?: string; testId?: string }[];
  depart: string;
  departAria: string;
}>();
defineEmits<{ start: [] }>();
</script>

<template>
  <div class="flex items-center gap-3 rounded-[14px] bg-panel p-3">
    <dl class="flex flex-1 gap-[18px]">
      <div v-for="item in items" :key="item.label">
        <dt class="text-micro text-dim">{{ item.label }}</dt>
        <dd class="text-[22px] font-black tabular-nums" :data-testid="item.testId">
          {{ item.value }}<small v-if="item.unit" class="ml-1 text-sm font-bold">{{ item.unit }}</small>
        </dd>
      </div>
    </dl>
    <DepartButton :aria-label="departAria" data-testid="depart-button" @click="$emit('start')">{{ depart }}</DepartButton>
  </div>
</template>
