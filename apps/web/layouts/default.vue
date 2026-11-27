<script setup lang="ts">
import { UserRole } from '@restudy/shared';
import {
  Calendar,
  Compass,
  LayoutGrid,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  PlusCircle,
  ShieldCheck,
  Sun,
  UserCircle,
  Volume2,
  VolumeX,
} from 'lucide-vue-next';

const route = useRoute();
const router = useRouter();
const auth = useAuthStore();
const { resolvedTheme, toggleTwoState } = useTheme();
const { soundEnabled, toggleSound, playTap } = useSoundEffects();
const { openOnboardingModal, maybeAutoOpenForUser } = useOnboardingModal();
const sidebarCollapsed = ref(false);

interface NavItem {
  to: string;
  label: string;
  mobileLabel: string;
}

const navItems = computed<NavItem[]>(() => {
  const base: NavItem[] = [
    { to: '/', label: 'Explore Clubs', mobileLabel: 'Explore' },
    { to: '/rooms', label: '8-Pod Board', mobileLabel: 'Pods' },
    { to: '/host', label: 'Host Meet', mobileLabel: 'Host' },
    { to: '/my-meets', label: 'My Meets', mobileLabel: 'My Meets' },
    { to: '/profile', label: 'Profile', mobileLabel: 'Profile' },
  ];
  if (auth.isStaff) {
    base.push({ to: '/admin', label: 'Staff Admin', mobileLabel: 'Admin' });
  }
  return base;
});

function syncOnboardingModalTrigger(): void {
  if (!import.meta.client || !auth.isAuthenticated) {
    return;
  }

  if (route.query.onboarding === '1') {
    openOnboardingModal('manual');
    const nextQuery = { ...route.query };
    delete nextQuery.onboarding;
    void router.replace({ path: route.path, query: nextQuery });
    return;
  }

  if (auth.user?.needsOnboarding) {
    maybeAutoOpenForUser(auth.user);
  }
}

onMounted(() => {
  syncOnboardingModalTrigger();
});

watch(
  () => [auth.user?.id, auth.user?.needsOnboarding, route.query.onboarding],
  () => {
    syncOnboardingModalTrigger();
  },
);

function isCurrentPath(target: string): boolean {
  if (target === '/') {
    return route.path === '/' || route.path.startsWith('/meets');
  }
  return route.path === target || route.path.startsWith(`${target}/`);
}

const shieldPercent = computed(() => {
  const score = auth.user?.reliabilityScore ?? 100;
  return Math.max(0, Math.min(100, score));
});

const roleBadgeLabel = computed(() => {
  switch (auth.user?.role) {
    case UserRole.CLUB_LEADER:
      return 'Club Captain';
    case UserRole.PEER_MENTOR:
      return 'Peer Mentor';
    case UserRole.CAMPUS_STAFF:
      return 'Venue Admin';
    default:
      return 'Study Member';
  }
});
</script>

