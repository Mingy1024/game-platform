<script setup lang="ts">
import { u, useGame } from "~/games/office-escape/shared";
import { SEGMENTS, SEGMENT_COUNT } from "@/lib/games/office-escape/config";
import { clockText } from "@/lib/games/office-escape/scoring";
import { fmt } from "@/lib/i18n/format";

/** 段落介紹：這一段的名稱、目標時間與要注意的東西（A1） */
defineEmits<{ depart: [] }>();
const game = useGame();
const text = computed(() => game.value.text);
const s = computed(() => game.value.snapshot.value);
const segment = computed(() => text.value.segments[s.value.segment]);
const target = computed(() => SEGMENTS[s.value.segment].target);
const button = useTemplateRef<HTMLButtonElement>("button");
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
