<script setup lang="ts">
import {
  type KioskDemoLinkItem,
  PodLiveStatus,
  type PodLiveItem,
  type PodLiveResponse,
  type PodScheduleResponse,
  type PodStatusUpdatedPayload,
  SOCKET_EVENTS,
  formatWibDate,
} from '@restudy/shared';
import { extractApiErrorMessage, useApi } from '~/composables/useApi';

useHead({
  title: 'Live 8-Pod Room Board · Restudy',
});

const { request } = useApi();
const { subscribeMap } = useRealtime();

const viewMode = ref<'floor' | 'list'>('floor');
const liveData = ref<PodLiveResponse | null>(null);
const liveLoading = ref(true);
const liveError = ref<string | null>(null);

const selectedPodId = ref<string | null>(null);
const selectedDate = ref<string>(formatWibDate(new Date()));
const scheduleData = ref<PodScheduleResponse | null>(null);
const scheduleLoading = ref(false);
const scheduleError = ref<string | null>(null);
const kioskLinks = ref<KioskDemoLinkItem[]>([]);
let unsubMap: (() => void) | null = null;

const dateOptions = computed(() => {
  const options: Array<{ value: string; label: string }> = [];
  const nowMs = Date.now();
  for (let offset = 0; offset <= 7; offset += 1) {
    const ymd = formatWibDate(new Date(nowMs + offset * 86_400_000));
    options.push({
      value: ymd,
      label: offset === 0 ? `Today (${ymd})` : offset === 1 ? `Tomorrow (${ymd})` : ymd,
    });
  }
  return options;
});

const selectedPod = computed<PodLiveItem | null>(() => {
  if (!liveData.value || !selectedPodId.value) {
    return null;
  }
  return liveData.value.pods.find((p: PodLiveItem) => p.id === selectedPodId.value) ?? null;
});

function statusLabel(status: PodLiveStatus): string {
  switch (status) {
    case PodLiveStatus.AVAILABLE:
      return 'Available';
    case PodLiveStatus.GRACE_PERIOD:
      return '10m Grace';
    case PodLiveStatus.OCCUPIED:
      return 'Occupied';
    case PodLiveStatus.MAINTENANCE:
      return 'Maintenance';
    case PodLiveStatus.CLOSED:
      return 'Closed';
  }
}

function statusPalette(status: PodLiveStatus) {
  switch (status) {
    case PodLiveStatus.AVAILABLE:
      return {
        bg: 'var(--status-available-bg)',
        ink: 'var(--status-available-ink)',
        border: 'var(--status-available-border)',
        lip: 'var(--status-available-lip)',
        dashed: false,
        hatched: false,
      };
    case PodLiveStatus.GRACE_PERIOD:
      return {
        bg: 'var(--status-grace-bg)',
        ink: 'var(--status-grace-ink)',
        border: 'var(--status-grace-border)',
        lip: 'var(--status-grace-lip)',
        dashed: true,
        hatched: false,
      };
    case PodLiveStatus.OCCUPIED:
      return {
        bg: 'var(--status-occupied-bg)',
        ink: 'var(--status-occupied-ink)',
        border: 'var(--status-occupied-border)',
        lip: 'var(--status-occupied-lip)',
        dashed: false,
        hatched: false,
      };
    case PodLiveStatus.MAINTENANCE:
    case PodLiveStatus.CLOSED:
      return {
        bg: 'var(--status-maint-bg)',
        ink: 'var(--status-maint-ink)',
        border: 'var(--status-maint-border)',
        lip: 'var(--status-maint-lip)',
        dashed: false,
        hatched: true,
      };
  }
}

function podStools(pod: PodLiveItem): Array<{ cx: number; cy: number; filled: boolean }> {
  const filledCount = pod.activeMeetSummary?.confirmedCount ?? 0;
  const cols = pod.capacity <= 4 ? 2 : 3;
  const startX = pod.floorX + (pod.capacity <= 4 ? 54 : 42);
  const gapX = pod.capacity <= 4 ? 42 : 33;
  const topY = pod.floorY + 76;
  const bottomY = pod.floorY + 114;

  const stools: Array<{ cx: number; cy: number; filled: boolean }> = [];
  for (let i = 0; i < pod.capacity; i += 1) {
    const col = i % cols;
    const row = Math.floor(i / cols);
    stools.push({
      cx: startX + col * gapX,
      cy: row === 0 ? topY : bottomY,
      filled: i < filledCount,
    });
  }
  return stools;
}

