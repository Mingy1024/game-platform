<script setup lang="ts">
/**
 * 全站排行最下面「你的名次」那一列。狀態：
 * - ranked／loading：名次、你（暱稱）、說明、成績（value 插槽）
 * - none：還沒有成績
 * - join：還沒上榜（未登入）＋登入鈕（login 插槽）
 * - declined：歐盟訪客選擇不上榜＋改成上榜
 */
defineProps<{
  kind: "ranked" | "loading" | "none" | "join" | "declined" | "hidden";
  rankText?: string;
  name?: string;
  guest?: boolean;
  guestLabel: string;
  note?: string;
  joinTitle: string;
  joinHint: string;
  declinedText: string;
  rejoinText: string;
}>();
defineEmits<{ rejoin: [] }>();
</script>

<template>
  <div class="mt-3" data-testid="rank-mine" :data-kind="kind">
    <div
      v-if="kind === 'ranked' || kind === 'loading' || kind === 'none'"
      :class="`grid min-h-13 items-center gap-2.5 rounded-[14px] border-[1.5px] border-action bg-hero px-2.5 py-1.5 ${kind === 'none' ? 'grid-cols-[auto_minmax(0,1fr)]' : 'grid-cols-[auto_minmax(0,1fr)_auto]'}`"
    >
      <span
        :class="`inline-grid h-[30px] min-w-[30px] place-items-center rounded-full px-1.5 text-caption font-black tabular-nums ${kind === 'none' ? 'text-dim' : 'bg-action text-on-action'}`"
        data-testid="rank-mine-rank"
      >
        {{ kind === "none" ? "—" : rankText }}
      </span>
      <span class="flex min-w-0 flex-col">
        <span class="flex min-w-0 flex-wrap items-center gap-1.5 text-sm font-extrabold">
          <span class="min-w-0 break-words">{{ name }}</span>
          <GuestBadge v-if="guest">{{ guestLabel }}</GuestBadge>
        </span>
        <span class="text-micro text-dim" data-testid="rank-mine-note">{{ note }}&nbsp;</span>
      </span>
      <span v-if="kind !== 'none'" class="text-right text-base font-black tabular-nums"><slot name="value" /></span>
    </div>

    <div v-else-if="kind === 'join'" class="rounded-[14px] border-[1.5px] border-action bg-hero p-3.5">
      <p class="mb-2.5"><strong>{{ joinTitle }}</strong><br><span class="text-caption text-dim">{{ joinHint }}</span></p>
      <slot name="login" />
    </div>

    <div v-else-if="kind === 'declined'" class="flex flex-wrap items-center gap-3 rounded-[14px] bg-info-tint px-3.5 py-3">
      <p class="min-w-[12rem] flex-1 text-sm font-bold">{{ declinedText }}</p>
      <button type="button" data-testid="rank-rejoin" :class="buttonClass('secondary')" @click="$emit('rejoin')">{{ rejoinText }}</button>
    </div>
  </div>
</template>
