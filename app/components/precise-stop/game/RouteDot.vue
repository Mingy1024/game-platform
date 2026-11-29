<script setup lang="ts">
/** 路線上的一站。light：介紹頁的淺色看板；否則是遊戲中的深色路線條。 */
const { light = false } = defineProps<{ done: boolean; active: boolean; size: number; light?: boolean }>();
</script>

<template>
  <span
    class="box-border block shrink-0 rounded-full"
    :style="{
      width: `${size}px`,
      height: `${size}px`,
      borderWidth: light ? '3px' : '4px',
      background: done || active ? 'var(--ps-sun)' : light ? 'var(--card)' : 'var(--stage-text)',
      borderColor: light ? 'var(--action)' : active ? 'var(--ps-orange)' : 'var(--ps-navy-deep)',
    }"
  />
</template>
