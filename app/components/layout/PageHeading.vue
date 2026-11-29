<script setup lang="ts">
/** 內頁標題區：h1 加一段簡短說明。 */
defineProps<{ title: string; lead?: string }>();
</script>

<template>
  <div>
    <h1 class="text-[25px] font-black leading-[1.3] tracking-[-.3px] md:text-[32px]">{{ title }}</h1>
    <p v-if="lead" class="mt-1.5 text-[15px] text-dim">{{ lead }}</p>
    <slot />
  </div>
</template>
