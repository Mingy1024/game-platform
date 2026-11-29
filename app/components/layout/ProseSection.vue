<script setup lang="ts">
defineProps<{ title: string }>();
</script>

<template>
  <section class="mt-[26px]">
    <h2 class="mb-2 text-[21px] font-black">{{ title }}</h2>
    <div class="space-y-2.5 leading-[1.8] [&_ul]:leading-[1.8]"><slot /></div>
  </section>
</template>
