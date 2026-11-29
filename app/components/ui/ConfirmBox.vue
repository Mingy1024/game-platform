<script setup lang="ts">
/**
 * 危險操作的確認框（刪除帳號、刪除訪客紀錄、未同步就登出）：朱紅框卡片。
 * title、預設插槽（說明）、actions 插槽（按鈕）由外層放；焦點要先落在安全選項，由外層處理。
 */
defineProps<{ titleId: string; textId: string; title: string }>();
</script>

<template>
  <div
    role="alertdialog"
    :aria-labelledby="titleId"
    :aria-describedby="textId"
    class="max-w-xl rounded-2xl border-2 border-action bg-card p-[18px]"
  >
    <h3 :id="titleId" class="mb-1.5 text-lg font-black">{{ title }}</h3>
    <div :id="textId" class="space-y-1.5 text-sm text-dim [&_strong]:text-ink"><slot /></div>
    <div class="mt-2.5 flex flex-wrap gap-3"><slot name="actions" /></div>
  </div>
</template>
