<script setup lang="ts">
import { type DemoAccountSummary, UserRole } from '@restudy/shared';
import { extractApiErrorMessage } from '~/composables/useApi';

definePageMeta({
  layout: 'auth',
});

useHead({
  title: 'Sign In · Restudy',
});

const config = useRuntimeConfig();
const auth = useAuthStore();
const { playSuccess, playError } = useSoundEffects();

const email = ref('');
const password = ref('');
const showPassword = ref(false);
const submitting = ref(false);
const errorMessage = ref<string | null>(null);

const demoAccounts = ref<DemoAccountSummary[]>([]);
const demoLoading = ref(true);
const demoError = ref<string | null>(null);

async function loadDemoAccounts(): Promise<void> {
  demoLoading.value = true;
  demoError.value = null;
  try {
    demoAccounts.value = await $fetch<DemoAccountSummary[]>(
      `${config.public.apiBase}/auth/demo-accounts`,
    );
  } catch (err: unknown) {
    demoError.value = extractApiErrorMessage(err, 'Could not load pilot demo accounts.');
  } finally {
    demoLoading.value = false;
  }
}

onMounted(() => {
  void loadDemoAccounts();
});

async function submitLogin(targetEmail?: string, targetPassword?: string): Promise<void> {
  const loginEmail = (targetEmail ?? email.value).trim();
  const loginPassword = targetPassword ?? password.value;

  if (!loginEmail || !loginPassword) {
    errorMessage.value = 'Enter both your campus email and password.';
    playError();
    return;
  }

  submitting.value = true;
  errorMessage.value = null;
  try {
    await auth.login(loginEmail, loginPassword);
    playSuccess();
    await navigateTo('/');
  } catch (err: unknown) {
    errorMessage.value = extractApiErrorMessage(err, 'Invalid campus email or password.');
    playError();
  } finally {
    submitting.value = false;
  }
}

