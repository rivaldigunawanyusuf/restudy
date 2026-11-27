<script setup lang="ts">
import {
  type AdminAnalyticsResponse,
  type AdminPodBlockItem,
  type CourseWithTopics,
  formatWibDate,
  formatWibTime,
  UserRole,
  wibDateTimeToUtc,
} from '@restudy/shared';
import {
  BarChart3,
  BookOpen,
  CalendarOff,
  Download,
  Lock,
  Plus,
  ShieldAlert,
  Trash2,
  Wrench,
} from 'lucide-vue-next';
import { extractApiErrorMessage, useApi } from '~/composables/useApi';

useHead({
  title: 'Staff Venue Console · Restudy',
});

const auth = useAuthStore();
const config = useRuntimeConfig();
const { request } = useApi();
const { playTap, playSuccess, playError } = useSoundEffects();

const isStaff = computed(() => auth.user?.role === UserRole.CAMPUS_STAFF);

const analytics = ref<AdminAnalyticsResponse | null>(null);
const blocks = ref<AdminPodBlockItem[]>([]);
const courses = ref<CourseWithTopics[]>([]);
const loading = ref(true);
const errorMessage = ref<string | null>(null);
const actionFeedback = ref<string | null>(null);
const actionError = ref<string | null>(null);

const maintenanceBusyPodId = ref<string | null>(null);
const exportingCsv = ref(false);

// Pod block form
const blockPodId = ref('');
const blockDate = ref(formatWibDate(new Date(Date.now() + 2 * 86_400_000)));
const blockStartWib = ref('10:00');
const blockEndWib = ref('12:00');
const blockReason = ref('');
const blockBusy = ref(false);

// Course form
const newCourseCode = ref('');
const newCourseName = ref('');
const newCourseDept = ref('STEI');
const newCourseTagline = ref('');
const courseBusy = ref(false);

// Syllabus topic form
const topicCourseId = ref('');
const topicWeek = ref(8);
const topicTitle = ref('');
const topicBusy = ref(false);

async function loadConsole(): Promise<void> {
  if (!isStaff.value) {
    loading.value = false;
    return;
  }
  loading.value = true;
  errorMessage.value = null;
  try {
    const [analyticsData, blockList, courseList] = await Promise.all([
      request<AdminAnalyticsResponse>('/admin/analytics?days=30'),
      request<AdminPodBlockItem[]>('/admin/pods/blocks'),
      request<CourseWithTopics[]>('/courses'),
    ]);
    analytics.value = analyticsData;
    blocks.value = blockList;
    courses.value = courseList;

    if (!blockPodId.value && analyticsData.podUtilization.length > 0) {
      blockPodId.value = analyticsData.podUtilization[0]!.podId;
    }
    if (!topicCourseId.value && courseList.length > 0) {
      topicCourseId.value = courseList[0]!.id;
    }
  } catch (err: unknown) {
    errorMessage.value = extractApiErrorMessage(err, 'Unable to load staff venue console.');
  } finally {
    loading.value = false;
  }
}

async function toggleMaintenance(podId: string, nextMaintenance: boolean): Promise<void> {
  actionError.value = null;
  actionFeedback.value = null;
  maintenanceBusyPodId.value = podId;
  try {
    const updated = await request<{ podId: string; code: string; isMaintenance: boolean }>(
      `/admin/pods/${podId}/maintenance`,
      {
        method: 'PATCH',
        body: { isMaintenance: nextMaintenance },
      },
    );
    playSuccess();
    actionFeedback.value = `${updated.code} maintenance mode ${updated.isMaintenance ? 'enabled' : 'cleared'}.`;
    await loadConsole();
  } catch (err: unknown) {
    actionError.value = extractApiErrorMessage(err, 'Could not update pod maintenance state.');
    playError();
  } finally {
    maintenanceBusyPodId.value = null;
  }
}

