<script setup lang="ts">
import { readConsent, subscribeConsent, writeConsent } from "@/lib/account/leaderboard-consent";
import { deleteGuest, revokeGuest } from "@/lib/account/me-store";

/**
 * 我的紀錄頁最下面的「訪客」區塊（精準停車設計稿第 35 張，T11、T15）。
 * - 有訪客：刪除訪客紀錄。確認視窗焦點先在「取消」；成功後伺服器的訪客和紀錄、cookie、這台裝置的紀錄都清掉，
 *   其他分頁收到登出記號；失敗時顯示「沒有成功，等一下再試一次」，本機不清
 * - 歐盟地區另外有「上全站排行」開關：關掉等於刪除訪客紀錄（還沒有訪客時只記下選擇）
 * 完成通知用函式 props（刪除後這個元件可能先被卸載，emit 會被忽略）。
 */
const { guestId, nick, consentRequired, onDeleted } = defineProps<{
  guestId: string | null;
  nick: string | null;
  consentRequired: boolean;
  onDeleted: () => void;
}>();

const consent = useExternalStore(subscribeConsent, readConsent, null);
const confirming = ref(false);
/** 打開確認視窗時的訪客：之後身分換了（例如另一個分頁刪掉又建立了新的訪客）就關掉視窗，不改成刪除新的那一個 */
const target = ref<{ id: string; nick: string } | null>(null);
watch(
  () => guestId,
  (id) => {
    if (target.value && target.value.id !== id) {
      confirming.value = false;
      target.value = null;
    }
  },
);
function openConfirm() {
  if (!guestId || nick === null) return;
  target.value = { id: guestId, nick };
  confirming.value = true;
}
const busy = ref(false);
const failed = ref(false);
const cancelButton = useTemplateRef<HTMLButtonElement>("cancel");
/** 開關是「開」：選了上榜，或還沒決定但已經有訪客 */
const on = computed(() => consent.value === "yes" || (consent.value === null && nick !== null));

watch(confirming, async (value) => {
  if (!value) return;
  await nextTick();
  cancelButton.value?.focus();
});

async function remove(id: string): Promise<boolean> {
  busy.value = true;
  failed.value = false;
  const ok = await deleteGuest(id);
  busy.value = false;
  if (!ok) failed.value = true;
  return ok;
}

async function confirmDelete() {
  if (!target.value || !(await remove(target.value.id))) return;
  confirming.value = false;
  if (consentRequired) writeConsent("no");
  onDeleted();
}

/**
 * 關掉：先記下「不要」（之後所有分頁都不再送，正在建立訪客的分頁收到回應時會撤銷），再刪掉訪客。
 * 這一頁還不知道有訪客時也請伺服器刪一次：另一個分頁可能剛建立好（docs/dev/sync-checklist.md 第 7 節）。
 */
async function toggle() {
  if (!on.value) {
    writeConsent("yes");
    return;
  }
  writeConsent("no");
  if (guestId) {
    if (await remove(guestId)) onDeleted();
    return;
  }
  busy.value = true;
  await revokeGuest();
  busy.value = false;
}

</script>

<template>
  <section aria-labelledby="guest-actions" class="mt-[30px] border-t border-line pt-5" data-testid="guest-actions">
    <h2 id="guest-actions" class="mb-2.5 text-lg font-black">訪客</h2>

    <p v-if="consentRequired" class="mb-2.5 flex flex-wrap items-center gap-3">
      <span id="consent-label" class="font-extrabold">上全站排行</span>
      <ToggleSwitch :on="on" on-text="開" off-text="關" labelledby="consent-label" :disabled="busy" data-testid="consent-switch" @toggle="toggle" />
      <span class="text-caption text-dim">{{ nick !== null ? "關掉等於刪除訪客紀錄" : "打開後，下一局的成績會用訪客暱稱上榜" }}</span>
    </p>

    <template v-if="nick !== null">
      <ConfirmBox v-if="confirming" title-id="guest-delete-title" text-id="guest-delete-text" title="刪除訪客紀錄？">
        <p>「<strong>{{ target?.nick ?? nick }}</strong>」會從排行榜移除，紀錄全部刪掉，<strong>無法復原</strong>。</p>
        <template #actions>
          <button type="button" :disabled="busy" data-testid="guest-delete-confirm" :class="buttonClass('danger')" @click="confirmDelete">確定刪除</button>
          <button
            ref="cancel"
            type="button"
            :disabled="busy"
            :class="buttonClass('outline')"
            @click="
              confirming = false;
              failed = false;
            "
          >
            取消
          </button>
        </template>
      </ConfirmBox>
      <div v-else>
        <button type="button" :disabled="busy" data-testid="guest-delete" :class="buttonClass('dangerOutline')" @click="openConfirm">刪除訪客紀錄</button>
      </div>
      <p v-if="!confirming" class="mt-2.5 text-caption text-dim">會從排行榜移除，這台裝置上的紀錄也會清掉，無法復原。之後再玩會是新的訪客。</p>
    </template>

    <p v-if="failed" role="alert" class="mt-3 flex items-center gap-1.5 text-sm font-extrabold text-action">
      <Icon name="alert" :size="18" />沒有成功，等一下再試一次。
    </p>
  </section>
</template>
