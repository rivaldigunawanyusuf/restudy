<script setup lang="ts">
import {
  type CourseWithTopics,
  type PushStatusResponse,
  UserRole,
  type UserStatsResponse,
} from '@restudy/shared';
import { Award, Bell, BellOff, ShieldCheck, Volume2, VolumeX } from 'lucide-vue-next';
import { extractApiErrorMessage, useApi } from '~/composables/useApi';
import type { ThemePreference } from '~/composables/useTheme';

useHead({
  title: 'Profile, Kudos & Reliability · Restudy',
});

const auth = useAuthStore();
const { request } = useApi();
const { preference, systemDark, setPreference } = useTheme();
const { soundEnabled, setSoundEnabled, playTap } = useSoundEffects();
const { openOnboardingModal, clubsUpdatedTick } = useOnboardingModal();

const stats = ref<UserStatsResponse | null>(null);
const courses = ref<CourseWithTopics[]>([]);
const pushStatus = ref<PushStatusResponse | null>(null);
const pushBusy = ref(false);
const pushFeedback = ref<string | null>(null);
const loading = ref(true);
const errorMessage = ref<string | null>(null);
const signingOut = ref(false);

const enrolledCourseList = computed(() => {
  const enrolledSet = new Set(auth.user?.enrolledCourseIds ?? []);
  return courses.value.filter((c: CourseWithTopics) => enrolledSet.has(c.id));
});

const shieldPercent = computed(() => {
  const score = stats.value?.reliabilityScore ?? 100;
  return Math.max(0, Math.min(100, score));
});

const roleLabel = computed(() => {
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

const themeOptions = computed<Array<{ value: ThemePreference; label: string; hint: string }>>(() => [
  {
    value: 'system',
    label: `System (${systemDark.value ? 'Currently dark' : 'Currently light'})`,
    hint: 'Follows your device appearance setting.',
  },
  {
    value: 'light',
    label: 'Light (Warm Cream)',
    hint: 'Bright notebook surface with Electric Cobalt contrast.',
  },
  {
    value: 'dark',
    label: 'Dark (Midnight Arcade)',
    hint: 'Low-glare evening study surface.',
  },
]);

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const buffer = new ArrayBuffer(rawData.length);
  const outputArray = new Uint8Array(buffer);
  for (let i = 0; i < rawData.length; i += 1) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

async function enableWebPush(): Promise<void> {
  if (!import.meta.client) return;
  pushBusy.value = true;
  pushFeedback.value = null;
  try {
    if (!('Notification' in window) || !('serviceWorker' in navigator) || !('PushManager' in window)) {
      pushFeedback.value = 'This browser does not support Web Push subscriptions.';
      return;
    }

    const permission = await Notification.requestPermission();
    if (permission !== 'granted') {
      pushFeedback.value = 'Notification permission was denied. Allow notifications in browser settings.';
      return;
    }

    const registration = await navigator.serviceWorker.register('/push-sw.js');
    await navigator.serviceWorker.ready;

    let subscription = await registration.pushManager.getSubscription();
    if (!subscription) {
      const keyRes = await request<{ publicKey: string }>('/push/vapid-public-key');
      subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(keyRes.publicKey),
      });
    }

    const json = subscription.toJSON();
    const p256dh = json.keys?.p256dh ?? '';
    const authKey = json.keys?.auth ?? '';
    if (!json.endpoint || !p256dh || !authKey) {
      throw new Error('Browser returned an incomplete push subscription key payload.');
    }

    pushStatus.value = await request<PushStatusResponse>('/push/subscribe', {
      method: 'POST',
      body: {
        endpoint: json.endpoint,
        keys: { p256dh, auth: authKey },
      },
    });
    pushFeedback.value = 'Web Push alerts active on this browser.';
  } catch (err: unknown) {
    pushFeedback.value = extractApiErrorMessage(
      err,
      err instanceof Error ? err.message : 'Unable to register browser Web Push.',
    );
  } finally {
    pushBusy.value = false;
  }
}

async function disableWebPush(): Promise<void> {
  if (!import.meta.client) return;
  pushBusy.value = true;
  pushFeedback.value = null;
  try {
    let endpoint: string | undefined;
    if ('serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.getRegistration('/push-sw.js');
      const existing = await reg?.pushManager.getSubscription();
      if (existing) {
        endpoint = existing.endpoint;
        await existing.unsubscribe().catch(() => undefined);
      }
    }
    pushStatus.value = await request<PushStatusResponse>('/push/subscribe', {
      method: 'DELETE',
      body: endpoint ? { endpoint } : {},
    });
    pushFeedback.value = 'Web Push notifications disabled for this account.';
  } catch (err: unknown) {
    pushFeedback.value = extractApiErrorMessage(err, 'Unable to unsubscribe Web Push.');
  } finally {
    pushBusy.value = false;
  }
}

