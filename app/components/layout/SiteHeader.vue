<script setup lang="ts">
import { localePath } from "@/lib/i18n/locales";

const locale = useLocale();
const dict = useDictionary();
</script>

<template>
  <header class="sticky top-0 z-40 border-b border-line bg-header">
    <div class="relative mx-auto flex h-[66px] max-w-[1280px] items-center gap-2 px-3.5 md:h-[76px] md:gap-5 md:px-8">
      <NuxtLink
        :to="localePath(locale, '/')"
        class="flex min-h-11 min-w-0 items-center gap-[7px] whitespace-nowrap text-xl font-black tracking-[.01em] text-ink md:gap-[9px] md:text-[23px]"
      >
        <BrandMark :size="30" class="md:hidden" />
        <BrandMark class="hidden md:grid" />
        <span class="truncate">{{ dict.brand }}</span>
      </NuxtLink>
      <HeaderNav />
    </div>
  </header>
</template>
