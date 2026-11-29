<script setup lang="ts">
/**
 * 全站排行上方的範圍切換（今日／本週／自由模式…），右邊是更新時間與上榜人數。
 * 只有一張榜的遊戲（和尚）不給 scopes，改用預設插槽放榜名。
 */
defineProps<{ scopes?: { id: string; label: string }[]; label?: string; updated?: string }>();
const model = defineModel<string>();
</script>

<template>
  <div class="mb-3 flex flex-wrap items-center gap-1.5">
    <div v-if="scopes" role="group" :aria-label="label" class="contents">
      <button
        v-for="item in scopes"
        :key="item.id"
        type="button"
        :aria-pressed="model === item.id"
        :data-testid="`rank-scope-${item.id}`"
        :class="`min-h-10 cursor-pointer rounded-full px-3.5 text-sm font-bold ${model === item.id ? 'bg-action text-on-action' : 'bg-panel text-ink hover:bg-hero'}`"
        @click="model = item.id"
      >
        {{ item.label }}
      </button>
    </div>
    <slot />
    <span v-if="updated" data-testid="rank-updated" class="w-full text-micro text-dim md:ml-auto md:w-auto">{{ updated }}</span>
  </div>
</template>
