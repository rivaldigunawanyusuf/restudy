<script setup lang="ts">
import {
  type CheckinResponse,
  type ChecklistToggledPayload,
  type HostQrResponse,
  type KioskDemoLinkItem,
  type MeetCheckinRecordedPayload,
  type MeetDetailSummary,
  type MeetStateChangedPayload,
  type PublicRosterMember,
  SOCKET_EVENTS,
  type ToggleChecklistResponse,
} from '@restudy/shared';
import {
  Camera,
  CheckCircle2,
  Clock,
  Download,
  ExternalLink,
  MapPin,
  QrCode,
  ShieldCheck,
  Sparkles,
  Square,
} from 'lucide-vue-next';
import { extractApiErrorMessage, useApi } from '~/composables/useApi';

interface LiveChecklistItem {
  id: string;
  syllabusTopicId: string;
  weekNumber: number;
  title: string;
  isCompleted: boolean;
  completedBy: string | null;
  completedAt: string | null;
}

const route = useRoute();
const auth = useAuthStore();
const { request } = useApi();
const { subscribeMeet } = useRealtime();
const { playTap, playSuccess, playTicketJoin, playError } = useSoundEffects();

const meetId = computed(() => String(route.params.id ?? ''));
const meet = ref<MeetDetailSummary | null>(null);
const loading = ref(true);
const errorMessage = ref<string | null>(null);
const statusBanner = ref<string | null>(null);

const qrTokenInput = ref('');
const checkinBusy = ref(false);
const checkinError = ref<string | null>(null);
const usePilotCampusCoords = ref(false);
const demoKioskLink = ref<KioskDemoLinkItem | null>(null);

const scannerActive = ref(false);
const scannerContainerId = 'restudy-qr-reader';
let qrScannerInstance: {
  stop: () => Promise<void>;
  clear: () => void;
} | null = null;

const hostQrDialogRef = ref<HTMLDialogElement | null>(null);
const hostQrData = ref<HostQrResponse | null>(null);
const hostQrBusy = ref(false);
const hostQrError = ref<string | null>(null);

const togglingItemId = ref<string | null>(null);
const triggerEarlyBusy = ref(false);
const nowMs = ref(Date.now());
let tickTimer: ReturnType<typeof setInterval> | null = null;
let unsubMeet: (() => void) | null = null;

useHead(() => ({
  title: meet.value ? `Live Hub · ${meet.value.title} · Restudy` : 'Live Session Hub · Restudy',
}));

const viewerMember = computed(
  () =>
    meet.value?.confirmedRoster.find((m: PublicRosterMember) => m.userId === auth.user?.id) ??
    null,
);

const isViewerCheckedIn = computed(() => Boolean(viewerMember.value?.checkedIn));
const isConfirmedParticipant = computed(() => Boolean(viewerMember.value));

const checklistProgressPercent = computed(() => {
  const list = meet.value?.checklist ?? [];
  if (list.length === 0) return 0;
  const done = list.filter((i: LiveChecklistItem) => i.isCompleted).length;
  return Math.round((done / list.length) * 100);
});

const completedTopicsCount = computed(
  () => (meet.value?.checklist ?? []).filter((i: LiveChecklistItem) => i.isCompleted).length,
);

const canHostTriggerQuizEarly = computed(() => {
  if (!meet.value) return false;
  if (!meet.value.eligibility.isHost || meet.value.status !== 'ACTIVE') return false;
  return new Date(meet.value.endTime).getTime() - nowMs.value <= 15 * 60_000;
});

async function triggerEarlyQuiz(): Promise<void> {
  if (!meet.value) return;
  triggerEarlyBusy.value = true;
  try {
    await request(`/meets/${meet.value.id}/quiz/trigger`, { method: 'POST' });
    playSuccess();
    await navigateTo(`/meets/${meet.value.id}/quiz`);
  } catch (err: unknown) {
    statusBanner.value = extractApiErrorMessage(err, 'Could not unlock final quiz early.');
    playError();
  } finally {
    triggerEarlyBusy.value = false;
  }
}

function formatSeconds(totalSeconds: number): string {
  const clamped = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(clamped / 3600);
  const mins = Math.floor((clamped % 3600) / 60);
  const secs = clamped % 60;
  if (hours > 0) {
    return `${hours}h ${String(mins).padStart(2, '0')}m ${String(secs).padStart(2, '0')}s`;
  }
  return `${String(mins).padStart(2, '0')}m ${String(secs).padStart(2, '0')}s`;
}

