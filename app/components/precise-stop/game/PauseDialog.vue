<script setup lang="ts">
import { u, useGame } from "~/games/precise-stop/shared";
import { stationName } from "@/lib/games/precise-stop/stations";
import { fmt, formatDecimal } from "@/lib/i18n/format";
import { musicOffPref, mutedPref } from "@/lib/sound-pref";

defineEmits<{ resume: []; restart: []; back: [] }>();
const game = useGame();
const text = computed(() => game.value.text);
const status = computed(() => {
  const { snapshot, locale } = game.value;
  const state = snapshot.value;
  return fmt(text.value.pause.status, {
    n: state.index + 1,
    name: stationName(state.stop.station, locale).name,
    distance: formatDecimal(Math.max(0, state.train.distance), locale),
  });
});
const key = { fontSize: u(13), fontWeight: 700, padding: `${u(2)} ${u(8)}`, borderRadius: u(6) };
const resumeButton = useTemplateRef<HTMLButtonElement>("resume");
onMounted(() => resumeButton.value?.focus());
</script>

<template>
  <div class="absolute inset-0" data-no-brake data-testid="pause-dialog">
    <div class="absolute inset-0" style="background: var(--stage-dim)" />
    <div
      role="dialog"
      aria-modal="true"
      :aria-label="text.pause.title"
      class="absolute flex flex-col text-stage-text"
      :style="{ left: u(24), right: u(24), top: u(46), padding: u(20), borderRadius: u(22), gap: u(10), background: 'var(--stage-dialog)', border: '1px solid var(--stage-border)' }"
    >
      <p :style="{ fontSize: u(22), fontWeight: 900 }">{{ text.pause.title }}</p>
      <p class="text-stage-sub" :style="{ fontSize: u(14) }">{{ status }}</p>
      <div class="flex" :style="{ gap: u(8) }">
        <PrefSwitch class="flex-1" :pref="mutedPref" test-id="sound-switch" :icons="['volume', 'volumeOff']">{{ text.pause.sound }}</PrefSwitch>
        <PrefSwitch class="flex-1" :pref="musicOffPref" test-id="music-switch" :icons="['music', 'musicOff']">{{ text.pause.music }}</PrefSwitch>
      </div>
      <button
        ref="resume"
        type="button"
        data-testid="resume-button"
        class="flex cursor-pointer items-center justify-between font-black text-stage-text"
        :style="{ minHeight: u(50), borderRadius: u(14), background: 'var(--stage-primary)', padding: `0 ${u(16)}`, fontSize: u(16), gap: u(10) }"
        @click="$emit('resume')"
      >
        {{ text.pause.resume }}
        <span class="hidden md:inline" :style="{ ...key, background: 'color-mix(in srgb, var(--stage-text) 20%, transparent)' }">P／Esc</span>
      </button>
      <button
        type="button"
        class="flex cursor-pointer items-center justify-between font-black text-stage-text"
        :style="{ minHeight: u(50), borderRadius: u(14), background: 'var(--stage-fill)', padding: `0 ${u(16)}`, fontSize: u(16), gap: u(10) }"
        @click="$emit('restart')"
      >
        {{ text.pause.restart }}
        <span class="hidden md:inline" :style="{ ...key, background: 'color-mix(in srgb, var(--stage-text) 20%, transparent)' }">R</span>
      </button>
      <button type="button" class="flex cursor-pointer items-center font-black text-stage-text" :style="{ minHeight: u(50), borderRadius: u(14), background: 'var(--stage-fill)', padding: `0 ${u(16)}`, fontSize: u(16) }" @click="$emit('back')">
        {{ text.pause.back }}
      </button>
    </div>
    <p
      class="absolute text-center"
      :style="{ left: u(24), right: u(24), bottom: u(22), fontSize: u(14), color: 'var(--stage-sub)', lineHeight: 1.6 }"
    >
      {{ text.pause.note }}
    </p>
  </div>
</template>
