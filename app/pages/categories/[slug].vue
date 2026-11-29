<script setup lang="ts">
import { getActiveCategories, getGamesByCategory } from "@/lib/catalog/catalog";
import { getCategoryBySlug } from "@/lib/catalog/categories";

// 不存在或沒有遊戲的分類都回 404，不建立空分類頁
definePageMeta({
  validate: (route) => getActiveCategories().some((category) => category.slug === route.params.slug),
});

const route = useRoute();
const category = computed(() => getCategoryBySlug(String(route.params.slug))!);
const games = computed(() => getGamesByCategory(category.value.slug));
usePageMeta(() => ({
  title: `${category.value.name}遊戲`,
  description: category.value.intro,
  canonical: `/categories/${category.value.slug}`,
}));
</script>

<template>
  <Container class="pb-7 pt-[18px] md:pb-10 md:pt-[26px]">
    <Breadcrumb :items="[{ label: '首頁', href: '/' }, { label: '全部遊戲', href: '/games' }, { label: category.name }]" />
    <PageHeading :title="`${category.name}遊戲`" :lead="category.intro" />

    <div class="mt-[22px]">
      <GameGrid :games="games" heading-level="h2" />
    </div>

    <section aria-labelledby="other-categories-title" class="mt-[26px] md:mt-[34px]">
      <h2 id="other-categories-title" class="mb-3.5 text-xl font-black tracking-[-.3px] md:text-[22px]">其他分類</h2>
      <CategoryNav :categories="getActiveCategories()" :current-slug="category.slug" />
    </section>
  </Container>
</template>
