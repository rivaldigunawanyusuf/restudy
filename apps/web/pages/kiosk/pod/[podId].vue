<script setup lang="ts">
import {
  type KioskDemoLinkItem,
  type KioskPodStateResponse,
  type KioskQrRotatedPayload,
  PodLiveStatus,
  type PodStatusUpdatedPayload,
  QR_STEP_MS,
  SOCKET_EVENTS,
} from '@restudy/shared';
import { Copy, Moon, RefreshCw, Sun } from 'lucide-vue-next';
import { extractApiErrorMessage } from '~/composables/useApi';

definePageMeta({
  layout: false,
});

const route = useRoute();
const config = useRuntimeConfig();
const { resolvedTheme, toggleTwoState } = useTheme();
const { subscribeKiosk, subscribeMap } = useRealtime();

const podId = computed(() => String(route.params.podId ?? ''));
const kioskToken = computed(() =>
  typeof route.query.token === 'string' ? route.query.token : '',
);

const kioskState = ref<KioskPodStateResponse | null>(null);
const loading = ref(true);
const errorMessage = ref<string | null>(null);
const copiedToken = ref(false);
const demoLinks = ref<KioskDemoLinkItem[]>([]);
const secondsRemaining = ref(30);

let unsubKiosk: (() => void) | null = null;
let unsubMap: (() => void) | null = null;
let countdownTimer: ReturnType<typeof setInterval> | null = null;

useHead(() => ({
  title: kioskState.value
    ? `${kioskState.value.pod.code} Room Kiosk · Restudy`
    : 'Room Kiosk · Restudy',
}));

const countdownPercent = computed(() =>
  Math.max(0, Math.min(100, Math.round((secondsRemaining.value / (QR_STEP_MS / 1000)) * 100))),
);

function statusLabel(status: PodLiveStatus): string {
  switch (status) {
    case PodLiveStatus.AVAILABLE:
      return 'Available Now';
    case PodLiveStatus.GRACE_PERIOD:
      return 'Check-In Grace (10m)';
    case PodLiveStatus.OCCUPIED:
      return 'Active Session';
    case PodLiveStatus.MAINTENANCE:
      return 'Maintenance Lock';
    case PodLiveStatus.CLOSED:
      return 'Campus Closed';
  }
}

function statusColors(status: PodLiveStatus) {
  switch (status) {
    case PodLiveStatus.AVAILABLE:
      return {
        bg: 'var(--status-available-bg)',
        ink: 'var(--status-available-ink)',
        border: 'var(--status-available-border)',
      };
    case PodLiveStatus.GRACE_PERIOD:
      return {
        bg: 'var(--status-grace-bg)',
        ink: 'var(--status-grace-ink)',
        border: 'var(--status-grace-border)',
      };
    case PodLiveStatus.OCCUPIED:
      return {
        bg: 'var(--status-occupied-bg)',
        ink: 'var(--status-occupied-ink)',
        border: 'var(--status-occupied-border)',
      };
    default:
      return {
        bg: 'var(--status-maint-bg)',
        ink: 'var(--status-maint-ink)',
        border: 'var(--status-maint-border)',
      };
  }
}

async function fetchKioskState(): Promise<void> {
  if (!kioskToken.value) {
    loading.value = false;
    errorMessage.value = 'Missing kiosk device token in URL (?token=...).';
    return;
  }

  errorMessage.value = null;
  try {
    const data = await $fetch<KioskPodStateResponse>(
      `${config.public.apiBase}/kiosk/pods/${podId.value}/state?token=${encodeURIComponent(kioskToken.value)}`,
    );
    kioskState.value = data;
    syncSecondsRemaining();
  } catch (err: unknown) {
    errorMessage.value = extractApiErrorMessage(err, 'Unable to load pod kiosk display.');
  } finally {
    loading.value = false;
  }
}

async function loadDemoLinksIfAvailable(): Promise<void> {
  try {
    demoLinks.value = await $fetch<KioskDemoLinkItem[]>(`${config.public.apiBase}/kiosk/demo-links`);
  } catch {
    demoLinks.value = [];
  }
}

function applyMatchingDemoToken(): void {
  const match = demoLinks.value.find((item: KioskDemoLinkItem) => item.podId === podId.value);
  if (match) {
    void navigateTo(match.kioskUrlPath);
  }
}