const countdownInfo = computed(() => {
  if (!meet.value) {
    return { label: 'Loading session clock...', tone: 'neutral' as const };
  }
  const startMs = new Date(meet.value.startTime).getTime();
  const endMs = new Date(meet.value.endTime).getTime();
  const checkinOpenMs = startMs - 5 * 60_000;
  const autoReleaseMs = startMs + 10 * 60_000;
  const quizStartMs = endMs - 10 * 60_000;
  const cur = nowMs.value;

  if (meet.value.status === 'AUTO_RELEASED' || meet.value.status === 'CANCELLED') {
    return { label: `Session closed (${meet.value.status})`, tone: 'danger' as const };
  }
  if (meet.value.status === 'COMPLETED') {
    return { label: 'Session completed', tone: 'mint' as const };
  }
  if (cur < checkinOpenMs) {
    return {
      label: `Check-in opens in ${formatSeconds((checkinOpenMs - cur) / 1000)}`,
      tone: 'neutral' as const,
    };
  }
  if (cur <= autoReleaseMs && meet.value.status !== 'ACTIVE' && meet.value.status !== 'QUIZ_ACTIVE') {
    return {
      label: `10-min Auto-Release in ${formatSeconds((autoReleaseMs - cur) / 1000)}`,
      tone: 'grace' as const,
    };
  }
  if (cur < quizStartMs) {
    return {
      label: `Final 10-min Quiz unlocks in ${formatSeconds((quizStartMs - cur) / 1000)}`,
      tone: 'mint' as const,
    };
  }
  if (cur < endMs) {
    return {
      label: `Session ends in ${formatSeconds((endMs - cur) / 1000)}`,
      tone: 'grace' as const,
    };
  }
  return { label: 'Session window finished', tone: 'neutral' as const };
});

async function loadMeet(): Promise<void> {
  loading.value = true;
  errorMessage.value = null;
  try {
    const data = await request<MeetDetailSummary>(`/meets/${meetId.value}`);
    meet.value = data;
    await loadDemoKioskLink(data.pod.id);
  } catch (err: unknown) {
    errorMessage.value = extractApiErrorMessage(err, 'Unable to load live session hub.');
  } finally {
    loading.value = false;
  }
}

async function loadDemoKioskLink(podId: string): Promise<void> {
  try {
    const links = await request<KioskDemoLinkItem[]>('/kiosk/demo-links');
    demoKioskLink.value = links.find((l: KioskDemoLinkItem) => l.podId === podId) ?? null;
  } catch {
    demoKioskLink.value = null;
  }
}

async function getCurrentCoordinates(): Promise<{ lat: number; lng: number; accuracy?: number }> {
  if (usePilotCampusCoords.value) {
    return { lat: -6.8906, lng: 107.6105, accuracy: 15 };
  }
  if (!import.meta.client || !('geolocation' in navigator)) {
    throw new Error('Browser geolocation unavailable. Enable Labtek V pilot coordinates below to test.');
  }
  return new Promise((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(
      (pos) =>
        resolve({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          accuracy: pos.coords.accuracy,
        }),
      (err) => {
        reject(new Error(err.message || 'Location permission denied.'));
      },
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 10_000 },
    );
  });
}

async function submitCheckin(explicitToken?: string): Promise<void> {
  if (!meet.value) return;
  checkinError.value = null;
  const token = (explicitToken ?? qrTokenInput.value).trim();
  if (!token) {
    checkinError.value = 'Scan the room kiosk QR code or paste an RST1 token first.';
    playError();
    return;
  }

  checkinBusy.value = true;
  try {
    const coords = await getCurrentCoordinates();
    const res = await request<CheckinResponse>(`/meets/${meet.value.id}/checkin`, {
      method: 'POST',
      body: {
        token,
        lat: coords.lat,
        lng: coords.lng,
        accuracy: coords.accuracy,
      },
    });
    meet.value = res.meet;
    await stopCameraScanner();
    playTicketJoin();
    statusBanner.value = `Checked in cleanly (${res.distanceMeters}m from Labtek V). Shared syllabus checklist unlocked!`;
  } catch (err: unknown) {
    checkinError.value = extractApiErrorMessage(
      err,
      err instanceof Error ? err.message : 'Check-in failed.',
    );
    playError();
  } finally {
    checkinBusy.value = false;
  }
}

