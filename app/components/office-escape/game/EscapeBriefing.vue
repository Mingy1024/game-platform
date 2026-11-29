<script setup lang="ts">
import { u, useGame } from "~/games/office-escape/shared";
import { SEGMENTS, SEGMENT_COUNT } from "@/lib/games/office-escape/config";
import { clockText } from "@/lib/games/office-escape/scoring";
import { fmt } from "@/lib/i18n/format";

/** 段落介紹：這一段的名稱、目標時間與要注意的東西，加上三種手勢（設計稿 A1、驗收 F5） */
defineEmits<{ depart: [] }>();
const game = useGame();
const text = computed(() => game.value.text);
const s = computed(() => game.value.snapshot.value);
const segment = computed(() => text.value.segments[s.value.segment]);
const target = computed(() => SEGMENTS[s.value.segment].target);
const button = useTemplateRef<HTMLButtonElement>("button");
const gestures = computed(() => [
  { key: "lane", label: text.value.briefing.swipeLane, path: "M3 12h18M8 7l-5 5 5 5M16 7l5 5-5 5" },
  { key: "jump", label: text.value.briefing.swipeJump, path: "M12 21V3M6 9l6-6 6 6" },
  { key: "slide", label: text.value.briefing.swipeSlide, path: "M12 3v18M6 15l6 6 6-6" },
]);
onMounted(() => button.value?.focus({ preventScroll: true }));
</script>

<template>
  <div class="pointer-events-none absolute inset-0 flex flex-col items-center justify-end" data-no-brake data-testid="briefing" :style="{ padding: `${u(20)} ${u(24)} ${u(28)}`, gap: u(14) }">
    <div class="absolute inset-0" style="background: linear-gradient(color-mix(in srgb, var(--stage-vignette) 10%, transparent), color-mix(in srgb, var(--stage-vignette) 55%, transparent))" />
    <div
      class="pointer-events-auto relative w-full text-center text-[var(--office-ink)]"
      :style="{ background: 'var(--stage-text)', borderRadius: u(22), padding: u(6), boxShadow: `0 ${u(6)} 0 color-mix(in srgb, var(--palette-black) 22%, transparent)` }"
    >
      <div :style="{ border: `${u(2)} solid var(--office-ink)`, borderRadius: u(17), padding: `${u(14)} ${u(16)}` }">
        <p :style="{ fontSize: u(14), fontWeight: 700, color: 'var(--office-sub)' }">{{ fmt(text.hud.segment, { n: s.segment + 1, total: SEGMENT_COUNT }) }}</p>
        <h2 :style="{ fontSize: u(32), fontWeight: 900, lineHeight: 1.15, color: 'var(--stage-primary-deep)' }" data-testid="briefing-name">{{ segment.name }}</h2>
        <p :style="{ fontSize: u(16), marginTop: u(4) }">{{ segment.hint }}</p>
        <p class="tabular-nums" :style="{ fontSize: u(15), fontWeight: 700, marginTop: u(8), color: 'var(--office-sub)' }">
          {{ fmt(text.briefing.target, { seconds: target }) }}{{ "\u3000" }}{{ fmt(text.briefing.clock, { time: clockText(s.tick) }) }}
        </p>
        <p :style="{ fontSize: u(13), color: 'var(--office-sub)' }">{{ text.briefing.call }}</p>
      </div>
    </div>
    <ul class="relative flex w-full justify-between text-center text-stage-text" data-testid="briefing-gestures" :style="{ fontSize: u(14), fontWeight: 700, gap: u(8) }">
      <li v-for="g in gestures" :key="g.key" class="flex flex-1 flex-col items-center" :style="{ gap: u(4) }">
        <svg :width="u(40)" :height="u(40)" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path :d="g.path" />
        </svg>
        <span>{{ g.label }}</span>
      </li>
    </ul>
    <button
      ref="button"
      type="button"
      data-testid="depart-button"
      class="pointer-events-auto relative flex w-full cursor-pointer items-center justify-center font-black text-stage-text"
      :style="{ minHeight: u(60), borderRadius: u(18), background: 'var(--office-orange)', boxShadow: `0 ${u(5)} 0 var(--stage-primary-deep)`, fontSize: u(24) }"
      @click="$emit('depart')"
    >
      {{ text.briefing.depart }}
    </button>
    <p class="relative hidden md:block" :style="{ fontSize: u(13), color: 'var(--stage-sub)' }">{{ text.briefing.departHint }}</p>
  </div>
</template>