async function fetchLiveMap(): Promise<void> {
  liveLoading.value = true;
  liveError.value = null;
  try {
    const data = await request<PodLiveResponse>('/pods/live');
    liveData.value = data;
    if (!selectedPodId.value && data.pods.length > 0) {
      selectedPodId.value = data.pods[0]!.id;
    }
    if (selectedPodId.value) {
      await fetchSchedule(selectedPodId.value, selectedDate.value);
    }
  } catch (err: unknown) {
    liveError.value = extractApiErrorMessage(err, 'Could not load live 8-pod status.');
  } finally {
    liveLoading.value = false;
  }
}

async function fetchSchedule(podId: string, dateYmd: string): Promise<void> {
  scheduleLoading.value = true;
  scheduleError.value = null;
  try {
    scheduleData.value = await request<PodScheduleResponse>(
      `/pods/${podId}/schedule?date=${encodeURIComponent(dateYmd)}`,
    );
  } catch (err: unknown) {
    scheduleError.value = extractApiErrorMessage(err, 'Unable to load pod slot schedule.');
  } finally {
    scheduleLoading.value = false;
  }
}

function selectPod(podId: string): void {
  selectedPodId.value = podId;
  void fetchSchedule(podId, selectedDate.value);
}

function onDateChange(): void {
  if (selectedPodId.value) {
    void fetchSchedule(selectedPodId.value, selectedDate.value);
  }
}

onMounted(() => {
  void fetchLiveMap();
  void request<KioskDemoLinkItem[]>('/kiosk/demo-links')
    .then((links) => {
      kioskLinks.value = links;
    })
    .catch(() => {
      kioskLinks.value = [];
    });

  unsubMap = subscribeMap((socket) => {
    socket.on(SOCKET_EVENTS.POD_STATUS_UPDATED, (payload: PodStatusUpdatedPayload) => {
      if (!liveData.value) return;
      const target = liveData.value.pods.find((p: PodLiveItem) => p.id === payload.podId);
      if (target) {
        target.liveStatus = payload.status;
        target.activeMeetSummary = payload.activeMeetSummary;
        target.nextFreeSlotWib = payload.nextFreeSlotWib;
      }
    });
  });
});

onBeforeUnmount(() => {
  unsubMap?.();
});
</script>

