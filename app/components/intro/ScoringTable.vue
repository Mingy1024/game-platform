<script setup lang="ts">
import type { ScoringRow } from "./types";

/**
 * 「判定與計分」：一張規則表＋補充說明。第三欄（points）有給才顯示，靠右。
 * 表格後面要再放東西（例如溫度的說法）時用預設插槽。
 */
defineProps<{ title: string; rows: ScoringRow[]; note?: string }>();
const toneClass = { ok: "text-ok", hl: "text-hl", dim: "text-dim", action: "text-action" } as const;
</script>

<template>
  <section aria-labelledby="scoring-title" data-testid="scoring">
    <h2 id="scoring-title" class="mb-3.5 text-xl font-black tracking-[-.3px] md:text-[22px]">{{ title }}</h2>
    <div class="overflow-hidden rounded-[14px] border border-line bg-card">
      <table class="w-full border-collapse text-sm">
        <tbody>
          <tr v-for="row in rows" :key="row.label" class="[&:last-child>*]:border-b-0">
            <th scope="row" :class="`border-b border-line px-2.5 py-3 text-left align-top font-extrabold ${row.tone ? toneClass[row.tone] : ''}`">
              {{ row.label }}
            </th>
            <td class="border-b border-line px-2.5 py-3 align-top">{{ row.value }}</td>
            <td v-if="row.points !== undefined" class="border-b border-line px-2.5 py-3 text-right align-top tabular-nums">{{ row.points }}</td>
          </tr>
        </tbody>
      </table>
    </div>
    <slot />
    <p v-if="note" class="mt-2.5 text-caption text-dim">{{ note }}</p>
  </section>
</template>
