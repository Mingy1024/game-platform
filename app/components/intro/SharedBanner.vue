<!-- 從朋友的成績連結進來時，介紹頁上方的那一行（四款共用）；右邊可放按鈕（例如「挑戰同一座塔」） -->
<template>
  <div
    data-testid="shared-banner"
    class="mt-4 flex flex-wrap items-center gap-3 rounded-[14px] border-[1.5px] border-action bg-hero px-4 py-3.5 font-extrabold"
  >
    <p class="min-w-[200px] flex-1"><slot /></p>
    <slot name="action" />
  </div>
</template>