async function handleCreateBlock(): Promise<void> {
  actionError.value = null;
  actionFeedback.value = null;
  if (!blockPodId.value || blockReason.value.trim().length < 3) {
    actionError.value = 'Select a pod and enter a maintenance or event reason (min 3 chars).';
    playError();
    return;
  }
  blockBusy.value = true;
  try {
    const startUtc = wibDateTimeToUtc(blockDate.value, blockStartWib.value).toISOString();
    const endUtc = wibDateTimeToUtc(blockDate.value, blockEndWib.value).toISOString();
    const created = await request<AdminPodBlockItem>(`/admin/pods/${blockPodId.value}/blocks`, {
      method: 'POST',
      body: {
        reason: blockReason.value.trim(),
        startTime: startUtc,
        endTime: endUtc,
      },
    });
    blockReason.value = '';
    playSuccess();
    actionFeedback.value = `Added administrative block on ${created.podCode}.`;
    await loadConsole();
  } catch (err: unknown) {
    actionError.value = extractApiErrorMessage(err, 'Could not add administrative block.');
    playError();
  } finally {
    blockBusy.value = false;
  }
}

async function handleDeleteBlock(blockId: string): Promise<void> {
  actionError.value = null;
  actionFeedback.value = null;
  try {
    await request(`/admin/blocks/${blockId}`, { method: 'DELETE' });
    playTap();
    actionFeedback.value = 'Administrative pod block removed.';
    await loadConsole();
  } catch (err: unknown) {
    actionError.value = extractApiErrorMessage(err, 'Could not delete pod block.');
    playError();
  }
}

async function handleCreateCourse(): Promise<void> {
  actionError.value = null;
  actionFeedback.value = null;
  if (newCourseCode.value.trim().length < 3 || newCourseName.value.trim().length < 3) {
    actionError.value = 'Enter a course code (e.g., IF3110) and course title.';
    playError();
    return;
  }
  courseBusy.value = true;
  try {
    await request('/admin/courses', {
      method: 'POST',
      body: {
        code: newCourseCode.value.trim().toUpperCase(),
        name: newCourseName.value.trim(),
        department: newCourseDept.value.trim() || 'STEI',
        tagline: newCourseTagline.value.trim() || undefined,
      },
    });
    newCourseCode.value = '';
    newCourseName.value = '';
    newCourseTagline.value = '';
    playSuccess();
    actionFeedback.value = 'Course club created cleanly.';
    await loadConsole();
  } catch (err: unknown) {
    actionError.value = extractApiErrorMessage(err, 'Could not create course club.');
    playError();
  } finally {
    courseBusy.value = false;
  }
}

async function handleAddTopic(): Promise<void> {
  actionError.value = null;
  actionFeedback.value = null;
  if (!topicCourseId.value || topicTitle.value.trim().length < 3) {
    actionError.value = 'Select a course and enter a syllabus topic title.';
    playError();
    return;
  }
  topicBusy.value = true;
  try {
    await request(`/admin/courses/${topicCourseId.value}/syllabus`, {
      method: 'POST',
      body: {
        weekNumber: Number(topicWeek.value),
        title: topicTitle.value.trim(),
      },
    });
    topicTitle.value = '';
    playSuccess();
    actionFeedback.value = 'Syllabus topic added to course club.';
    await loadConsole();
  } catch (err: unknown) {
    actionError.value = extractApiErrorMessage(err, 'Could not add syllabus topic.');
    playError();
  } finally {
    topicBusy.value = false;
  }
}

