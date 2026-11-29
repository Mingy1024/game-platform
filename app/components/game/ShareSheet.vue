<script setup lang="ts">
import type { Dictionary } from "@/lib/i18n/dictionaries";

type ShareLabels = Dictionary["preciseStop"]["share"];
type Card = { status: "loading" } | { status: "ready"; url: string; file: File } | { status: "error" };

/**
 * 分享成績（四款遊戲共用）。成績圖由伺服器依成績代碼產生（和社群預覽圖是同一張），
 * 手機優先用系統分享選單帶出圖片、文字和連結；電腦提供各平台的分享按鈕。
 */
const props = defineProps<{
  /** 分享面板的按鈕文字（四款共用精準停車那一組翻譯） */
  labels: ShareLabels;
  /** 「重試」 */
  retryLabel: string;
  /** 成績連結（站內路徑，例如 /games/precise-stop/r/xxxx）；成績圖在它後面加 /card */
  path: string;
  /** 系統分享與社群貼文的文字 */
  shareText: string;
  /** 成績圖的替代文字 */
  cardAlt: string;
  /** 下載與系統分享時的檔名（不含副檔名） */
  fileName: string;
  /** 外框要帶的屬性：精準停車等用 data-no-brake，和尚用 data-ui（點面板時不算遊戲操作） */
  guard?: "data-no-brake" | "data-ui";
}>();
const emit = defineEmits<{ close: [] }>();

const card = shallowRef<Card>({ status: "loading" });
const attempt = ref(0);
const copied = ref(false);
const wide = useMediaQuery("(min-width: 768px)");
const canShareFiles = ref(false);
const closeButton = useTemplateRef<HTMLButtonElement>("close");

const path = computed(() => props.path);

const shareText = computed(() => props.shareText);

function onKeyDown(event: KeyboardEvent) {
  if (event.key === "Escape") {
    event.stopPropagation();
    emit("close");
  }
}
onMounted(() => {
  closeButton.value?.focus();
  window.addEventListener("keydown", onKeyDown, true);
});
onBeforeUnmount(() => window.removeEventListener("keydown", onKeyDown, true));

// 換了成績或按了重試，在新的圖回來之前都算載入中
watch(
  [path, attempt],
  ([target], _, onCleanup) => {
    let cancelled = false;
    let objectUrl: string | null = null;
    card.value = { status: "loading" };
    onCleanup(() => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    });
    fetch(`${target}/card`)
      .then((response) => {
        if (!response.ok) throw new Error(String(response.status));
        return response.blob();
      })
      .then((blob) => {
        if (cancelled) return;
        const file = new File([blob], `${props.fileName}.png`, { type: "image/png" });
        objectUrl = URL.createObjectURL(blob);
        card.value = { status: "ready", url: objectUrl, file };
        try {
          canShareFiles.value =
            typeof navigator.share === "function" && typeof navigator.canShare === "function" && navigator.canShare({ files: [file] });
        } catch {
          canShareFiles.value = false;
        }
      })
      .catch(() => {
        if (!cancelled) card.value = { status: "error" };
      });
  },
  { immediate: true },
);

const absoluteUrl = () => new URL(path.value, window.location.origin).toString();

async function shareNative() {
  const current = card.value;
  if (current.status !== "ready") return;
  try {
    await navigator.share({ files: [current.file], text: shareText.value, url: absoluteUrl() });
  } catch {
    // 使用者取消分享不算錯誤
  }
}

async function copyLink() {
  try {
    await navigator.clipboard.writeText(absoluteUrl());
    copied.value = true;
    window.setTimeout(() => (copied.value = false), 2000);
  } catch {
    copied.value = false;
  }
}

function openShare(target: "line" | "facebook" | "x") {
  const url = encodeURIComponent(absoluteUrl());
  const message = encodeURIComponent(shareText.value);
  const href = {
    line: `https://social-plugins.line.me/lineit/share?url=${url}&text=${message}`,
    facebook: `https://www.facebook.com/sharer/sharer.php?u=${url}`,
    x: `https://twitter.com/intent/tweet?text=${message}&url=${url}`,
  }[target];
  window.open(href, "_blank", "noopener,noreferrer,width=640,height=640");
}

const showSocial = computed(() => wide.value || !canShareFiles.value);
const outline =
  "flex min-h-12 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-2xl border-2 border-line bg-card px-2 text-center text-[15px] leading-tight font-extrabold text-ink disabled:cursor-not-allowed disabled:opacity-50";
const social = "flex min-h-13 w-full cursor-pointer items-center gap-3 rounded-2xl px-4 text-left text-[17px] font-black text-on-action";
</script>