async function loadProfile(): Promise<void> {
  loading.value = true;
  errorMessage.value = null;
  try {
    const [userStats, courseList, pushState] = await Promise.all([
      request<UserStatsResponse>('/users/me/stats'),
      request<CourseWithTopics[]>('/courses'),
      request<PushStatusResponse>('/push/status'),
    ]);
    stats.value = userStats;
    courses.value = courseList;
    pushStatus.value = pushState;
  } catch (err: unknown) {
    errorMessage.value = extractApiErrorMessage(err, 'Unable to load profile statistics.');
  } finally {
    loading.value = false;
  }
}

async function handleSignOut(): Promise<void> {
  signingOut.value = true;
  try {
    await auth.logout();
    await navigateTo('/login');
  } finally {
    signingOut.value = false;
  }
}

function handleOpenClubs(): void {
  playTap();
  openOnboardingModal('manual');
}

watch(clubsUpdatedTick, () => {
  void loadProfile();
});

onMounted(() => {
  void loadProfile();
});
</script>

<template>
  <div class="mx-auto max-w-3xl space-y-6">
    <header class="quest-card flex flex-wrap items-center justify-between gap-4 p-5">
      <div class="flex items-center gap-3.5">
        <span
          class="inline-flex min-h-[52px] min-w-[52px] shrink-0 items-center justify-center rounded-2xl border-2 border-brand bg-brand font-mono text-base font-bold text-brand-ink"
          aria-hidden="true"
        >
          {{ auth.userInitials }}
        </span>
        <div>
          <div class="flex flex-wrap items-center gap-2">
            <h1 class="heading-page text-ink">
              {{ auth.user?.fullName ?? 'Campus Profile' }}
            </h1>
            <span class="rounded-lg border-2 border-[var(--accent-edge)] bg-[var(--accent-primary)] px-2.5 py-0.5 font-mono text-xs font-bold text-[var(--accent-primary-ink)]">
              {{ roleLabel }}
            </span>
          </div>
          <p class="font-mono text-xs text-muted">
            {{ auth.user?.nim }} · {{ auth.user?.email }}
          </p>
        </div>
      </div>

      <button
        type="button"
        :disabled="signingOut"
        class="btn-tactile btn-surface px-4 py-2 text-xs"
        @click="handleSignOut"
      >
        {{ signingOut ? 'Signing out...' : 'Sign Out' }}
      </button>
    </header>

    <div v-if="loading" class="quest-card p-6 text-sm text-muted">
      Loading reliability shield, Peer Kudos, and club memberships...
    </div>

    <div
      v-else-if="errorMessage"
      role="alert"
      class="quest-card flex flex-wrap items-center justify-between gap-3 border-[var(--status-occupied-border)] bg-[var(--status-occupied-bg)] p-6 text-sm text-[var(--status-occupied-ink)]"
    >
      <span>{{ errorMessage }}</span>
      <button type="button" class="btn-tactile btn-surface px-4 py-2 text-xs" @click="loadProfile">
        Retry
      </button>
    </div>

    <template v-else-if="stats">
      <!-- Reliability Shield -->
      <section aria-labelledby="reliability-heading" class="quest-card space-y-4 p-5">
        <div class="flex flex-wrap items-baseline justify-between gap-2">
          <div class="flex items-center gap-2">
            <ShieldCheck class="h-5 w-5 text-[var(--status-available-border)]" aria-hidden="true" />
            <h2 id="reliability-heading" class="heading-section text-ink">Reliability Shield</h2>
          </div>
          <span class="rounded-lg border-2 border-[var(--status-available-border)] bg-[var(--status-available-bg)] px-2.5 py-0.5 font-mono text-base font-bold text-[var(--status-available-ink)]">
            {{ stats.reliabilityScore }} / 100
          </span>
        </div>

        <div class="quest-meter">
          <div class="quest-meter-fill quest-meter-fill-mint" :style="{ width: `${shieldPercent}%` }" />
        </div>

        <dl class="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div class="rounded-xl border-2 border-line bg-recessed p-3.5">
            <dt class="text-xs font-medium text-muted">No-Shows</dt>
            <dd class="mt-1 font-display text-2xl font-bold text-ink">{{ stats.consecutiveNoShows }}</dd>
          </div>
          <div class="rounded-xl border-2 border-line bg-recessed p-3.5">
            <dt class="text-xs font-medium text-muted">Upcoming Meets</dt>
            <dd class="mt-1 font-display text-2xl font-bold text-ink">{{ stats.upcomingMeetsCount }}</dd>
          </div>
          <div class="rounded-xl border-2 border-line bg-recessed p-3.5">
            <dt class="text-xs font-medium text-muted">Completed</dt>
            <dd class="mt-1 font-display text-2xl font-bold text-ink">{{ stats.completedMeetsCount }}</dd>
          </div>
          <div class="rounded-xl border-2 border-line bg-recessed p-3.5">
            <dt class="text-xs font-medium text-muted">Clubs Led</dt>
            <dd class="mt-1 font-display text-2xl font-bold text-ink">{{ stats.ledClubsCount }}</dd>
          </div>
        </dl>
      </section>

      <!-- Peer Kudos Showcase -->
      <section aria-labelledby="kudos-heading" class="quest-card space-y-4 p-5">
        <div class="flex flex-wrap items-center justify-between gap-4">
          <div class="flex items-center gap-4">
            <div class="shrink-0 overflow-hidden rounded-2xl border-2 border-line bg-[#FFFDF7] p-1">
              <img
                src="/illustrations/kudos-celebration.webp"
                alt=""
                width="80"
                height="80"
                class="h-20 w-20 rounded-xl object-cover"
              >
            </div>
            <div class="space-y-1">
              <div class="flex items-center gap-2">
                <Award class="h-5 w-5 text-brand" aria-hidden="true" />
                <h2 id="kudos-heading" class="heading-section text-ink">Peer Kudos Badges</h2>
              </div>
              <p class="text-xs text-muted">
                Appreciation earned from fellow club members after study sessions and quizzes.
              </p>
            </div>
          </div>

          <span class="rounded-lg border-2 border-[var(--accent-edge)] bg-[var(--accent-primary)] px-3 py-1 font-mono text-sm font-bold text-[var(--accent-primary-ink)]">
            {{ stats.kudosCounts.total }} total kudos
          </span>
        </div>

        <dl class="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div class="rounded-xl border-2 border-line bg-recessed p-3.5">
            <dt class="text-xs font-bold text-ink">Clear Explainer</dt>
            <dd class="mt-1 font-display text-2xl font-bold text-ink">{{ stats.kudosCounts.CLEAR_EXPLAINER }}</dd>
          </div>
          <div class="rounded-xl border-2 border-line bg-recessed p-3.5">
            <dt class="text-xs font-bold text-ink">Great MCQ Author</dt>
            <dd class="mt-1 font-display text-2xl font-bold text-ink">{{ stats.kudosCounts.GREAT_MCQ }}</dd>
          </div>
          <div class="rounded-xl border-2 border-line bg-recessed p-3.5">
            <dt class="text-xs font-bold text-ink">On-Time Hero</dt>
            <dd class="mt-1 font-display text-2xl font-bold text-ink">{{ stats.kudosCounts.ON_TIME_HERO }}</dd>
          </div>
        </dl>
      </section>

      <!-- Enrolled Course Study Clubs -->
      <section aria-labelledby="courses-heading" class="quest-card space-y-3 p-5">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <h2 id="courses-heading" class="heading-section text-ink">Joined Course Study Clubs</h2>
          <button
            type="button"
            class="btn-tactile btn-surface px-3.5 py-2 text-xs"
            @click="handleOpenClubs"
          >
            Update Clubs
          </button>
        </div>

        <p v-if="enrolledCourseList.length === 0" class="text-sm text-muted">
          No Course Study Clubs joined yet.
        </p>

        <ul v-else class="space-y-2.5">
          <li
            v-for="course in enrolledCourseList"
            :key="course.id"
            class="flex items-center justify-between gap-3 rounded-xl border-2 border-line bg-recessed px-3.5 py-2.5 text-sm"
          >
            <div class="flex min-w-0 items-center gap-2.5">
              <span class="rounded-md border border-brand bg-brand-soft px-2 py-0.5 font-mono text-xs font-bold text-ink">
                {{ course.code }}
              </span>
              <span class="truncate font-semibold text-ink">{{ course.clubName }}</span>
            </div>
            <span class="shrink-0 font-mono text-xs text-muted">
              {{ course.viewerClubRole ?? 'MEMBER' }} · {{ course.faculty }}
            </span>
          </li>
        </ul>
      </section>
    </template>

    <!-- Tactile Sound Effects Preference -->
    <section aria-labelledby="sfx-heading" class="quest-card space-y-3 p-5">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div class="flex items-center gap-2">
          <Volume2 v-if="soundEnabled" class="h-5 w-5 text-brand" aria-hidden="true" />
          <VolumeX v-else class="h-5 w-5 text-muted" aria-hidden="true" />
          <h2 id="sfx-heading" class="heading-section text-ink">Playful UI Sound Effects</h2>
        </div>
        <button
          type="button"
          class="btn-tactile px-4 py-2 text-xs"
          :class="soundEnabled ? 'btn-cobalt' : 'btn-surface'"
          :aria-pressed="soundEnabled"
          @click="setSoundEnabled(!soundEnabled)"
        >
          {{ soundEnabled ? 'SFX Enabled' : 'SFX Muted' }}
        </button>
      </div>
      <p class="text-xs text-muted">
        Subtle Web Audio chimes play when tapping club chips, claiming MCQ tickets, or joining waitlists. Automatically respects reduced-motion preferences.
      </p>
    </section>

    <!-- Appearance Preference -->
    <section aria-labelledby="appearance-heading" class="quest-card space-y-3 p-5">
      <h2 id="appearance-heading" class="heading-section text-ink">Appearance</h2>
      <p class="text-xs text-muted">
        Choose whether Restudy follows your device setting or pins Light or Dark mode.
      </p>

      <fieldset class="space-y-2.5">
        <legend class="sr-only">Color scheme preference</legend>
        <label
          v-for="opt in themeOptions"
          :key="opt.value"
          class="choice-tile flex items-start gap-3 p-3.5"
          :class="preference === opt.value ? 'is-selected' : ''"
        >
          <input
            type="radio"
            name="theme-preference"
            :value="opt.value"
            :checked="preference === opt.value"
            class="mt-1 h-4 w-4"
            @change="setPreference(opt.value)"
          >
          <div>
            <p class="font-display text-sm font-bold text-ink">{{ opt.label }}</p>
            <p class="text-xs text-muted">{{ opt.hint }}</p>
          </div>
        </label>
      </fieldset>
    </section>

    <section aria-labelledby="push-heading" class="quest-card space-y-3 p-5">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div class="flex items-center gap-2">
          <Bell v-if="pushStatus?.enabled" class="h-5 w-5 text-brand" aria-hidden="true" />
          <BellOff v-else class="h-5 w-5 text-muted" aria-hidden="true" />
          <h2 id="push-heading" class="heading-section text-ink">Web Push Alerts</h2>
        </div>
        <span
          class="rounded-lg border px-2.5 py-0.5 font-mono text-xs font-bold"
          :class="
            pushStatus?.enabled
              ? 'border-[var(--status-available-border)] bg-[var(--status-available-bg)] text-[var(--status-available-ink)]'
              : 'border-line bg-recessed text-ink'
          "
        >
          {{
            pushStatus?.enabled
              ? `Subscribed (${pushStatus.subscriptionCount})`
              : 'Not subscribed'
          }}
        </span>
      </div>
      <p class="text-sm text-muted">
        Receive VAPID alerts 15 minutes before check-in, on automatic waitlist promotion, and when the Final 10-Min Quiz starts.
      </p>
      <p v-if="pushFeedback" role="status" class="rounded-lg border border-line bg-recessed px-3 py-2 text-xs font-medium text-ink">
        {{ pushFeedback }}
      </p>
      <div class="flex flex-wrap gap-2.5">
        <button
          type="button"
          :disabled="pushBusy"
          class="btn-tactile btn-cobalt px-4 py-2 text-xs"
          @click="enableWebPush"
        >
          {{ pushBusy ? 'Updating...' : pushStatus?.enabled ? 'Refresh Push Subscription' : 'Enable Push Notifications' }}
        </button>
        <button
          v-if="pushStatus?.enabled"
          type="button"
          :disabled="pushBusy"
          class="btn-tactile btn-surface px-4 py-2 text-xs"
          @click="disableWebPush"
        >
          Unsubscribe
        </button>
      </div>
    </section>
  </div>
</template>