function syncSecondsRemaining(): void {
  if (!kioskState.value) return;
  const diffSec = Math.max(
    0,
    Math.ceil((new Date(kioskState.value.qr.expiresAt).getTime() - Date.now()) / 1000),
  );
  secondsRemaining.value = diffSec;
  if (diffSec === 0 && !loading.value) {
    void fetchKioskState();
  }
}

async function copyCurrentToken(): Promise<void> {
  if (!kioskState.value || !import.meta.client || !navigator.clipboard) return;
  await navigator.clipboard.writeText(kioskState.value.qr.token);
  copiedToken.value = true;
  setTimeout(() => {
    copiedToken.value = false;
  }, 2000);
}

function setupSubscriptions(): void {
  unsubKiosk?.();
  unsubMap?.();
  if (!kioskToken.value) return;

  unsubKiosk = subscribeKiosk(podId.value, kioskToken.value, (socket) => {
    socket.on(SOCKET_EVENTS.KIOSK_QR_ROTATED, (payload: KioskQrRotatedPayload) => {
      if (payload.podId === podId.value && kioskState.value) {
        kioskState.value = {
          ...kioskState.value,
          qr: {
            ...kioskState.value.qr,
            token: payload.token,
            qrDataUrl: payload.qrDataUrl,
            expiresAt: payload.expiresAt,
          },
        };
        syncSecondsRemaining();
      }
    });
  });

  unsubMap = subscribeMap((socket) => {
    socket.on(SOCKET_EVENTS.POD_STATUS_UPDATED, (payload: PodStatusUpdatedPayload) => {
      if (payload.podId === podId.value && kioskState.value) {
        kioskState.value = {
          ...kioskState.value,
          pod: {
            ...kioskState.value.pod,
            liveStatus: payload.status,
            activeMeetSummary: payload.activeMeetSummary,
            nextFreeSlotWib: payload.nextFreeSlotWib,
          },
        };
      }
    });
  });
}

watch([podId, kioskToken], () => {
  loading.value = true;
  void fetchKioskState();
  setupSubscriptions();
});

onMounted(() => {
  void fetchKioskState();
  void loadDemoLinksIfAvailable();
  setupSubscriptions();
  countdownTimer = setInterval(syncSecondsRemaining, 1000);
});

onBeforeUnmount(() => {
  unsubKiosk?.();
  unsubMap?.();
  if (countdownTimer) {
    clearInterval(countdownTimer);
  }
});
</script>

