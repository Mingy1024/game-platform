<script setup lang="ts">
/** 開關（role="switch"）：軌道＋圓鈕，右邊是「開／關」文字。 */
defineProps<{ on: boolean; onText: string; offText: string; labelledby?: string; disabled?: boolean }>();
defineEmits<{ toggle: [] }>();
</script>

<template>
  <button
    type="button"
    role="switch"
    :aria-checked="on"
    :aria-labelledby="labelledby"
    :disabled="disabled"
    class="inline-flex min-h-11 cursor-pointer items-center gap-2 px-1 font-extrabold disabled:cursor-not-allowed disabled:opacity-55"
    @click="$emit('toggle')"
  >
    <span
      aria-hidden="true"
      :class="`relative h-7 w-[46px] shrink-0 rounded-full transition-colors ${on ? 'bg-ok' : 'bg-[var(--switch-off)]'}`"
    >
      <span :class="`absolute top-[3px] size-[22px] rounded-full bg-card transition-all ${on ? 'left-[21px]' : 'left-[3px]'}`" />
    </span>
    {{ on ? onText : offText }}
  </button>
</template>
