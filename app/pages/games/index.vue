<script setup lang="ts">
import { getActiveCategories, getPublishedGames } from "@/lib/catalog/catalog";

usePageMeta({
  title: "全部遊戲",
  description: "小小卡匣的完整遊戲目錄，可以用名稱搜尋，或依分類篩選。",
  canonical: "/games",
});
</script>

<template>
  <Container class="pb-7 pt-[18px] md:pb-10 md:pt-[26px]">
    <PageHeading title="全部遊戲" lead="新上線的遊戲排在最前面。" />
    <div class="mt-[18px]">
      <CatalogBrowser :games="getPublishedGames()" :categories="getActiveCategories()" />
    </div>
    <AdSlot slot-id="catalog-content" />
  </Container>
</template>
