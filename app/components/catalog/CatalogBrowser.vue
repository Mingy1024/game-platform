<script setup lang="ts">
import type { Category } from "@/lib/catalog/categories";
import type { GameManifest } from "@/lib/catalog/schema";

type Sort = "newest" | "title";

/**
 * 完整目錄的搜尋、分類與排序。
 * 目前在瀏覽器端篩選；把條件同步到網址 query（供分享）留待後續。
 */
const { games } = defineProps<{ games: GameManifest[]; categories: Category[] }>();

const keyword = ref("");
const category = ref<string | null>(null);
const sort = ref<Sort>("newest");
const searchId = useId();
const sortId = useId();

const results = computed(() => {
  const term = keyword.value.trim().toLowerCase();
  const filtered = games.filter((game) => {
    if (category.value && !game.categories.includes(category.value)) return false;
    if (!term) return true;
    return [game.title, game.summary, ...game.tags].join(" ").toLowerCase().includes(term);
  });
  if (sort.value === "title") return [...filtered].sort((a, b) => a.title.localeCompare(b.title, "zh-Hant"));
  return filtered;
});

const filtering = computed(() => keyword.value.trim() !== "" || category.value !== null);

function clearFilters() {
  keyword.value = "";
  category.value = null;
}

const chip = (selected: boolean) =>
  `min-h-11 cursor-pointer rounded-full px-4 font-bold ${
    selected ? "bg-action text-on-action" : "bg-panel text-hl shadow-[inset_0_0_0_1px_var(--line)] hover:bg-hero"
  }`;
const field = "flex min-h-12 items-center rounded-xl border-[1.5px] border-line bg-card";
const label = "mb-1.5 block text-caption font-extrabold";
</script>

<template>
  <div>
    <div class="grid grid-cols-1 items-end gap-3.5 md:grid-cols-[minmax(0,1fr)_220px]">
      <div>
        <label :for="searchId" :class="label">搜尋遊戲</label>
        <div :class="`${field} gap-2 px-3.5 text-dim focus-within:border-hl`">
          <Icon name="search" />
          <input
            :id="searchId"
            v-model="keyword"
            type="search"
            placeholder="輸入遊戲名稱或玩法"
            autocomplete="off"
            class="w-full min-w-0 bg-transparent text-ink outline-none placeholder:text-dim placeholder:opacity-100"
          >
        </div>
      </div>
      <div>
        <label :for="sortId" :class="label">排序</label>
        <div :class="`${field} relative focus-within:border-hl`">
          <select
            :id="sortId"
            v-model="sort"
            class="h-12 w-full cursor-pointer appearance-none bg-transparent pl-3.5 pr-10 font-bold text-ink outline-none"
          >
            <option value="newest">最新上線</option>
            <option value="title">名稱</option>
          </select>
          <Icon name="down" :size="18" class="pointer-events-none absolute right-3.5" />
        </div>
      </div>
    </div>

    <fieldset class="mt-4 min-w-0">
      <legend :class="label">分類</legend>
      <div class="flex flex-wrap gap-2">
        <button type="button" :aria-pressed="category === null" :class="chip(category === null)" @click="category = null">
          全部
        </button>
        <button
          v-for="item in categories"
          :key="item.slug"
          type="button"
          :aria-pressed="category === item.slug"
          :class="chip(category === item.slug)"
          @click="category = item.slug"
        >
          {{ item.name }}
        </button>
      </div>
    </fieldset>

    <p class="mb-3.5 mt-[18px] font-extrabold" role="status">
      {{ filtering ? `符合條件的遊戲共 ${results.length} 款` : `共 ${results.length} 款遊戲` }}
    </p>

    <GameGrid v-if="results.length > 0" :games="results" heading-level="h2" />
    <div v-else class="rounded-2xl border-[1.5px] border-dashed border-line bg-card px-5 py-8 text-center">
      <p class="mb-1 text-lg font-bold">找不到符合的遊戲</p>
      <p class="mb-3.5 text-dim">換個關鍵字，或清除篩選條件看全部遊戲。</p>
      <AppButton variant="secondary" @click="clearFilters">清除篩選條件</AppButton>
    </div>
  </div>
</template>
