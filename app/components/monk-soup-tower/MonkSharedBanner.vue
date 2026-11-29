<script setup lang="ts">
import { useExperience } from "~/games/monk-soup-tower/shared";
import { decodeRun } from "@/lib/games/monk-soup-tower/share-code";

/** 成績連結上方朋友的成績（J5）；隨機模式多一顆「挑戰同一座塔」，用同一個塔號開始（J7） */
const props = defineProps<{ banner: string; code: string }>();
const { text, start } = useExperience();
const run = decodeRun(props.code);
const seed = run?.mode === "random" ? run.seed : null;
</script>

<template>
  <SharedBanner>
    {{ props.banner }}
    <template v-if="seed !== null" #action>
      <button type="button" data-testid="challenge-same" :class="buttonClass('primary')" @click="start('random', seed)">
        {{ text.shared.challenge }}
      </button>
    </template>
  </SharedBanner>
</template>