async function startCameraScanner(): Promise<void> {
  if (!import.meta.client || scannerActive.value) return;
  checkinError.value = null;
  try {
    const { Html5Qrcode } = await import('html5-qrcode');
    scannerActive.value = true;
    await nextTick();
    const scanner = new Html5Qrcode(scannerContainerId);
    qrScannerInstance = scanner;
    await scanner.start(
      { facingMode: 'environment' },
      { fps: 10, qrbox: { width: 220, height: 220 } },
      (decodedText: string) => {
        qrTokenInput.value = decodedText.trim();
        void submitCheckin(decodedText.trim());
      },
      () => undefined,
    );
  } catch (err: unknown) {
    scannerActive.value = false;
    checkinError.value =
      err instanceof Error
        ? `Camera unavailable (${err.message}). Copy/paste the RST1 token from Pod Kiosk instead.`
        : 'Camera unavailable. Paste the RST1 token below instead.';
  }
}

async function stopCameraScanner(): Promise<void> {
  if (qrScannerInstance) {
    try {
      await qrScannerInstance.stop();
      qrScannerInstance.clear();
    } catch {
      // Ignore stop errors if already idle.
    }
    qrScannerInstance = null;
  }
  scannerActive.value = false;
}

async function openHostFallbackQr(): Promise<void> {
  if (!meet.value) return;
  hostQrError.value = null;
  hostQrBusy.value = true;
  try {
    const coords = await getCurrentCoordinates();
    const qs = new URLSearchParams({
      lat: String(coords.lat),
      lng: String(coords.lng),
      ...(coords.accuracy !== undefined ? { accuracy: String(coords.accuracy) } : {}),
    });
    hostQrData.value = await request<HostQrResponse>(`/meets/${meet.value.id}/host-qr?${qs.toString()}`);
    playTap();
    hostQrDialogRef.value?.showModal();
  } catch (err: unknown) {
    hostQrError.value = extractApiErrorMessage(
      err,
      err instanceof Error ? err.message : 'Unable to generate Host fallback QR.',
    );
    playError();
  } finally {
    hostQrBusy.value = false;
  }
}

function closeHostQrDialog(): void {
  hostQrDialogRef.value?.close();
}

async function toggleChecklist(item: LiveChecklistItem): Promise<void> {
  if (!meet.value || !isViewerCheckedIn.value) return;
  togglingItemId.value = item.id;
  try {
    const updated = await request<ToggleChecklistResponse>(
      `/meets/${meet.value.id}/checklist/${item.id}`,
      {
        method: 'PATCH',
        body: { isCompleted: !item.isCompleted },
      },
    );
    applyChecklistUpdate(updated);
    if (updated.isCompleted) {
      playSuccess();
    } else {
      playTap();
    }
  } catch (err: unknown) {
    statusBanner.value = extractApiErrorMessage(err, 'Could not toggle syllabus topic.');
    playError();
  } finally {
    togglingItemId.value = null;
  }
}

function applyChecklistUpdate(payload: ChecklistToggledPayload): void {
  if (!meet.value || payload.meetId !== meet.value.id) return;
  const target = meet.value.checklist.find((c: LiveChecklistItem) => c.id === payload.itemId);
  if (target) {
    target.isCompleted = payload.isCompleted;
    target.completedBy = payload.completedBy;
    target.completedAt = payload.completedAt;
  }
}

async function openMaterial(materialId: string): Promise<void> {
  if (!meet.value) return;
  try {
    const res = await request<{ downloadUrl: string }>(
      `/meets/${meet.value.id}/materials/${materialId}/download`,
    );
    window.open(res.downloadUrl, '_blank', 'noopener,noreferrer');
    playTap();
  } catch (err: unknown) {
    statusBanner.value = extractApiErrorMessage(err, 'Could not open study material.');
  }
}