<template>
  <div class="min-h-dvh bg-canvas text-ink md:flex">
    <a
      href="#main-content"
      class="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-xl focus:bg-brand focus:px-4 focus:py-2 focus:text-sm focus:font-bold focus:text-brand-ink"
    >
      Skip to main content
    </a>

    <!-- Desktop collapsible sidebar -->
    <aside
      class="hidden border-r-2 border-line bg-surface md:flex md:shrink-0 md:flex-col md:justify-between"
      :class="sidebarCollapsed ? 'md:w-20' : 'md:w-64'"
    >
      <div class="space-y-5 p-4">
        <div class="flex items-center justify-between gap-2">
          <NuxtLink
            to="/"
            aria-label="Restudy Home"
            class="inline-flex min-h-[44px] items-center gap-2.5 rounded-xl px-1 py-1 text-ink"
          >
            <img src="/favicon.svg" alt="" width="32" height="32" class="h-8 w-8 shrink-0 rounded-lg">
            <span class="font-display text-xl font-bold tracking-tight" :class="sidebarCollapsed ? 'sr-only' : ''">
              Restudy
            </span>
          </NuxtLink>

          <button
            type="button"
            class="inline-flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl border-2 border-line bg-recessed px-2 py-2 text-ink hover:border-control"
            :aria-expanded="!sidebarCollapsed"
            :aria-label="sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'"
            @click="sidebarCollapsed = !sidebarCollapsed"
          >
            <PanelLeftOpen v-if="sidebarCollapsed" class="h-4 w-4" aria-hidden="true" />
            <PanelLeftClose v-else class="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <nav aria-label="Primary" class="space-y-1">
          <ul class="space-y-2">
            <li v-for="item in navItems" :key="item.to">
              <NuxtLink
                :to="item.to"
                :aria-current="isCurrentPath(item.to) ? 'page' : undefined"
                class="flex min-h-[44px] items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-semibold transition-all"
                :class="
                  isCurrentPath(item.to)
                    ? 'nav-link-item'
                    : 'nav-link-item text-muted hover:bg-recessed hover:text-ink'
                "
                @click="playTap"
              >
                <Compass v-if="item.to === '/'" class="h-4 w-4 shrink-0" aria-hidden="true" />
                <LayoutGrid v-else-if="item.to === '/rooms'" class="h-4 w-4 shrink-0" aria-hidden="true" />
                <PlusCircle v-else-if="item.to === '/host'" class="h-4 w-4 shrink-0" aria-hidden="true" />
                <Calendar v-else-if="item.to === '/my-meets'" class="h-4 w-4 shrink-0" aria-hidden="true" />
                <UserCircle v-else-if="item.to === '/profile'" class="h-4 w-4 shrink-0" aria-hidden="true" />
                <ShieldCheck v-else class="h-4 w-4 shrink-0" aria-hidden="true" />
                <span class="truncate font-display" :class="sidebarCollapsed ? 'sr-only' : ''">
                  {{ item.label }}
                </span>
              </NuxtLink>
            </li>
          </ul>
        </nav>
      </div>

      <div class="space-y-2.5 border-t-2 border-line p-4">
        <button
          type="button"
          class="btn-tactile btn-surface w-full justify-start px-3 py-2 text-xs"
          :aria-pressed="soundEnabled"
          :aria-label="sidebarCollapsed ? (soundEnabled ? 'Mute sound effects' : 'Enable sound effects') : undefined"
          @click="toggleSound"
        >
          <Volume2 v-if="soundEnabled" class="h-4 w-4 shrink-0" aria-hidden="true" />
          <VolumeX v-else class="h-4 w-4 shrink-0" aria-hidden="true" />
          <span :class="sidebarCollapsed ? 'sr-only' : ''">
            {{ soundEnabled ? 'SFX On' : 'SFX Off' }}
          </span>
        </button>

        <button
          type="button"
          class="btn-tactile btn-surface w-full justify-start px-3 py-2 text-xs"
          :aria-label="sidebarCollapsed ? (resolvedTheme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode') : undefined"
          @click="toggleTwoState"
        >
          <Sun v-if="resolvedTheme === 'dark'" class="h-4 w-4 shrink-0" aria-hidden="true" />
          <Moon v-else class="h-4 w-4 shrink-0" aria-hidden="true" />
          <span :class="sidebarCollapsed ? 'sr-only' : ''">
            {{ resolvedTheme === 'dark' ? 'Light mode' : 'Dark mode' }}
          </span>
        </button>

        <NuxtLink
          v-if="auth.user"
          to="/profile"
          :aria-label="sidebarCollapsed ? `Profile for ${auth.user.fullName}` : undefined"
          class="block rounded-xl border-2 border-line bg-recessed p-2.5 text-xs text-ink hover:border-control"
        >
          <div class="flex items-center gap-2.5">
            <span
              class="inline-flex min-h-[34px] min-w-[34px] shrink-0 items-center justify-center rounded-lg border-2 border-brand bg-brand font-mono text-xs font-bold text-brand-ink"
              aria-hidden="true"
            >
              {{ auth.userInitials }}
            </span>
            <div class="min-w-0 flex-1" :class="sidebarCollapsed ? 'sr-only' : ''">
              <p class="truncate font-semibold text-ink">{{ auth.user.fullName }}</p>
              <p class="truncate font-mono text-[11px] text-muted">
                {{ roleBadgeLabel }} · {{ auth.user.reliabilityScore }}/100
              </p>
            </div>
          </div>
          <div v-if="!sidebarCollapsed" class="quest-meter mt-2">
            <div class="quest-meter-fill quest-meter-fill-mint" :style="{ width: `${shieldPercent}%` }" />
          </div>
        </NuxtLink>
      </div>
    </aside>

    <!-- Mobile header + main viewport -->
    <div class="flex min-w-0 flex-1 flex-col">
      <header class="border-b-2 border-line bg-surface md:hidden">
        <div class="flex items-center justify-between gap-2 px-4 py-2.5">
          <NuxtLink to="/" class="inline-flex min-h-[44px] items-center gap-2.5 text-ink">
            <img src="/favicon.svg" alt="" width="28" height="28" class="h-7 w-7 rounded-md">
            <span class="font-display text-lg font-bold tracking-tight">Restudy</span>
          </NuxtLink>

          <div class="flex items-center gap-2">
            <span
              v-if="auth.user"
              class="rounded-lg border-2 border-line bg-recessed px-2.5 py-1 font-mono text-xs font-semibold text-ink"
            >
              {{ auth.user.reliabilityScore }} pts
            </span>
            <button
              type="button"
              class="btn-tactile btn-surface min-h-[44px] min-w-[44px] px-2.5 py-2"
              :aria-pressed="soundEnabled"
              :aria-label="soundEnabled ? 'Mute sound effects' : 'Enable sound effects'"
              @click="toggleSound"
            >
              <Volume2 v-if="soundEnabled" class="h-4 w-4" aria-hidden="true" />
              <VolumeX v-else class="h-4 w-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              class="btn-tactile btn-surface min-h-[44px] min-w-[44px] px-2.5 py-2"
              :aria-label="resolvedTheme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'"
              @click="toggleTwoState"
            >
              <Sun v-if="resolvedTheme === 'dark'" class="h-4 w-4" aria-hidden="true" />
              <Moon v-else class="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      </header>

      <main
        id="main-content"
        class="mx-auto w-full max-w-6xl flex-1 px-4 py-5 pb-28 sm:px-6 md:py-8 md:pb-12"
      >
        <slot />
      </main>
    </div>

    <!-- Mobile bottom navigation dock -->
    <nav
      aria-label="Primary mobile"
      class="mobile-bottom-nav fixed inset-x-0 bottom-0 z-30 border-t-2 border-line bg-surface md:hidden"
    >
      <ul class="mx-auto grid max-w-lg grid-cols-5 gap-1.5 px-1 pt-1.5">
        <li v-for="item in navItems.slice(0, 5)" :key="item.to">
          <NuxtLink
            :to="item.to"
            :aria-current="isCurrentPath(item.to) ? 'page' : undefined"
            class="flex min-h-[48px] flex-col items-center justify-center gap-0.5 rounded-xl px-1 py-1.5 text-[11px] font-semibold"
            :class="
              isCurrentPath(item.to)
                ? 'nav-link-item'
                : 'nav-link-item text-muted'
            "
            @click="playTap"
          >
            <Compass v-if="item.to === '/'" class="h-4 w-4 shrink-0" aria-hidden="true" />
            <LayoutGrid v-else-if="item.to === '/rooms'" class="h-4 w-4 shrink-0" aria-hidden="true" />
            <PlusCircle v-else-if="item.to === '/host'" class="h-4 w-4 shrink-0" aria-hidden="true" />
            <Calendar v-else-if="item.to === '/my-meets'" class="h-4 w-4 shrink-0" aria-hidden="true" />
            <UserCircle v-else class="h-4 w-4 shrink-0" aria-hidden="true" />
            <span class="truncate font-display">{{ item.mobileLabel }}</span>
          </NuxtLink>
        </li>
      </ul>
    </nav>

    <OnboardingClubsModal />
  </div>
</template>
