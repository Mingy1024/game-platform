<script setup lang="ts">
/** 全站排行的讀取中（骨架）、讀取失敗（重試）、空榜。 */
defineProps<{ state: "loading" | "error" | "empty"; loadingLabel: string; errorText: string; retryText: string; emptyText: string }>();
defineEmits<{ retry: [] }>();
</script>

<template>
  <div v-if="state === 'loading'" :aria-label="loadingLabel" role="status" class="flex flex-col" data-testid="rank-loading">
    <div v-for="index in 5" :key="index" class="flex items-center gap-2.5 px-1 py-2.5">
      <span class="skeleton size-[30px] rounded-full!" />
      <span class="skeleton h-4 flex-1" />
      <span class="skeleton h-4 w-14" />
    </div>
  </div>
  <div v-else-if="state === 'error'" role="alert" data-testid="rank-error" class="rounded-[14px] border border-line bg-card p-4 text-center">
    <p class="mb-2.5 font-extrabold">{{ errorText }}</p>
    <button type="button" data-testid="rank-retry" :class="buttonClass('secondary')" @click="$emit('retry')">{{ retryText }}</button>
  </div>
  <Banner v-else tone="info" data-testid="rank-empty">{{ emptyText }}</Banner>
</template>
