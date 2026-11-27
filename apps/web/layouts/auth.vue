<script setup lang="ts">
import { Moon, Sun, Volume2, VolumeX } from 'lucide-vue-next';

const { resolvedTheme, toggleTwoState } = useTheme();
const { soundEnabled, toggleSound } = useSoundEffects();
</script>

<template>
  <div class="min-h-dvh bg-canvas text-ink">
    <a
      href="#main-content"
      class="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-xl focus:bg-brand focus:px-4 focus:py-2 focus:text-sm focus:font-bold focus:text-brand-ink"
    >
      Skip to main content
    </a>

    <header class="border-b-2 border-line bg-surface">
      <div class="mx-auto flex max-w-5xl items-center justify-between gap-2 px-4 py-3 sm:px-6">
        <NuxtLink to="/login" class="inline-flex items-center gap-3 rounded-xl py-1 text-ink">
          <img src="/favicon.svg" alt="" width="32" height="32" class="h-8 w-8 rounded-lg">
          <span class="font-display text-xl font-bold tracking-tight">Restudy</span>
          <span class="hidden rounded-md border border-line bg-recessed px-2 py-0.5 font-mono text-[11px] font-semibold text-muted sm:inline-block">
            LABTEK V CLUBS
          </span>
        </NuxtLink>

        <div class="flex items-center gap-2">
          <button
            type="button"
            class="btn-tactile btn-surface min-h-[44px] min-w-[44px] px-3 py-2 text-xs"
            :aria-pressed="soundEnabled"
            :aria-label="soundEnabled ? 'Mute sound effects' : 'Enable sound effects'"
            @click="toggleSound"
          >
            <Volume2 v-if="soundEnabled" class="h-4 w-4" aria-hidden="true" />
            <VolumeX v-else class="h-4 w-4" aria-hidden="true" />
            <span class="hidden sm:inline">{{ soundEnabled ? 'SFX On' : 'SFX Off' }}</span>
          </button>

          <button
            type="button"
            class="btn-tactile btn-surface px-3.5 py-2 text-xs"
            :aria-label="resolvedTheme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'"
            @click="toggleTwoState"
          >
            <Sun v-if="resolvedTheme === 'dark'" class="h-4 w-4" aria-hidden="true" />
            <Moon v-else class="h-4 w-4" aria-hidden="true" />
            <span>{{ resolvedTheme === 'dark' ? 'Light' : 'Dark' }}</span>
          </button>
        </div>
      </div>
    </header>

    <main id="main-content" class="mx-auto max-w-5xl px-4 py-6 sm:px-6 sm:py-10">
      <slot />
    </main>
  </div>
</template>
