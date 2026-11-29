<script setup lang="ts">
import { FLAGS } from "@/lib/flags";

/** 這幾頁目前只有繁體中文 */
const links = [
  { href: "/about", key: "about" },
  { href: "/privacy", key: "privacy" },
  { href: "/terms", key: "terms" },
  { href: "/contact", key: "contact" },
] as const;

const dict = useDictionary();
const note = computed(() =>
  FLAGS.login ? (FLAGS.leaderboard ? dict.value.footer.deviceNoteGuest : dict.value.footer.deviceNoteLoggedOut) : dict.value.footer.deviceNote,
);
</script>

<template>
  <Container>
    <footer
      class="mt-9 flex flex-wrap items-start justify-between gap-4 border-t border-line pb-10 pt-[22px] text-caption text-dim max-md:pb-7"
    >
      <div>
        <p class="text-[15px] font-black text-ink">{{ dict.brand }}</p>
        <p>{{ dict.tagline }}</p>
        <p>{{ note }}</p>
      </div>
      <nav :aria-label="dict.footer.label">
        <ul class="flex flex-wrap gap-x-4 gap-y-1">
          <li v-for="link in links" :key="link.href">
            <NuxtLink :to="link.href" class="inline-flex min-h-11 min-w-11 items-center justify-center hover:text-hl hover:underline">
              {{ dict.footer[link.key] }}
            </NuxtLink>
          </li>
        </ul>
      </nav>
    </footer>
  </Container>
</template>
