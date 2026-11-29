<script setup lang="ts">
/** 關於、政策、聯絡等文章頁的共用版型。draft：內容尚未定稿時顯示提示 */
const { draft = false } = defineProps<{ title: string; lead?: string; draft?: boolean }>();
</script>

<template>
  <Container class="pb-7 pt-[18px] md:pb-10 md:pt-[26px]">
    <PageHeading :title="title" :lead="lead" />
    <p
      v-if="draft"
      class="mt-4 flex max-w-[760px] items-start gap-2.5 rounded-[14px] border border-dashed border-line bg-info-tint px-3.5 py-3 text-sm"
    >
      <Icon name="alert" class="mt-0.5 shrink-0" />
      <span>這一頁是暫定內容。網站正式上線前，會依實際使用的服務與聯絡方式改寫。</span>
    </p>
    <div class="prose-page mt-2.5 max-w-[760px]"><slot /></div>
  </Container>
</template>

<style scoped>
.prose-page :deep(code) {
  padding: 1px 6px;
  border-radius: 5px;
  background: var(--panel);
  font-size: 13px;
}
</style>