async function handleExportCsv(): Promise<void> {
  if (!import.meta.client) return;
  exportingCsv.value = true;
  actionError.value = null;
  try {
    const res = await fetch(`${config.public.apiBase}/admin/export/csv`, {
      headers: {
        Authorization: `Bearer ${auth.accessToken}`,
      },
      credentials: 'include',
    });
    if (!res.ok) {
      throw new Error(`CSV download failed (${res.status}).`);
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'restudy-pilot-telemetry.csv';
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    playSuccess();
    actionFeedback.value = 'Downloaded PII-free pilot CSV telemetry.';
  } catch (err: unknown) {
    actionError.value = err instanceof Error ? err.message : 'Unable to download CSV export.';
    playError();
  } finally {
    exportingCsv.value = false;
  }
}

onMounted(() => {
  void loadConsole();
});
</script>

<template>
  <div class="space-y-6">
    <header class="quest-card flex flex-wrap items-center justify-between gap-4 p-5">
      <div class="space-y-1">
        <h1 class="heading-page text-ink">Campus Venue &amp; Pilot Admin Console</h1>
        <p class="text-sm text-muted">
          Manage Labtek V discussion pod locks, course syllabus catalogs, and anonymized pilot telemetry.
        </p>
      </div>

      <div class="flex flex-wrap items-center gap-2">
        <NuxtLink to="/rooms" class="btn-tactile btn-surface px-4 py-2 text-xs">
          Live Floor Map
        </NuxtLink>
        <button
          v-if="isStaff"
          type="button"
          :disabled="exportingCsv"
          class="btn-tactile btn-cobalt px-4 py-2 text-xs"
          @click="handleExportCsv"
        >
          <Download class="h-3.5 w-3.5" aria-hidden="true" />
          <span>{{ exportingCsv ? 'Exporting CSV...' : 'Export Anonymized CSV' }}</span>
        </button>
      </div>
    </header>

    <section
      v-if="!isStaff"
      role="alert"
      class="quest-card flex flex-wrap items-center justify-between gap-4 border-[var(--status-grace-border)] bg-[var(--status-grace-bg)] p-6 text-[var(--status-grace-ink)]"
    >
      <div class="flex items-start gap-3">
        <Lock class="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
        <div class="space-y-1">
          <h2 class="heading-section">Campus Staff Role Required</h2>
          <p class="text-xs">
            Only authenticated Venue Admin accounts (`CAMPUS_STAFF`, e.g., staff.labtek@itb.ac.id) can lock pods or export pilot telemetry.
          </p>
        </div>
      </div>
      <NuxtLink to="/login" class="btn-tactile btn-surface px-4 py-2 text-xs">
        Switch Demo Persona
      </NuxtLink>
    </section>

    <template v-else>
      <div
        v-if="actionFeedback"
        role="status"
        class="quest-card border-[var(--status-available-border)] bg-[var(--status-available-bg)] px-4 py-3 text-xs font-semibold text-[var(--status-available-ink)]"
      >
        {{ actionFeedback }}
      </div>

      <div
        v-if="actionError"
        role="alert"
        class="quest-card border-[var(--status-occupied-border)] bg-[var(--status-occupied-bg)] px-4 py-3 text-xs font-semibold text-[var(--status-occupied-ink)]"
      >
        {{ actionError }}
      </div>

      <div v-if="loading" class="quest-card p-6 text-sm text-muted">
        Loading Labtek V utilization analytics and pod controls...
      </div>

      <div
        v-else-if="errorMessage"
        role="alert"
        class="quest-card flex flex-wrap items-center justify-between gap-3 border-[var(--status-occupied-border)] bg-[var(--status-occupied-bg)] p-6 text-sm text-[var(--status-occupied-ink)]"
      >
        <span>{{ errorMessage }}</span>
        <button type="button" class="btn-tactile btn-surface px-4 py-2 text-xs" @click="loadConsole">
          Retry
        </button>
      </div>

      <template v-else-if="analytics">
        <!-- Pilot KPIs -->
        <section aria-labelledby="kpi-heading" class="space-y-3">
          <div class="flex items-center gap-2">
            <BarChart3 class="h-5 w-5 text-brand" aria-hidden="true" />
            <h2 id="kpi-heading" class="heading-section text-ink">
              30-Day Pilot Metrics ({{ analytics.totals.totalMeets }} meets)
            </h2>
          </div>

          <dl class="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            <div class="quest-card p-4">
              <dt class="text-xs font-medium text-muted">Completed Meets</dt>
              <dd class="mt-1 font-display text-2xl font-bold text-ink">
                {{ analytics.totals.completedMeets }}
              </dd>
            </div>
            <div class="quest-card p-4">
              <dt class="text-xs font-medium text-muted">Check-In Rate</dt>
              <dd class="mt-1 font-display text-2xl font-bold text-ink">
                {{ analytics.rates.checkInRatePercent }}%
              </dd>
            </div>
            <div class="quest-card p-4">
              <dt class="text-xs font-medium text-muted">Auto-Release Rate</dt>
              <dd class="mt-1 font-display text-2xl font-bold text-ink">
                {{ analytics.rates.autoReleaseRatePercent }}%
              </dd>
            </div>
            <div class="quest-card p-4">
              <dt class="text-xs font-medium text-muted">Quiz Completion</dt>
              <dd class="mt-1 font-display text-2xl font-bold text-ink">
                {{ analytics.rates.quizCompletionRatePercent }}%
              </dd>
            </div>
            <div class="quest-card p-4">
              <dt class="text-xs font-medium text-muted">Avg Quiz Score</dt>
              <dd class="mt-1 font-display text-2xl font-bold text-ink">
                {{
                  analytics.totals.avgQuizScorePercent !== null
                    ? `${Math.round(analytics.totals.avgQuizScorePercent)}%`
                    : 'N/A'
                }}
              </dd>
            </div>
            <div class="quest-card p-4">
              <dt class="text-xs font-medium text-muted">Peer Kudos</dt>
              <dd class="mt-1 font-display text-2xl font-bold text-ink">
                {{ analytics.totals.totalKudosCount }}
              </dd>
            </div>
          </dl>
        </section>

        <!-- Pod Maintenance Controls -->
        <section aria-labelledby="pods-admin-heading" class="quest-card space-y-4 p-5">
          <div class="flex items-center gap-2">
            <Wrench class="h-5 w-5 text-brand" aria-hidden="true" />
            <h2 id="pods-admin-heading" class="heading-section text-ink">
              Labtek V Pod Maintenance Toggles
            </h2>
          </div>

          <div class="overflow-x-auto">
            <table class="w-full text-left text-sm">
              <thead>
                <tr class="border-b-2 border-line text-xs uppercase text-muted">
                  <th scope="col" class="py-2 pr-4">Pod</th>
                  <th scope="col" class="py-2 pr-4">30d Meets</th>
                  <th scope="col" class="py-2 pr-4">Active Blocks</th>
                  <th scope="col" class="py-2 pr-4">Status</th>
                  <th scope="col" class="py-2 text-right">Action</th>
                </tr>
              </thead>
              <tbody>
                <tr
                  v-for="pod in analytics.podUtilization"
                  :key="pod.podId"
                  class="border-b border-line"
                >
                  <td class="py-2.5 pr-4 font-mono text-xs font-bold text-ink">
                    {{ pod.code }} · {{ pod.name }}
                  </td>
                  <td class="py-2.5 pr-4 font-mono text-xs text-ink">{{ pod.meetCount }}</td>
                  <td class="py-2.5 pr-4 font-mono text-xs text-ink">{{ pod.activeBlocksCount }}</td>
                  <td class="py-2.5 pr-4">
                    <span
                      class="rounded-md border px-2 py-0.5 font-mono text-[11px] font-bold"
                      :class="
                        pod.isMaintenance
                          ? 'border-[var(--status-occupied-border)] bg-[var(--status-occupied-bg)] text-[var(--status-occupied-ink)]'
                          : 'border-[var(--status-available-border)] bg-[var(--status-available-bg)] text-[var(--status-available-ink)]'
                      "
                    >
                      {{ pod.isMaintenance ? 'Maintenance Locked' : 'Operational' }}
                    </span>
                  </td>
                  <td class="py-2.5 text-right">
                    <button
                      type="button"
                      :disabled="maintenanceBusyPodId === pod.podId"
                      class="btn-tactile px-3 py-1.5 text-xs"
                      :class="pod.isMaintenance ? 'btn-surface' : 'btn-danger-soft'"
                      @click="toggleMaintenance(pod.podId, !pod.isMaintenance)"
                    >
                      {{
                        maintenanceBusyPodId === pod.podId
                          ? 'Saving...'
                          : pod.isMaintenance
                            ? 'Clear Lock'
                            : 'Enable Maintenance'
                      }}
                    </button>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>

        <!-- Administrative Pod Time Blocks -->
        <section aria-labelledby="blocks-heading" class="quest-card space-y-4 p-5">
          <div class="flex items-center gap-2">
            <CalendarOff class="h-5 w-5 text-brand" aria-hidden="true" />
            <h2 id="blocks-heading" class="heading-section text-ink">
              Administrative Time Blocks
            </h2>
          </div>

          <form
            class="grid grid-cols-1 gap-3 rounded-xl border-2 border-line bg-recessed p-4 sm:grid-cols-5"
            @submit.prevent="handleCreateBlock"
          >
            <div>
              <label for="block-pod" class="block text-xs font-bold text-ink">Pod</label>
              <select
                id="block-pod"
                v-model="blockPodId"
                class="mt-1 w-full rounded-xl border-2 border-control bg-surface px-3 py-2 text-xs text-ink"
              >
                <option
                  v-for="pod in analytics.podUtilization"
                  :key="pod.podId"
                  :value="pod.podId"
                >
                  {{ pod.code }}
                </option>
              </select>
            </div>

            <div>
              <label for="block-date" class="block text-xs font-bold text-ink">WIB Date</label>
              <input
                id="block-date"
                v-model="blockDate"
                type="date"
                class="mt-1 w-full rounded-xl border-2 border-control bg-surface px-3 py-2 text-xs text-ink"
              >
            </div>

            <div>
              <label for="block-start" class="block text-xs font-bold text-ink">Start (WIB)</label>
              <input
                id="block-start"
                v-model="blockStartWib"
                type="time"
                class="mt-1 w-full rounded-xl border-2 border-control bg-surface px-3 py-2 text-xs text-ink"
              >
            </div>

            <div>
              <label for="block-end" class="block text-xs font-bold text-ink">End (WIB)</label>
              <input
                id="block-end"
                v-model="blockEndWib"
                type="time"
                class="mt-1 w-full rounded-xl border-2 border-control bg-surface px-3 py-2 text-xs text-ink"
              >
            </div>

            <div class="sm:col-span-5 flex flex-wrap items-end gap-3">
              <div class="min-w-[240px] flex-1">
                <label for="block-reason" class="block text-xs font-bold text-ink">Block Reason</label>
                <input
                  id="block-reason"
                  v-model="blockReason"
                  type="text"
                  placeholder="e.g., Labtek V electrical inspection"
                  class="mt-1 w-full rounded-xl border-2 border-control bg-surface px-3 py-2 text-xs text-ink"
                >
              </div>
              <button type="submit" :disabled="blockBusy" class="btn-tactile btn-cobalt px-4 py-2 text-xs">
                <Plus class="h-3.5 w-3.5" aria-hidden="true" />
                <span>{{ blockBusy ? 'Saving...' : 'Add Pod Block' }}</span>
              </button>
            </div>
          </form>

          <p v-if="blocks.length === 0" class="text-xs text-muted">
            No administrative time blocks currently scheduled.
          </p>
          <ul v-else class="space-y-2">
            <li
              v-for="blk in blocks"
              :key="blk.id"
              class="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-canvas px-3.5 py-2.5 text-xs"
            >
              <div>
                <p class="font-mono font-bold text-ink">
                  {{ blk.podCode }} · {{ formatWibDate(blk.startTime) }} {{ formatWibTime(blk.startTime) }}-{{ formatWibTime(blk.endTime) }} WIB
                </p>
                <p class="text-muted">{{ blk.reason }}</p>
              </div>
              <button
                type="button"
                class="btn-tactile btn-danger-soft px-3 py-1.5 text-xs"
                @click="handleDeleteBlock(blk.id)"
              >
                <Trash2 class="h-3.5 w-3.5" aria-hidden="true" />
                <span>Remove</span>
              </button>
            </li>
          </ul>
        </section>

        <!-- Course Club & Syllabus Manager -->
        <section aria-labelledby="courses-admin-heading" class="quest-card space-y-4 p-5">
          <div class="flex items-center gap-2">
            <BookOpen class="h-5 w-5 text-brand" aria-hidden="true" />
            <h2 id="courses-admin-heading" class="heading-section text-ink">
              Course Club &amp; Syllabus Catalog
            </h2>
          </div>

          <div class="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <form
              class="space-y-3 rounded-xl border-2 border-line bg-recessed p-4"
              @submit.prevent="handleCreateCourse"
            >
              <h3 class="font-display text-sm font-bold text-ink">Create New Course Club</h3>
              <div class="grid grid-cols-2 gap-2.5">
                <div>
                  <label for="new-course-code" class="block text-xs font-bold text-ink">Code</label>
                  <input
                    id="new-course-code"
                    v-model="newCourseCode"
                    type="text"
                    placeholder="IF3110"
                    class="mt-1 w-full rounded-xl border-2 border-control bg-surface px-3 py-2 text-xs text-ink"
                  >
                </div>
                <div>
                  <label for="new-course-dept" class="block text-xs font-bold text-ink">Faculty</label>
                  <input
                    id="new-course-dept"
                    v-model="newCourseDept"
                    type="text"
                    placeholder="STEI"
                    class="mt-1 w-full rounded-xl border-2 border-control bg-surface px-3 py-2 text-xs text-ink"
                  >
                </div>
              </div>
              <div>
                <label for="new-course-name" class="block text-xs font-bold text-ink">Course Name</label>
                <input
                  id="new-course-name"
                  v-model="newCourseName"
                  type="text"
                  placeholder="Pengembangan Aplikasi Berbasis Web"
                  class="mt-1 w-full rounded-xl border-2 border-control bg-surface px-3 py-2 text-xs text-ink"
                >
              </div>
              <div>
                <label for="new-course-tagline" class="block text-xs font-bold text-ink">Club Tagline</label>
                <input
                  id="new-course-tagline"
                  v-model="newCourseTagline"
                  type="text"
                  placeholder="Weekly full-stack PWA clinics"
                  class="mt-1 w-full rounded-xl border-2 border-control bg-surface px-3 py-2 text-xs text-ink"
                >
              </div>
              <button type="submit" :disabled="courseBusy" class="btn-tactile btn-cobalt px-4 py-2 text-xs">
                {{ courseBusy ? 'Creating...' : 'Create Course Club' }}
              </button>
            </form>

            <form
              class="space-y-3 rounded-xl border-2 border-line bg-recessed p-4"
              @submit.prevent="handleAddTopic"
            >
              <h3 class="font-display text-sm font-bold text-ink">Append Weekly Syllabus Topic</h3>
              <div class="grid grid-cols-3 gap-2.5">
                <div class="col-span-2">
                  <label for="topic-course" class="block text-xs font-bold text-ink">Course</label>
                  <select
                    id="topic-course"
                    v-model="topicCourseId"
                    class="mt-1 w-full rounded-xl border-2 border-control bg-surface px-3 py-2 text-xs text-ink"
                  >
                    <option v-for="c in courses" :key="c.id" :value="c.id">
                      {{ c.code }} · {{ c.name }}
                    </option>
                  </select>
                </div>
                <div>
                  <label for="topic-week" class="block text-xs font-bold text-ink">Week #</label>
                  <input
                    id="topic-week"
                    v-model.number="topicWeek"
                    type="number"
                    min="1"
                    max="16"
                    class="mt-1 w-full rounded-xl border-2 border-control bg-surface px-3 py-2 text-xs text-ink"
                  >
                </div>
              </div>
              <div>
                <label for="topic-title" class="block text-xs font-bold text-ink">Topic Title</label>
                <input
                  id="topic-title"
                  v-model="topicTitle"
                  type="text"
                  placeholder="Dynamic Programming & Memoization"
                  class="mt-1 w-full rounded-xl border-2 border-control bg-surface px-3 py-2 text-xs text-ink"
                >
              </div>
              <button type="submit" :disabled="topicBusy" class="btn-tactile btn-surface px-4 py-2 text-xs">
                {{ topicBusy ? 'Adding...' : 'Add Syllabus Topic' }}
              </button>
            </form>
          </div>
        </section>

        <!-- Telemetry & Top Courses -->
        <section class="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <div class="quest-card space-y-3 p-5">
            <div class="flex items-center gap-2">
              <ShieldAlert class="h-5 w-5 text-brand" aria-hidden="true" />
              <h2 class="heading-section text-ink">Pilot Telemetry Events</h2>
            </div>
            <p v-if="analytics.telemetryBreakdown.length === 0" class="text-xs text-muted">
              No telemetry events recorded in this window.
            </p>
            <ul v-else class="space-y-2 text-xs">
              <li
                v-for="ev in analytics.telemetryBreakdown"
                :key="ev.eventType"
                class="flex items-center justify-between rounded-xl border border-line bg-recessed px-3 py-2"
              >
                <span class="font-mono font-bold text-ink">{{ ev.eventType }}</span>
                <span class="font-mono text-muted">
                  {{ ev.count }} events{{ ev.avgDurationMs !== null ? ` · avg ${Math.round(ev.avgDurationMs / 1000)}s` : '' }}
                </span>
              </li>
            </ul>
          </div>

          <div class="quest-card space-y-3 p-5">
            <h2 class="heading-section text-ink">Top Active Course Clubs</h2>
            <ul class="space-y-2 text-xs">
              <li
                v-for="course in analytics.topCourses"
                :key="course.courseId"
                class="flex items-center justify-between rounded-xl border border-line bg-recessed px-3 py-2"
              >
                <span class="font-semibold text-ink">{{ course.code }} · {{ course.name }}</span>
                <span class="font-mono text-muted">
                  {{ course.meetCount }} meets · {{ course.checkedInSeats }} check-ins
                </span>
              </li>
            </ul>
          </div>
        </section>
      </template>
    </template>
  </div>
</template>