<template>
  <div class="absolute inset-0 z-10 flex items-end justify-center text-left md:items-center" v-bind="{ [guard ?? 'data-no-brake']: '' }">
    <div class="absolute inset-0 bg-stage/75" aria-hidden="true" @click="emit('close')" />
    <div
      role="dialog"
      aria-modal="true"
      :aria-label="labels.title"
      data-testid="share-panel"
      class="ps-sheet relative flex max-h-full w-full flex-col gap-3 overflow-auto rounded-t-[22px] border border-line bg-card px-5 pb-5 pt-2 text-ink shadow-[0_18px_50px_var(--shadow-strong)] md:w-[780px] md:max-w-[calc(100vw-3rem)] md:flex-row md:gap-7 md:rounded-[22px] md:p-7"
    >
      <div class="flex items-center justify-between md:hidden">
        <h2 class="text-xl font-black">{{ labels.title }}</h2>
        <button
          type="button"
          :aria-label="labels.close"
          class="flex size-11 cursor-pointer items-center justify-center rounded-full text-dim"
          @click="emit('close')"
        >
          <Icon name="close" :size="22" />
        </button>
      </div>

      <div
        class="mx-auto aspect-[1200/630] w-full max-w-[360px] shrink-0 self-start overflow-hidden rounded-[14px] bg-panel md:mx-0 md:w-[380px] md:max-w-none"
      >
        <!-- 成績圖是即時產生的，不另外轉檔 -->
        <img
          v-if="card.status === 'ready'"
          :src="card.url"
          :alt="cardAlt"
          class="size-full object-cover"
          data-testid="share-card"
        >
        <div v-else-if="card.status === 'loading'" class="flex size-full flex-col items-center justify-center gap-2 text-dim" role="status">
          <span class="ps-spinner size-8 rounded-full border-4 border-line border-t-action" />
          <span class="px-3 text-center text-sm">{{ labels.preparing }}</span>
        </div>
        <div v-else class="flex size-full flex-col items-center justify-center gap-3 p-3 text-center text-ink" role="alert">
          <span class="text-sm">{{ labels.failed }}</span>
          <button type="button" :class="buttonClass('primary')" @click="attempt++">
            {{ retryLabel }}
          </button>
        </div>
      </div>

      <div class="flex min-w-0 flex-1 flex-col gap-2.5">
        <div class="hidden items-center justify-between md:flex">
          <h2 class="text-xl font-black">{{ labels.title }}</h2>
          <button
            ref="close"
            type="button"
            class="min-h-11 cursor-pointer rounded-lg border border-line px-3 text-sm text-dim"
            @click="emit('close')"
          >
            {{ labels.escClose }}
          </button>
        </div>

        <button
          v-if="canShareFiles"
          type="button"
          :disabled="card.status !== 'ready'"
          data-testid="share-native"
          class="press flex min-h-14 cursor-pointer items-center justify-center gap-2 rounded-2xl bg-action text-lg font-black text-on-action shadow-[0_4px_0_var(--action-deep)] disabled:opacity-50"
          @click="shareNative"
        >
          <Icon name="share" :size="20" />
          {{ labels.shareTo }}
        </button>

        <template v-if="showSocial">
          <button type="button" :class="`${social} bg-[var(--brand-line)]`" data-testid="share-line" @click="openShare('line')">
            <span class="flex size-8 items-center justify-center rounded-lg bg-on-action/20 text-[11px]">LINE</span>
            {{ labels.line }}
          </button>
          <button type="button" :class="`${social} bg-[var(--brand-facebook)]`" data-testid="share-facebook" @click="openShare('facebook')">
            <span class="flex size-8 items-center justify-center rounded-lg bg-on-action/20 text-sm">f</span>
            {{ labels.facebook }}
          </button>
          <button type="button" :class="`${social} bg-[var(--brand-x)]`" data-testid="share-x" @click="openShare('x')">
            <span class="flex size-8 items-center justify-center rounded-lg bg-on-action/20 text-sm">X</span>
            {{ labels.x }}
          </button>
        </template>

        <div class="flex gap-2.5">
          <a v-if="card.status === 'ready'" :href="card.url" :download="`${fileName}.png`" :class="outline" data-testid="share-download">
            <Icon name="download" :size="18" />
            {{ wide ? labels.download : labels.save }}
          </a>
          <button v-else type="button" disabled :class="outline">
            <Icon name="download" :size="18" />
            {{ wide ? labels.download : labels.save }}
          </button>
          <button type="button" :class="outline" data-testid="share-copy" @click="copyLink">
            <Icon :name="copied ? 'check' : 'link'" :size="18" />
            <span aria-live="polite">{{ copied ? labels.copied : labels.copy }}</span>
          </button>
        </div>

        <p v-if="showSocial" class="mt-auto text-micro text-dim">{{ labels.instagramNote }}</p>
      </div>
    </div>
  </div>
</template>