<template>
  <div class="space-y-6">
    <header class="quest-card flex flex-col gap-4 p-5 lg:flex-row lg:items-center lg:justify-between">
      <div class="space-y-1">
        <h1 class="heading-page text-ink">8-Pod Campus Game Board</h1>
        <p class="text-sm text-muted">
          <template v-if="liveData">
            {{ liveData.building.name }} · Open {{ liveData.building.openTimeWib }} to
            {{ liveData.building.closeTimeWib }} WIB (Now: {{ liveData.currentWibTime }} WIB)
          </template>
          <template v-else>
            Live tabletop occupancy and 30-minute WIB booking slots for Pods 1 to 8.
          </template>
        </p>
      </div>

      <div class="flex flex-wrap items-center gap-2.5">
        <div class="inline-flex gap-1.5" role="group" aria-label="Map view mode">
          <button
            type="button"
            class="chip-tactile font-display text-xs font-semibold"
            :aria-pressed="viewMode === 'floor'"
            @click="viewMode = 'floor'"
          >
            Board View
          </button>
          <button
            type="button"
            class="chip-tactile font-display text-xs font-semibold"
            :aria-pressed="viewMode === 'list'"
            @click="viewMode = 'list'"
          >
            List View
          </button>
        </div>

        <button
          type="button"
          class="btn-tactile btn-surface px-3.5 py-2 text-xs"
          @click="fetchLiveMap"
        >
          Refresh
        </button>
      </div>
    </header>

    <div class="flex flex-wrap gap-2.5">
      <span
        v-for="status in [
          PodLiveStatus.AVAILABLE,
          PodLiveStatus.GRACE_PERIOD,
          PodLiveStatus.OCCUPIED,
          PodLiveStatus.MAINTENANCE,
        ]"
        :key="status"
        class="inline-flex items-center rounded-lg border-2 px-3 py-1 text-xs font-bold"
        :class="statusPalette(status).dashed ? 'border-dashed' : ''"
        :style="{
          backgroundColor: statusPalette(status).bg,
          color: statusPalette(status).ink,
          borderColor: statusPalette(status).border,
        }"
      >
        {{ statusLabel(status) }}
      </span>
    </div>

    <div v-if="liveLoading" class="quest-card p-6 text-sm text-muted">
      Loading 8-pod game board...
    </div>

    <div
      v-else-if="liveError"
      role="alert"
      class="quest-card flex flex-wrap items-center justify-between gap-3 border-[var(--status-occupied-border)] bg-[var(--status-occupied-bg)] p-6 text-sm text-[var(--status-occupied-ink)]"
    >
      <span>{{ liveError }}</span>
      <button
        type="button"
        class="btn-tactile btn-surface px-4 py-2 text-xs"
        @click="fetchLiveMap"
      >
        Retry
      </button>
    </div>

    <div
      v-else-if="liveData"
      class="grid grid-cols-1 gap-6 lg:grid-cols-12"
    >
      <!-- Left: Tabletop Game-Board Floor Plan or List View -->
      <section class="space-y-4 lg:col-span-7" aria-label="Discussion pods overview">
        <div
          v-if="viewMode === 'floor'"
          class="quest-card p-4"
        >
          <div class="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span class="rounded-md border border-line bg-recessed px-2.5 py-0.5 font-mono font-bold text-ink">
              LABTEK V · STUDY POD DECK
            </span>
            <span class="text-muted">Tap a pod tile to inspect 30-min WIB slots</span>
          </div>

          <div class="overflow-x-auto" tabindex="0" role="region" aria-label="Scrollable 8-pod floor plan">
            <svg
              viewBox="0 0 700 344"
              class="min-w-[540px] w-full select-none"
              role="group"
              aria-label="Gedung Labtek V 8-Pod Interactive Map"
            >
              <defs>
                <pattern
                  id="hatch-maint"
                  width="10"
                  height="10"
                  patternTransform="rotate(45 0 0)"
                  patternUnits="userSpaceOnUse"
                >
                  <line
                    x1="0"
                    y1="0"
                    x2="0"
                    y2="10"
                    stroke="var(--status-maint-border)"
                    stroke-width="2"
                    stroke-opacity="0.35"
                  />
                </pattern>
              </defs>

              <!-- Game board tray -->
              <rect
                x="4"
                y="4"
                width="692"
                height="336"
                rx="16"
                fill="var(--bg-recessed)"
                stroke="var(--border-card)"
                stroke-width="2.5"
              />

              <!-- Central walkway corridor -->
              <line
                x1="24"
                y1="166"
                x2="676"
                y2="166"
                stroke="var(--border-control)"
                stroke-width="2"
                stroke-dasharray="6 6"
              />
              <rect x="248" y="155" width="204" height="22" rx="6" fill="var(--bg-surface)" stroke="var(--border-card)" stroke-width="1.5" />
              <text
                x="350"
                y="170"
                text-anchor="middle"
                fill="var(--text-secondary)"
                font-size="10"
                font-weight="700"
                font-family="JetBrains Mono Variable, monospace"
              >
                CORRIDOR · MAIN ENTRY
              </text>

              <!-- 8 Interactive 3D Tabletop Pod Tiles -->
              <g
                v-for="pod in liveData.pods"
                :key="pod.id"
                role="button"
                tabindex="0"
                :aria-label="`${pod.code} ${pod.name}, capacity ${pod.capacity} seats, status ${statusLabel(pod.liveStatus)}`"
                :aria-pressed="selectedPodId === pod.id"
                class="cursor-pointer outline-none"
                @click="selectPod(pod.id)"
                @keydown.enter.prevent="selectPod(pod.id)"
                @keydown.space.prevent="selectPod(pod.id)"
              >
                <!-- 3D tactile bottom lip -->
                <rect
                  :x="pod.floorX"
                  :y="pod.floorY + 5"
                  :width="pod.floorW"
                  :height="pod.floorH"
                  rx="14"
                  :fill="selectedPodId === pod.id ? 'var(--brand-lip)' : statusPalette(pod.liveStatus).lip"
                />

                <!-- Selected outer focus/selection halo -->
                <rect
                  v-if="selectedPodId === pod.id"
                  :x="pod.floorX - 3"
                  :y="pod.floorY - 3"
                  :width="pod.floorW + 6"
                  :height="pod.floorH + 11"
                  rx="16"
                  fill="none"
                  stroke="var(--accent-primary)"
                  stroke-width="3"
                />

                <!-- Pod tile face -->
                <rect
                  :x="pod.floorX"
                  :y="pod.floorY"
                  :width="pod.floorW"
                  :height="pod.floorH"
                  rx="14"
                  :fill="statusPalette(pod.liveStatus).bg"
                  :stroke="selectedPodId === pod.id ? 'var(--brand-primary)' : statusPalette(pod.liveStatus).border"
                  :stroke-width="selectedPodId === pod.id ? 3 : 2"
                  :stroke-dasharray="statusPalette(pod.liveStatus).dashed ? '6 4' : undefined"
                />

                <rect
                  v-if="statusPalette(pod.liveStatus).hatched"
                  :x="pod.floorX"
                  :y="pod.floorY"
                  :width="pod.floorW"
                  :height="pod.floorH"
                  rx="14"
                  fill="url(#hatch-maint)"
                  pointer-events="none"
                />

                <!-- Header text -->
                <text
                  :x="pod.floorX + 12"
                  :y="pod.floorY + 24"
                  :fill="statusPalette(pod.liveStatus).ink"
                  font-size="13"
                  font-weight="700"
                  font-family="JetBrains Mono Variable, monospace"
                >
                  {{ pod.code }}
                </text>
                <text
                  :x="pod.floorX + pod.floorW - 12"
                  :y="pod.floorY + 24"
                  text-anchor="end"
                  :fill="statusPalette(pod.liveStatus).ink"
                  font-size="11"
                  font-weight="700"
                  font-family="JetBrains Mono Variable, monospace"
                >
                  {{ pod.capacity }}p
                </text>
                <text
                  :x="pod.floorX + 12"
                  :y="pod.floorY + 46"
                  :fill="statusPalette(pod.liveStatus).ink"
                  font-size="12"
                  font-weight="700"
                  font-family="Fredoka Variable, sans-serif"
                >
                  {{
                    pod.activeMeetSummary
                      ? `${pod.activeMeetSummary.courseCode} (${pod.activeMeetSummary.confirmedCount}/${pod.activeMeetSummary.seatLimit})`
                      : statusLabel(pod.liveStatus)
                  }}
                </text>

                <!-- Mini tabletop study table + stools -->
                <rect
                  :x="pod.floorX + 32"
                  :y="pod.floorY + 86"
                  :width="pod.floorW - 64"
                  height="18"
                  rx="6"
                  fill="var(--bg-surface)"
                  :stroke="statusPalette(pod.liveStatus).border"
                  stroke-width="1.8"
                />
                <circle
                  v-for="(stool, sIdx) in podStools(pod)"
                  :key="sIdx"
                  :cx="stool.cx"
                  :cy="stool.cy"
                  r="5.5"
                  :fill="stool.filled ? 'var(--brand-primary)' : 'var(--bg-surface)'"
                  :stroke="statusPalette(pod.liveStatus).border"
                  stroke-width="1.6"
                />
              </g>
            </svg>
          </div>
        </div>

        <div v-else class="pod-list-grid">
          <div class="pod-list-items">
            <button
              v-for="pod in liveData.pods"
              :key="pod.id"
              type="button"
              :aria-pressed="selectedPodId === pod.id"
              class="choice-tile flex flex-col justify-between p-4 text-left"
              :class="selectedPodId === pod.id ? 'is-selected' : ''"
              @click="selectPod(pod.id)"
            >
              <div class="space-y-2">
                <div class="flex items-center justify-between gap-2">
                  <span class="font-mono text-sm font-bold text-ink">{{ pod.code }}</span>
                  <span
                    class="rounded-lg border-2 px-2 py-0.5 text-[11px] font-bold"
                    :class="statusPalette(pod.liveStatus).dashed ? 'border-dashed' : ''"
                    :style="{
                      backgroundColor: statusPalette(pod.liveStatus).bg,
                      color: statusPalette(pod.liveStatus).ink,
                      borderColor: statusPalette(pod.liveStatus).border,
                    }"
                  >
                    {{ statusLabel(pod.liveStatus) }}
                  </span>
                </div>
                <p class="font-display text-base font-bold text-ink">{{ pod.name }}</p>
                <p class="font-mono text-xs text-muted">Capacity: {{ pod.capacity }} seats</p>
              </div>
              <p class="mt-3 border-t-2 border-line pt-2 text-xs font-medium text-muted">
                {{
                  pod.activeMeetSummary
                    ? `Active: ${pod.activeMeetSummary.courseCode} (${pod.activeMeetSummary.startTimeWib}-${pod.activeMeetSummary.endTimeWib} WIB)`
                    : pod.nextFreeSlotWib
                      ? `Next open: ${pod.nextFreeSlotWib}`
                      : 'No open slots left today'
                }}
              </p>
            </button>
          </div>
        </div>
      </section>

      <!-- Right: Selected Pod Arcade Schedule Inspector -->
      <aside class="space-y-4 lg:col-span-5" aria-label="Selected pod schedule">
        <div v-if="selectedPod" class="quest-card space-y-4 p-5">
          <div class="flex flex-wrap items-start justify-between gap-3 border-b-2 border-line pb-3">
            <div>
              <p class="font-mono text-xs font-bold text-muted">
                {{ selectedPod.code }} · {{ selectedPod.capacity }} SEATS
              </p>
              <h2 class="heading-section text-ink">{{ selectedPod.name }}</h2>
            </div>

            <span
              class="rounded-lg border-2 px-2.5 py-1 text-xs font-bold"
              :style="{
                backgroundColor: statusPalette(selectedPod.liveStatus).bg,
                color: statusPalette(selectedPod.liveStatus).ink,
                borderColor: statusPalette(selectedPod.liveStatus).border,
              }"
            >
              {{ statusLabel(selectedPod.liveStatus) }}
            </span>
          </div>

          <div
            v-if="selectedPod.activeMeetSummary"
            class="space-y-2 rounded-xl border-2 border-brand bg-brand-tint p-3.5"
          >
            <p class="font-mono text-xs font-bold text-ink">
              CURRENT QUEST · {{ selectedPod.activeMeetSummary.courseCode }}
            </p>
            <p class="font-display text-sm font-bold text-ink">
              {{ selectedPod.activeMeetSummary.title }}
            </p>
            <p class="font-mono text-xs text-muted">
              {{ selectedPod.activeMeetSummary.startTimeWib }}-{{ selectedPod.activeMeetSummary.endTimeWib }} WIB ·
              {{ selectedPod.activeMeetSummary.confirmedCount }}/{{ selectedPod.activeMeetSummary.seatLimit }} confirmed
            </p>
            <NuxtLink
              :to="`/meets/${selectedPod.activeMeetSummary.id}`"
              class="btn-tactile btn-cobalt px-3.5 py-2 text-xs"
            >
              View Active Lobby
            </NuxtLink>
          </div>

          <div class="space-y-1.5">
            <label for="pod-schedule-date" class="block text-xs font-bold text-ink">
              Schedule date (WIB)
            </label>
            <select
              id="pod-schedule-date"
              v-model="selectedDate"
              class="field-input text-sm"
              @change="onDateChange"
            >
              <option v-for="opt in dateOptions" :key="opt.value" :value="opt.value">
                {{ opt.label }}
              </option>
            </select>
          </div>

          <div v-if="scheduleLoading" class="rounded-xl border border-line bg-recessed p-4 text-xs text-muted">
            Loading 30-minute WIB slots...
          </div>

          <div
            v-else-if="scheduleError"
            role="alert"
            class="rounded-xl border-2 border-[var(--status-occupied-border)] bg-[var(--status-occupied-bg)] p-3 text-xs font-semibold text-[var(--status-occupied-ink)]"
          >
            {{ scheduleError }}
          </div>

          <div v-else-if="scheduleData" class="space-y-3">
            <div class="grid grid-cols-2 gap-2 sm:grid-cols-3">
              <div
                v-for="slot in scheduleData.slots"
                :key="slot.startWib"
                class="rounded-xl border-2 px-2.5 py-2 text-xs"
                :style="{
                  backgroundColor:
                    slot.state === 'AVAILABLE'
                      ? 'var(--status-available-bg)'
                      : slot.state === 'BOOKED'
                        ? 'var(--status-occupied-bg)'
                        : 'var(--status-maint-bg)',
                  color:
                    slot.state === 'AVAILABLE'
                      ? 'var(--status-available-ink)'
                      : slot.state === 'BOOKED'
                        ? 'var(--status-occupied-ink)'
                        : 'var(--status-maint-ink)',
                  borderColor:
                    slot.state === 'AVAILABLE'
                      ? 'var(--status-available-border)'
                      : slot.state === 'BOOKED'
                        ? 'var(--status-occupied-border)'
                        : 'var(--status-maint-border)',
                }"
              >
                <p class="font-mono font-bold">{{ slot.startWib }}-{{ slot.endWib }}</p>
                <p class="truncate text-[11px] font-semibold">{{ slot.label }}</p>
              </div>
            </div>

            <NuxtLink
              v-if="!selectedPod.isMaintenance"
              :to="`/host?podId=${selectedPod.id}&date=${selectedDate}`"
              class="btn-tactile btn-gold w-full py-2.5 text-sm"
            >
              Book {{ selectedPod.code }} on {{ selectedDate }}
            </NuxtLink>

            <NuxtLink
              v-if="kioskLinks.some((k: KioskDemoLinkItem) => k.podId === selectedPod?.id)"
              :to="kioskLinks.find((k: KioskDemoLinkItem) => k.podId === selectedPod?.id)!.kioskUrlPath"
              target="_blank"
              class="btn-tactile btn-surface w-full py-2 text-xs"
            >
              Open {{ selectedPod.code }} Kiosk QR
            </NuxtLink>
          </div>
        </div>
      </aside>
    </div>
  </div>
</template>