<template>
  <div class="min-h-dvh bg-canvas text-ink">
    <header class="border-b-2 border-line bg-surface">
      <div class="mx-auto flex max-w-4xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
        <div class="flex items-center gap-3">
          <img src="/favicon.svg" alt="" width="32" height="32" class="h-8 w-8 rounded-lg">
          <div>
            <p class="font-display text-lg font-bold tracking-tight text-ink">Restudy Kiosk</p>
            <p class="font-mono text-[11px] text-muted">LABTEK V DISCUSSION POD TABLET</p>
          </div>
        </div>

        <div class="flex items-center gap-2">
          <NuxtLink to="/rooms" class="btn-tactile btn-surface px-3.5 py-2 text-xs">
            8-Pod Board
          </NuxtLink>
          <button
            type="button"
            class="btn-tactile btn-surface px-3 py-2 text-xs"
            :aria-label="resolvedTheme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'"
            @click="toggleTwoState"
          >
            <Sun v-if="resolvedTheme === 'dark'" class="h-4 w-4" aria-hidden="true" />
            <Moon v-else class="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>
    </header>

    <main id="main-content" class="mx-auto max-w-4xl px-4 py-6 sm:px-6 sm:py-10">
      <div v-if="loading" class="quest-card p-8 text-center text-sm text-muted">
        Initializing room tablet kiosk...
      </div>

      <div
        v-else-if="errorMessage"
        role="alert"
        class="quest-card space-y-4 border-[var(--status-occupied-border)] bg-[var(--status-occupied-bg)] p-6 text-sm text-[var(--status-occupied-ink)]"
      >
        <p class="font-bold">{{ errorMessage }}</p>
        <div class="flex flex-wrap gap-2.5">
          <button
            v-if="demoLinks.some((d: KioskDemoLinkItem) => d.podId === podId)"
            type="button"
            class="btn-tactile btn-gold px-4 py-2 text-xs"
            @click="applyMatchingDemoToken"
          >
            Load Pilot Kiosk Token
          </button>
          <button type="button" class="btn-tactile btn-surface px-4 py-2 text-xs" @click="fetchKioskState">
            Retry
          </button>
        </div>
      </div>

      <section v-else-if="kioskState" class="quest-card grid grid-cols-1 gap-6 p-6 md:grid-cols-12 md:p-8">
        <div class="flex flex-col justify-between space-y-5 md:col-span-7">
          <div class="space-y-3">
            <div class="flex flex-wrap items-center gap-2.5">
              <span class="rounded-lg border-2 border-brand bg-brand px-3 py-1 font-mono text-sm font-bold text-brand-ink">
                {{ kioskState.pod.code }}
              </span>
              <span
                class="rounded-lg border-2 px-3 py-1 text-xs font-bold"
                :style="{
                  backgroundColor: statusColors(kioskState.pod.liveStatus).bg,
                  color: statusColors(kioskState.pod.liveStatus).ink,
                  borderColor: statusColors(kioskState.pod.liveStatus).border,
                }"
              >
                {{ statusLabel(kioskState.pod.liveStatus) }}
              </span>
            </div>

            <h1 class="heading-page text-ink">{{ kioskState.pod.name }}</h1>
            <p class="text-sm text-muted">
              {{ kioskState.building.name }} · Capacity {{ kioskState.pod.capacity }} seats · Hours {{ kioskState.building.openTimeWib }}-{{ kioskState.building.closeTimeWib }} WIB
            </p>
          </div>

          <div
            v-if="kioskState.pod.activeMeetSummary"
            class="space-y-2 rounded-2xl border-2 border-brand bg-brand-tint p-4"
          >
            <p class="font-mono text-xs font-bold text-ink">
              ACTIVE SESSION · {{ kioskState.pod.activeMeetSummary.courseCode }}
            </p>
            <p class="font-display text-lg font-bold text-ink">
              {{ kioskState.pod.activeMeetSummary.title }}
            </p>
            <p class="font-mono text-xs font-semibold text-ink">
              {{ kioskState.pod.activeMeetSummary.startTimeWib }}-{{ kioskState.pod.activeMeetSummary.endTimeWib }} WIB ·
              {{ kioskState.pod.activeMeetSummary.checkedInCount }}/{{ kioskState.pod.activeMeetSummary.confirmedCount }} checked in
            </p>
          </div>

          <div v-else class="space-y-1.5 rounded-2xl border-2 border-line bg-recessed p-4">
            <p class="font-display text-base font-bold text-ink">No active session in check-in window</p>
            <p class="text-xs text-muted">
              Next free WIB slot today: {{ kioskState.pod.nextFreeSlotWib ?? 'Check 8-Pod Board for tomorrow' }}.
            </p>
          </div>

          <div class="space-y-2">
            <div class="flex items-center justify-between text-xs font-bold">
              <span class="text-ink">Dynamic QR Rotation</span>
              <span class="font-mono text-muted">Refreshes in {{ secondsRemaining }}s</span>
            </div>
            <div class="quest-meter">
              <div class="quest-meter-fill quest-meter-fill-gold" :style="{ width: `${countdownPercent}%` }" />
            </div>
          </div>
        </div>

        <div class="flex flex-col items-center justify-center space-y-4 rounded-2xl border-2 border-line bg-recessed p-5 md:col-span-5">
          <div class="overflow-hidden rounded-2xl border-2 border-brand bg-white p-3">
            <img
              :src="kioskState.qr.qrDataUrl"
              :alt="`Rotating check-in QR code for ${kioskState.pod.code}`"
              width="256"
              height="256"
              class="h-64 w-64"
            >
          </div>

          <div class="w-full space-y-2 text-center">
            <p class="break-all rounded-lg border border-line bg-surface px-2.5 py-1.5 font-mono text-[11px] font-semibold text-ink">
              {{ kioskState.qr.token }}
            </p>
            <div class="flex flex-wrap justify-center gap-2">
              <button type="button" class="btn-tactile btn-surface px-3 py-1.5 text-xs" @click="copyCurrentToken">
                <Copy class="h-3.5 w-3.5" aria-hidden="true" />
                <span>{{ copiedToken ? 'Copied Token' : 'Copy QR Token' }}</span>
              </button>
              <button type="button" class="btn-tactile btn-cobalt px-3 py-1.5 text-xs" @click="fetchKioskState">
                <RefreshCw class="h-3.5 w-3.5" aria-hidden="true" />
                <span>Refresh</span>
              </button>
            </div>
          </div>
        </div>
      </section>
    </main>
  </div>
</template>