onMounted(() => {
  void loadMeet();
  tickTimer = setInterval(() => {
    nowMs.value = Date.now();
  }, 1000);

  unsubMeet = subscribeMeet(meetId.value, (socket) => {
    socket.on(SOCKET_EVENTS.CHECKLIST_TOGGLED, (payload: ChecklistToggledPayload) => {
      applyChecklistUpdate(payload);
    });
    socket.on(SOCKET_EVENTS.MEET_CHECKIN_RECORDED, (payload: MeetCheckinRecordedPayload) => {
      if (!meet.value || payload.meetId !== meet.value.id) return;
      const member = meet.value.confirmedRoster.find(
        (m: PublicRosterMember) => m.userId === payload.userId,
      );
      if (member) {
        member.checkedIn = true;
      }
    });
    socket.on(SOCKET_EVENTS.MEET_STATE_CHANGED, (payload: MeetStateChangedPayload) => {
      if (!meet.value || payload.meetId !== meet.value.id) return;
      meet.value.status = payload.status;
    });
  });
});

onBeforeUnmount(() => {
  unsubMeet?.();
  void stopCameraScanner();
  if (tickTimer) {
    clearInterval(tickTimer);
  }
});
</script>

<template>
  <div class="mx-auto max-w-4xl space-y-6">
    <nav aria-label="Breadcrumb" class="flex flex-wrap items-center justify-between gap-2">
      <NuxtLink :to="`/meets/${meetId}`" class="btn-tactile btn-surface px-4 py-2 text-xs">
        Back to Meet Roster
      </NuxtLink>

      <NuxtLink
        v-if="demoKioskLink"
        :to="demoKioskLink.kioskUrlPath"
        target="_blank"
        class="btn-tactile btn-surface px-4 py-2 text-xs"
      >
        <ExternalLink class="h-3.5 w-3.5" aria-hidden="true" />
        <span>Open {{ demoKioskLink.code }} Kiosk Display</span>
      </NuxtLink>
    </nav>

    <div
      v-if="statusBanner"
      role="status"
      class="quest-card border-[var(--status-available-border)] bg-[var(--status-available-bg)] px-4 py-3 text-sm font-semibold text-[var(--status-available-ink)]"
    >
      {{ statusBanner }}
    </div>

    <div v-if="loading" class="quest-card p-6 text-sm text-muted">
      Connecting to live study hub...
    </div>

    <div
      v-else-if="errorMessage"
      role="alert"
      class="quest-card flex flex-wrap items-center justify-between gap-3 border-[var(--status-occupied-border)] bg-[var(--status-occupied-bg)] p-6 text-sm text-[var(--status-occupied-ink)]"
    >
      <span>{{ errorMessage }}</span>
      <button type="button" class="btn-tactile btn-surface px-4 py-2 text-xs" @click="loadMeet">
        Retry
      </button>
    </div>

    <template v-else-if="meet">
      <!-- Live Session Header & Countdown -->
      <header class="quest-card space-y-4 p-5 sm:p-6">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="flex flex-wrap items-center gap-2">
            <span class="rounded-lg border-2 border-brand bg-brand px-2.5 py-0.5 font-mono text-xs font-bold text-brand-ink">
              {{ meet.pod.code }}
            </span>
            <span class="rounded-lg border-2 border-brand bg-brand-soft px-2.5 py-0.5 font-mono text-xs font-bold text-ink">
              {{ meet.course.code }}
            </span>
            <span class="rounded-md border border-line bg-recessed px-2.5 py-0.5 font-mono text-xs font-bold text-ink">
              {{ meet.status }}
            </span>
          </div>

          <div
            class="inline-flex items-center gap-1.5 rounded-lg border-2 px-3 py-1 font-mono text-xs font-bold"
            :style="{
              backgroundColor:
                countdownInfo.tone === 'mint'
                  ? 'var(--status-available-bg)'
                  : countdownInfo.tone === 'grace'
                    ? 'var(--status-grace-bg)'
                    : countdownInfo.tone === 'danger'
                      ? 'var(--status-occupied-bg)'
                      : 'var(--bg-recessed)',
              color:
                countdownInfo.tone === 'mint'
                  ? 'var(--status-available-ink)'
                  : countdownInfo.tone === 'grace'
                    ? 'var(--status-grace-ink)'
                    : countdownInfo.tone === 'danger'
                      ? 'var(--status-occupied-ink)'
                      : 'var(--text-primary)',
              borderColor:
                countdownInfo.tone === 'mint'
                  ? 'var(--status-available-border)'
                  : countdownInfo.tone === 'grace'
                    ? 'var(--status-grace-border)'
                    : countdownInfo.tone === 'danger'
                      ? 'var(--status-occupied-border)'
                      : 'var(--border-card)',
            }"
          >
            <Clock class="h-3.5 w-3.5" aria-hidden="true" />
            <span>{{ countdownInfo.label }}</span>
          </div>
        </div>

        <div class="space-y-1">
          <h1 class="heading-page text-ink">{{ meet.title }}</h1>
          <p class="font-mono text-xs text-muted">
            {{ meet.wibDate }} · {{ meet.startTimeWib }}-{{ meet.endTimeWib }} WIB · {{ meet.course.clubName }}
          </p>
        </div>

        <div
          v-if="meet.status === 'QUIZ_ACTIVE' || meet.status === 'COMPLETED' || canHostTriggerQuizEarly"
          class="flex flex-wrap items-center justify-between gap-3 rounded-2xl border-2 border-brand bg-brand-soft p-4"
        >
          <div class="space-y-0.5">
            <p class="font-display text-sm font-bold text-ink">
              {{
                meet.status === 'QUIZ_ACTIVE'
                  ? 'Final 10-Min Quiz is live now'
                  : meet.status === 'COMPLETED'
                    ? 'Quiz Review & Peer Kudos'
                    : 'Ready to wrap up early?'
              }}
            </p>
            <p class="text-xs text-ink">
              Answer peer-authored MCQs (your own MCQ is filtered automatically) and send Peer Kudos.
            </p>
          </div>
          <div class="flex flex-wrap gap-2">
            <button
              v-if="canHostTriggerQuizEarly"
              type="button"
              :disabled="triggerEarlyBusy"
              class="btn-tactile btn-gold px-4 py-2 text-xs"
              @click="triggerEarlyQuiz"
            >
              <Sparkles class="h-3.5 w-3.5" aria-hidden="true" />
              <span>{{ triggerEarlyBusy ? 'Unlocking Quiz...' : 'Start Final Quiz Early' }}</span>
            </button>
            <NuxtLink
              v-if="meet.status === 'QUIZ_ACTIVE' || meet.status === 'COMPLETED'"
              :to="`/meets/${meet.id}/quiz`"
              class="btn-tactile btn-cobalt px-4 py-2 text-xs"
            >
              <Sparkles class="h-3.5 w-3.5" aria-hidden="true" />
              <span>{{ meet.status === 'QUIZ_ACTIVE' ? 'Enter Final 10-Min Quiz' : 'View Quiz & Kudos' }}</span>
            </NuxtLink>
          </div>
        </div>
      </header>

      <!-- Physical QR + Geolocation Check-In Gate -->
      <section
        v-if="isConfirmedParticipant && !isViewerCheckedIn"
        aria-labelledby="checkin-heading"
        class="quest-card space-y-4 p-5 sm:p-6"
      >
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="flex items-center gap-2">
            <QrCode class="h-5 w-5 text-brand" aria-hidden="true" />
            <h2 id="checkin-heading" class="heading-section text-ink">Pod QR + GPS Check-In</h2>
          </div>

          <button
            v-if="meet.eligibility.isHost"
            type="button"
            :disabled="hostQrBusy"
            class="btn-tactile btn-gold px-3.5 py-2 text-xs"
            @click="openHostFallbackQr"
          >
            {{ hostQrBusy ? 'Verifying GPS...' : 'Show Host Fallback QR' }}
          </button>
        </div>

        <p class="text-xs text-muted">
          Scan the 30-second rotating QR displayed on the {{ meet.pod.code }} tablet inside Labtek V (150m geofence) to mark attendance and unlock the shared checklist.
        </p>

        <div
          v-if="checkinError || hostQrError"
          role="alert"
          class="rounded-xl border-2 border-[var(--status-occupied-border)] bg-[var(--status-occupied-bg)] px-4 py-3 text-xs font-semibold text-[var(--status-occupied-ink)]"
        >
          {{ checkinError || hostQrError }}
        </div>

        <div class="flex flex-wrap gap-2.5">
          <button
            v-if="!scannerActive"
            type="button"
            class="btn-tactile btn-cobalt px-4 py-2 text-xs"
            @click="startCameraScanner"
          >
            <Camera class="h-4 w-4" aria-hidden="true" />
            <span>Start Camera QR Scan</span>
          </button>
          <button
            v-else
            type="button"
            class="btn-tactile btn-danger-soft px-4 py-2 text-xs"
            @click="stopCameraScanner"
          >
            <Square class="h-4 w-4" aria-hidden="true" />
            <span>Stop Camera</span>
          </button>
        </div>

        <div
          v-show="scannerActive"
          :id="scannerContainerId"
          class="mx-auto w-full max-w-sm overflow-hidden rounded-2xl border-2 border-brand bg-black"
        />

        <form class="space-y-3 rounded-2xl border-2 border-line bg-recessed p-4" @submit.prevent="submitCheckin()">
          <div class="space-y-1">
            <label for="manual-qr-token" class="block text-xs font-bold text-ink">
              Or paste rotating Pod QR token (`RST1:...`)
            </label>
            <input
              id="manual-qr-token"
              v-model="qrTokenInput"
              type="text"
              placeholder="RST1:<podId>:<step>:<sig>"
              class="field-input font-mono text-xs"
            >
          </div>

          <label class="flex items-center gap-2 text-xs font-semibold text-ink">
            <input v-model="usePilotCampusCoords" type="checkbox" class="h-4 w-4">
            <MapPin class="h-3.5 w-3.5 text-brand" aria-hidden="true" />
            <span>Use Labtek V Pilot Coordinates (-6.8906, 107.6105) if desktop lacks GPS</span>
          </label>

          <button
            type="submit"
            :disabled="checkinBusy"
            class="btn-tactile btn-cobalt px-5 py-2.5 text-xs"
          >
            <ShieldCheck class="h-4 w-4" aria-hidden="true" />
            <span>{{ checkinBusy ? 'Verifying QR & Location...' : 'Verify QR & Check In' }}</span>
          </button>
        </form>
      </section>

      <!-- Checked-In Confirmation Banner -->
      <section
        v-else-if="isViewerCheckedIn"
        class="quest-card flex flex-wrap items-center justify-between gap-3 border-[var(--status-available-border)] bg-[var(--status-available-bg)] p-4 text-[var(--status-available-ink)]"
      >
        <div class="flex items-center gap-2.5 text-sm font-bold">
          <CheckCircle2 class="h-5 w-5 shrink-0" aria-hidden="true" />
          <span>Attendance verified at {{ meet.pod.code }}. Shared checklist sync is live!</span>
        </div>
        <span class="font-mono text-xs font-bold">Live WebSocket Room Active</span>
      </section>

      <!-- Live Grid: Shared Checklist & Attendance/Materials -->
      <div class="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <section aria-labelledby="checklist-heading" class="quest-card space-y-4 p-5 lg:col-span-7">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <h2 id="checklist-heading" class="heading-section text-ink">Shared Syllabus Checklist</h2>
            <span class="font-mono text-xs font-bold text-ink">
              {{ completedTopicsCount }}/{{ meet.checklist.length }} completed ({{ checklistProgressPercent }}%)
            </span>
          </div>

          <div class="quest-meter">
            <div class="quest-meter-fill quest-meter-fill-mint" :style="{ width: `${checklistProgressPercent}%` }" />
          </div>

          <p v-if="!isViewerCheckedIn" class="text-xs text-muted">
            Checklist toggles unlock once your physical check-in is verified.
          </p>

          <ul class="space-y-2.5">
            <li v-for="item in meet.checklist" :key="item.id">
              <button
                type="button"
                :disabled="!isViewerCheckedIn || togglingItemId === item.id"
                class="choice-tile flex w-full items-center justify-between gap-3 p-3.5 text-left text-sm"
                :class="item.isCompleted ? 'is-selected' : ''"
                :aria-pressed="item.isCompleted"
                @click="toggleChecklist(item)"
              >
                <div class="flex min-w-0 items-center gap-3">
                  <span
                    class="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-lg border-2 font-mono text-xs font-bold"
                    :class="
                      item.isCompleted
                        ? 'border-brand bg-brand text-brand-ink'
                        : 'border-control bg-surface text-muted'
                    "
                  >
                    {{ item.isCompleted ? '✓' : '' }}
                  </span>
                  <span class="font-semibold text-ink" :class="item.isCompleted ? 'line-through opacity-85' : ''">
                    {{ item.title }}
                  </span>
                </div>
                <span class="shrink-0 rounded border border-line bg-recessed px-2 py-0.5 font-mono text-[11px] font-semibold text-muted">
                  W{{ item.weekNumber }}
                </span>
              </button>
            </li>
          </ul>
        </section>

        <aside class="space-y-6 lg:col-span-5">
          <!-- Live Attendance Roster -->
          <section aria-labelledby="attendance-heading" class="quest-card space-y-3 p-5">
            <h2 id="attendance-heading" class="heading-section text-ink">
              Attendance ({{
                meet.confirmedRoster.filter((m: PublicRosterMember) => m.checkedIn).length
              }}/{{ meet.confirmedRoster.length }})
            </h2>
            <ul class="space-y-2">
              <li
                v-for="member in meet.confirmedRoster"
                :key="member.userId"
                class="flex items-center justify-between gap-2 rounded-xl border border-line bg-canvas px-3 py-2 text-xs"
              >
                <div class="flex min-w-0 items-center gap-2.5">
                  <span class="seat-avatar h-8 w-8 text-[11px]" aria-hidden="true">{{ member.initials }}</span>
                  <span class="truncate font-semibold text-ink">{{ member.displayName }}</span>
                </div>
                <span
                  class="shrink-0 rounded px-2 py-0.5 font-mono text-[10px] font-bold"
                  :style="{
                    backgroundColor: member.checkedIn ? 'var(--status-available-bg)' : 'var(--status-grace-bg)',
                    color: member.checkedIn ? 'var(--status-available-ink)' : 'var(--status-grace-ink)',
                  }"
                >
                  {{ member.checkedIn ? 'Checked In' : 'Pending' }}
                </span>
              </li>
            </ul>
          </section>

          <!-- Pinned Materials -->
          <section aria-labelledby="live-materials-heading" class="quest-card space-y-3 p-5">
            <h2 id="live-materials-heading" class="heading-section text-ink">Pinned Materials</h2>
            <p v-if="meet.materials.length === 0" class="text-xs text-muted">
              No PDFs or study links attached.
            </p>
            <ul v-else class="space-y-2">
              <li
                v-for="mat in meet.materials"
                :key="mat.id"
                class="flex items-center justify-between gap-2 rounded-xl border border-line bg-canvas px-3 py-2 text-xs"
              >
                <span class="truncate font-semibold text-ink">{{ mat.title }}</span>
                <button
                  type="button"
                  class="btn-tactile btn-surface shrink-0 px-2.5 py-1 text-[11px]"
                  @click="openMaterial(mat.id)"
                >
                  <Download class="h-3 w-3" aria-hidden="true" />
                  <span>Open</span>
                </button>
              </li>
            </ul>
          </section>
        </aside>
      </div>
    </template>

    <!-- Host Fallback QR Dialog -->
    <dialog ref="hostQrDialogRef" aria-labelledby="host-qr-title" class="quest-dialog">
      <div v-if="hostQrData" class="space-y-4 p-6 text-center">
        <div class="flex items-center justify-between gap-2 border-b border-line pb-3 text-left">
          <div>
            <h2 id="host-qr-title" class="heading-section text-ink">
              Host Fallback QR ({{ hostQrData.podCode }})
            </h2>
            <p class="font-mono text-xs text-muted">
              Verified {{ hostQrData.geofence.distanceMeters }}m from Labtek V
            </p>
          </div>
          <button type="button" class="btn-tactile btn-surface px-3 py-1.5 text-xs" @click="closeHostQrDialog">
            Close
          </button>
        </div>

        <div class="mx-auto inline-block overflow-hidden rounded-2xl border-2 border-brand bg-white p-3">
          <img
            :src="hostQrData.qr.qrDataUrl"
            alt="Host fallback rotating QR code"
            width="240"
            height="240"
            class="h-60 w-60"
          >
        </div>

        <p class="break-all rounded-xl border border-line bg-recessed px-3 py-2 font-mono text-[11px] font-semibold text-ink">
          {{ hostQrData.qr.token }}
        </p>
      </div>
    </dialog>
  </div>
</template>
