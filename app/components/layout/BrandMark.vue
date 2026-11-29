<script setup lang="ts">
/** 站名旁的迷你卡匣標誌（朱紅圓角方塊＋白色卡匣線條）。 */
const { size = 34 } = defineProps<{ size?: number }>();
</script>

<template>
  <span
    aria-hidden="true"
    class="grid shrink-0 place-items-center rounded-[10px] bg-action text-on-action"
    :style="{ width: `${size}px`, height: `${size}px` }"
  >
    <Icon name="cartridge" :size="Math.round(size * 0.68)" />
  </span>
</template>