function getInitials(name: string): string {
  const parts = name
    .replace(/\(.*?\)/g, '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'RS';
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return `${parts[0]![0] ?? ''}${parts[parts.length - 1]![0] ?? ''}`.toUpperCase();
}

function formatRolePill(role: UserRole): string {
  switch (role) {
    case UserRole.CLUB_LEADER:
      return 'Club Captain';
    case UserRole.PEER_MENTOR:
      return 'Peer Mentor';
    case UserRole.CAMPUS_STAFF:
      return 'Venue Admin';
    default:
      return 'Study Member';
  }
}
</script>

<template>
  <div class="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
    <section class="quest-card p-6 sm:p-8 lg:col-span-6">
      <div class="flex flex-wrap items-center justify-between gap-4 border-b-2 border-line pb-5">
        <div class="min-w-0 flex-1 space-y-1.5">
          <span class="inline-block rounded-lg border-2 border-[var(--accent-edge)] bg-[var(--accent-primary)] px-2.5 py-0.5 font-mono text-[11px] font-bold text-[var(--accent-primary-ink)]">
            COURSE STUDY CLUBS · LABTEK V
          </span>
          <h1 class="heading-page text-ink">Ready for today's study club?</h1>
          <p class="text-sm text-muted">
            Claim open seats in live campus study meets, verify check-in at your pod, and challenge peers in post-session quizzes.
          </p>
        </div>

        <div class="shrink-0 overflow-hidden rounded-2xl border-2 border-line bg-[#FFFDF7] p-1">
          <img
            src="/illustrations/hero-campus-club.webp"
            alt=""
            width="112"
            height="112"
            fetchpriority="high"
            class="h-28 w-28 rounded-xl object-cover"
          >
        </div>
      </div>

      <form class="mt-6 space-y-4" @submit.prevent="submitLogin()">
        <div
          v-if="errorMessage"
          role="alert"
          class="rounded-xl border-2 border-[var(--status-occupied-border)] bg-[var(--status-occupied-bg)] px-4 py-3 text-sm font-semibold text-[var(--status-occupied-ink)]"
        >
          {{ errorMessage }}
        </div>

        <div class="field-group space-y-1.5">
          <label for="email" class="block text-sm font-semibold text-ink">Campus email</label>
          <input
            id="email"
            v-model="email"
            name="email"
            type="email"
            autocomplete="username"
            spellcheck="false"
            enterkeyhint="next"
            required
            placeholder="nim@std.itb.ac.id"
            class="field-input"
          >
        </div>

        <div class="field-group space-y-1.5">
          <label for="current-password" class="block text-sm font-semibold text-ink">Password</label>
          <div class="flex gap-2">
            <input
              id="current-password"
              v-model="password"
              name="password"
              :type="showPassword ? 'text' : 'password'"
              autocomplete="current-password"
              enterkeyhint="done"
              required
              placeholder="Enter password"
              class="field-input min-w-0 flex-1"
            >
            <button
              type="button"
              class="btn-tactile btn-surface px-4 py-2 text-xs"
              :aria-pressed="showPassword"
              :aria-label="showPassword ? 'Hide password' : 'Show password'"
              @click="showPassword = !showPassword"
            >
              {{ showPassword ? 'Hide' : 'Show' }}
            </button>
          </div>
        </div>

        <button
          type="submit"
          :disabled="submitting"
          class="btn-tactile btn-cobalt w-full py-3 text-base"
        >
          {{ submitting ? 'Signing in...' : 'Sign in with Campus Account' }}
        </button>
      </form>
    </section>

    <section class="quest-card p-6 lg:col-span-6">
      <div class="flex flex-wrap items-baseline justify-between gap-2">
        <h2 class="heading-section text-ink">1-Tap Pilot Character Select</h2>
        <span class="rounded-md border border-line bg-recessed px-2 py-0.5 font-mono text-xs font-semibold text-muted">
          Password: Password123!
        </span>
      </div>
      <p class="mt-1 text-xs text-muted">
        Pick a community persona to explore club onboarding, Club Captain hosting, Girls Only comfort filters, or Venue Admin tools.
      </p>

      <div v-if="demoLoading" class="mt-4 rounded-xl border-2 border-line bg-recessed p-4 text-sm text-muted">
        Loading pilot accounts...
      </div>

      <div
        v-else-if="demoError"
        role="alert"
        class="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border-2 border-[var(--status-occupied-border)] bg-[var(--status-occupied-bg)] p-4 text-sm text-[var(--status-occupied-ink)]"
      >
        <span>{{ demoError }}</span>
        <button
          type="button"
          class="btn-tactile btn-surface px-3 py-1.5 text-xs"
          @click="loadDemoAccounts"
        >
          Retry
        </button>
      </div>

      <div v-else-if="demoAccounts.length === 0" class="mt-4 rounded-xl border-2 border-line bg-recessed p-4 text-sm text-muted">
        Demo quick-switch accounts are disabled in this environment.
      </div>

      <ul v-else class="mt-4 space-y-2.5">
        <li v-for="account in demoAccounts" :key="account.email">
          <button
            type="button"
            :disabled="submitting"
            class="btn-tactile btn-surface w-full justify-between px-4 py-3 text-left font-sans"
            @click="submitLogin(account.email, 'Password123!')"
          >
            <div class="flex min-w-0 items-center gap-3">
              <span
                class="inline-flex min-h-[38px] min-w-[38px] shrink-0 items-center justify-center rounded-xl border-2 border-brand bg-brand-soft font-mono text-xs font-bold text-ink"
                aria-hidden="true"
              >
                {{ getInitials(account.fullName) }}
              </span>
              <div class="min-w-0">
                <p class="truncate text-sm font-bold text-ink">{{ account.fullName }}</p>
                <p class="truncate text-xs font-medium text-muted">{{ account.personaLabel }}</p>
                <p class="mt-0.5 truncate font-mono text-[11px] text-muted">
                  {{ account.nim }} · {{ account.email }}
                </p>
              </div>
            </div>
            <span
              class="shrink-0 rounded-lg border-2 px-2.5 py-1 font-mono text-[11px] font-bold"
              :class="
                account.role === UserRole.CLUB_LEADER || account.role === UserRole.PEER_MENTOR
                  ? 'border-[var(--accent-edge)] bg-[var(--accent-primary)] text-[var(--accent-primary-ink)]'
                  : 'border-line bg-recessed text-ink'
              "
            >
              {{ formatRolePill(account.role) }}
            </span>
          </button>
        </li>
      </ul>
    </section>
  </div>
</template>
