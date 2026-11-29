<script setup lang="ts">
/** 天氣圖示。light：淺色底上（介紹頁），晴天用強調色，雨天用次要字色。 */
const { light = false } = defineProps<{ rain: boolean; light?: boolean }>();
const color = computed(() => (light ? "currentColor" : undefined));
</script>

<template>
  <span :style="{ color: color ?? (rain ? 'var(--ps-rain)' : 'var(--ps-sun)') }" class="inline-flex"><Icon :name="rain ? 'rain' : 'sun'" :size="15" /></span>
</template>
