<script setup lang="ts">
import { FLAGS } from "@/lib/flags";
import { t } from "@/lib/i18n/zh-TW";

usePageMeta({ title: "我的紀錄", description: "每款遊戲的最佳紀錄。", noindex: true });
</script>

<template>
  <Container class="pb-7 pt-[18px] md:pb-10 md:pt-[26px]">
    <PageHeading title="我的紀錄" lead="每款遊戲的最佳紀錄都在這裡。" />

    <!-- 登入開關打開時，「只存在這台裝置」的提示併進帳號卡（MeAccount.vue） -->
    <MeAccount v-if="FLAGS.login" :labels="t.account">
      <RecordPanels />
    </MeAccount>
    <template v-else>
      <Banner tone="info" class="mt-5" data-testid="device-only-note">這些紀錄只存在這台裝置的瀏覽器裡，不會同步到其他裝置。清除瀏覽器資料後會消失。</Banner>
      <RecordPanels />
    </template>

    <div class="mt-6">
      <AppButton to="/#games">{{ t.actions.gamesArea }}</AppButton>
    </div>
  </Container>
</template>
