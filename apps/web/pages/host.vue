<script setup lang="ts">
import {
  ComfortTag,
  type CourseWithTopics,
  Gender,
  MAX_PDF_BYTES,
  type McqOption,
  type MeetDetailSummary,
  type PodLiveItem,
  type PodLiveResponse,
  type PodScheduleResponse,
  type PodSlotItem,
  type PresignPdfUploadResponse,
  StudyVibePreset,
  UserRole,
  formatWibDate,
  wibDateTimeToUtc,
} from '@restudy/shared';
import { Calendar, CheckCircle2, Clock, FileUp, Link2, ShieldAlert, Sparkles, Trash2 } from 'lucide-vue-next';
import { extractApiErrorMessage, useApi } from '~/composables/useApi';

useHead({
  title: 'Host Study Meet · Restudy',
});

const route = useRoute();
const auth = useAuthStore();
const { request } = useApi();
const { playTap, playTicketJoin, playError } = useSoundEffects();

interface StagedMaterial {
  id: string;
  type: 'PDF' | 'LINK';
  title: string;
  file?: File;
  externalUrl?: string;
}

interface StartSlotOption {
  startWib: string;
  endWib: string;
  available: boolean;
}

const currentStep = ref<1 | 2 | 3>(1);
const wizardOpenedAt = Date.now();
const loading = ref(true);
const loadError = ref<string | null>(null);
const submitError = ref<string | null>(null);
const submitting = ref(false);

const liveData = ref<PodLiveResponse | null>(null);
const courses = ref<CourseWithTopics[]>([]);
const scheduleData = ref<PodScheduleResponse | null>(null);
const scheduleLoading = ref(false);

const selectedPodId = ref<string>(typeof route.query.podId === 'string' ? route.query.podId : '');
const selectedDate = ref<string>(
  typeof route.query.date === 'string'
    ? route.query.date
    : formatWibDate(new Date(Date.now() + 86_400_000)),
);
const durationMinutes = ref<60 | 90 | 120>(90);
const selectedStartWib = ref<string>('');

const selectedCourseId = ref<string>('');
const selectedVibePreset = ref<StudyVibePreset>(StudyVibePreset.EXAM_DRILL);
const title = ref('');
const goalNote = ref('');
const selectedTopicIds = ref<string[]>([]);

const stagedMaterials = ref<StagedMaterial[]>([]);
const newLinkTitle = ref('');
const newLinkUrl = ref('');
const materialError = ref<string | null>(null);

const seatLimit = ref<number>(4);
const selectedComfortTags = ref<ComfortTag[]>([]);
const isClubFeatured = ref(false);

const mcqTopicId = ref<string>('');
const mcqQuestionText = ref('');
const mcqOptionA = ref('');
const mcqOptionB = ref('');
const mcqOptionC = ref('');
const mcqOptionD = ref('');
const mcqCorrectOption = ref<McqOption>('A');
const mcqExplanation = ref('');

const dateChoices = computed(() => {
  const list: Array<{ value: string; label: string; short: string }> = [];
  const base = Date.now();
  for (let offset = 0; offset < 7; offset += 1) {
    const dt = new Date(base + offset * 86_400_000);
    const ymd = formatWibDate(dt);
    const label =
      offset === 0
        ? 'Today'
        : offset === 1
          ? 'Tomorrow'
          : new Intl.DateTimeFormat('en-US', {
              weekday: 'short',
              timeZone: 'Asia/Jakarta',
            }).format(dt);
    list.push({ value: ymd, label, short: ymd.slice(5) });
  }
  return list;
});

const selectedPod = computed(() =>
  liveData.value?.pods.find((p: PodLiveItem) => p.id === selectedPodId.value) ?? null,
);

const selectedCourse = computed(() =>
  courses.value.find((c: CourseWithTopics) => c.id === selectedCourseId.value) ?? null,
);

const cooldownActive = computed(() => {
  if (!auth.user?.bookingCooldownUntil) return false;
  return new Date(auth.user.bookingCooldownUntil) > new Date();
});

const canFeatureMeet = computed(
  () => auth.user?.role === UserRole.CLUB_LEADER || auth.user?.role === UserRole.PEER_MENTOR,
);

const canUseGirlsOnly = computed(() => auth.user?.gender === Gender.FEMALE);
const canUseMentorTag = computed(() => auth.user?.role === UserRole.PEER_MENTOR);

const contiguousStartOptions = computed<StartSlotOption[]>(() => {
  if (!scheduleData.value) return [];
  const slots = scheduleData.value.slots;
  const needed = durationMinutes.value / 30;
  const nowMs = Date.now();
  const options: StartSlotOption[] = [];

  for (let i = 0; i <= slots.length - needed; i += 1) {
    const windowSlice = slots.slice(i, i + needed);
    const startSlot = windowSlice[0]!;
    const endSlot = windowSlice[windowSlice.length - 1]!;
    const isFuture = new Date(startSlot.startUtc).getTime() > nowMs + 5 * 60_000;
    const allOpen = windowSlice.every((s: PodSlotItem) => s.state === 'AVAILABLE');
    options.push({
      startWib: startSlot.startWib,
      endWib: endSlot.endWib,
      available: isFuture && allOpen,
    });
  }
  return options;
});

const selectedEndWib = computed(() => {
  const match = contiguousStartOptions.value.find(
    (opt: StartSlotOption) => opt.startWib === selectedStartWib.value,
  );
  return match?.endWib ?? '';
});

function formatVibeLabel(vibe: StudyVibePreset): string {
  switch (vibe) {
    case StudyVibePreset.EXAM_DRILL:
      return 'Exam Drill';
    case StudyVibePreset.HOMEWORK_JAM:
      return 'Homework Jam';
    case StudyVibePreset.CONCEPT_REVIEW:
      return 'Concept Review';
    case StudyVibePreset.SILENT_SPRINT:
      return 'Silent Sprint';
  }
}

function suggestDefaultTitle(): string {
  const code = selectedCourse.value?.code ?? 'Study';
  return `${code} ${formatVibeLabel(selectedVibePreset.value)}`;
}

function syncValidStartSlot(): void {
  const current = contiguousStartOptions.value.find(
    (opt: StartSlotOption) => opt.startWib === selectedStartWib.value && opt.available,
  );
  if (current) return;
  const firstOpen = contiguousStartOptions.value.find((opt: StartSlotOption) => opt.available);
  selectedStartWib.value = firstOpen?.startWib ?? '';
}

async function fetchSchedule(): Promise<void> {
  if (!selectedPodId.value) return;
  scheduleLoading.value = true;
  try {
    scheduleData.value = await request<PodScheduleResponse>(
      `/pods/${selectedPodId.value}/schedule?date=${encodeURIComponent(selectedDate.value)}`,
    );
    syncValidStartSlot();
  } catch (err: unknown) {
    loadError.value = extractApiErrorMessage(err, 'Could not load pod slot schedule.');
  } finally {
    scheduleLoading.value = false;
  }
}

async function loadInitial(): Promise<void> {
  loading.value = true;
  loadError.value = null;
  try {
    const [podsResp, courseList] = await Promise.all([
      request<PodLiveResponse>('/pods/live'),
      request<CourseWithTopics[]>('/courses'),
    ]);
    liveData.value = podsResp;
    courses.value = courseList;

    if (!selectedPodId.value) {
      const openPod = podsResp.pods.find((p: PodLiveItem) => !p.isMaintenance) ?? podsResp.pods[0];
      selectedPodId.value = openPod?.id ?? '';
    }
    if (selectedPod.value) {
      seatLimit.value = Math.min(4, selectedPod.value.capacity);
    }

    const firstEnrolled = courseList.find((c: CourseWithTopics) =>
      auth.user?.enrolledCourseIds.includes(c.id),
    );
    selectedCourseId.value = firstEnrolled?.id ?? courseList[0]?.id ?? '';
    if (selectedCourse.value?.topics.length) {
      selectedTopicIds.value = [selectedCourse.value.topics[0]!.id];
      mcqTopicId.value = selectedCourse.value.topics[0]!.id;
    }
    title.value = suggestDefaultTitle();

    await fetchSchedule();
  } catch (err: unknown) {
    loadError.value = extractApiErrorMessage(err, 'Unable to initialize Study Meet Wizard.');
  } finally {
    loading.value = false;
  }
}

watch(selectedPod, (nextPod: PodLiveItem | null) => {
  if (nextPod && seatLimit.value > nextPod.capacity) {
    seatLimit.value = nextPod.capacity;
  }
});

watch(durationMinutes, () => {
  syncValidStartSlot();
});

watch(selectedCourseId, () => {
  const course = selectedCourse.value;
  if (!course) return;
  if (course.topics.length > 0) {
    selectedTopicIds.value = [course.topics[0]!.id];
    mcqTopicId.value = course.topics[0]!.id;
  } else {
    selectedTopicIds.value = [];
    mcqTopicId.value = '';
  }
  if (!title.value.trim() || title.value.endsWith('Drill') || title.value.endsWith('Jam') || title.value.endsWith('Review') || title.value.endsWith('Sprint')) {
    title.value = suggestDefaultTitle();
  }
});

function selectVibe(vibe: StudyVibePreset): void {
  playTap();
  const prevSuggested = suggestDefaultTitle();
  selectedVibePreset.value = vibe;
  if (!title.value.trim() || title.value.trim() === prevSuggested) {
    title.value = suggestDefaultTitle();
  }
}

function selectPodCard(podId: string): void {
  playTap();
  selectedPodId.value = podId;
  void fetchSchedule();
}

function selectDateChip(ymd: string): void {
  playTap();
  selectedDate.value = ymd;
  void fetchSchedule();
}

function onPdfSelected(event: Event): void {
  materialError.value = null;
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  if (!file) return;

  if (stagedMaterials.value.length >= 3) {
    materialError.value = 'Maximum 3 materials can be pinned per meet.';
    return;
  }
  if (file.type !== 'application/pdf' && !file.name.toLowerCase().endsWith('.pdf')) {
    materialError.value = 'Only PDF documents are accepted.';
    return;
  }
  if (file.size <= 0 || file.size > MAX_PDF_BYTES) {
    materialError.value = 'PDF file must be between 1 byte and 10 MB.';
    return;
  }

  stagedMaterials.value.push({
    id: `${Date.now()}-${Math.random()}`,
    type: 'PDF',
    title: file.name.replace(/\.pdf$/i, '').slice(0, 120) || 'Study Notes PDF',
    file,
  });
  playTap();
}

function addExternalLink(): void {
  materialError.value = null;
  if (stagedMaterials.value.length >= 3) {
    materialError.value = 'Maximum 3 materials can be pinned per meet.';
    return;
  }
  const cleanTitle = newLinkTitle.value.trim();
  const cleanUrl = newLinkUrl.value.trim();
  if (cleanTitle.length < 2) {
    materialError.value = 'Enter a short material title.';
    return;
  }
  if (!cleanUrl.startsWith('https://')) {
    materialError.value = 'External study links must start with https://';
    return;
  }
  stagedMaterials.value.push({
    id: `${Date.now()}-${Math.random()}`,
    type: 'LINK',
    title: cleanTitle,
    externalUrl: cleanUrl,
  });
  newLinkTitle.value = '';
  newLinkUrl.value = '';
  playTap();
}

function removeStagedMaterial(id: string): void {
  stagedMaterials.value = stagedMaterials.value.filter((item: StagedMaterial) => item.id !== id);
  playTap();
}

function goStep(step: 1 | 2 | 3): void {
  submitError.value = null;
  if (step === 2 && !selectedStartWib.value) {
    submitError.value = 'Choose an open pod and available WIB time slot before continuing.';
    playError();
    return;
  }
  if (step === 3 && (title.value.trim().length < 4 || selectedTopicIds.value.length === 0)) {
    submitError.value = 'Enter a meet title (min 4 chars) and select 1 to 5 syllabus topics.';
    playError();
    return;
  }
  playTap();
  currentStep.value = step;
}

async function submitMeet(): Promise<void> {
  submitError.value = null;

  if (!selectedStartWib.value || !selectedEndWib.value) {
    submitError.value = 'Please pick an available WIB time slot in Step 1.';
    currentStep.value = 1;
    playError();
    return;
  }
  if (title.value.trim().length < 4 || selectedTopicIds.value.length === 0) {
    submitError.value = 'Provide a meet title and 1 to 5 syllabus topics in Step 2.';
    currentStep.value = 2;
    playError();
    return;
  }
  if (mcqQuestionText.value.trim().length < 15) {
    submitError.value = 'Seed MCQ question must be at least 15 characters long.';
    playError();
    return;
  }

  const options = [
    mcqOptionA.value.trim(),
    mcqOptionB.value.trim(),
    mcqOptionC.value.trim(),
    mcqOptionD.value.trim(),
  ];
  if (options.some((o) => o.length === 0)) {
    submitError.value = 'Fill in all four MCQ answer choices (A, B, C, D).';
    playError();
    return;
  }
  if (new Set(options.map((o) => o.toLowerCase())).size !== 4) {
    submitError.value = 'All four MCQ options (A, B, C, D) must be distinct.';
    playError();
    return;
  }

  submitting.value = true;
  try {
    const startUtc = wibDateTimeToUtc(selectedDate.value, selectedStartWib.value).toISOString();
    const endUtc = wibDateTimeToUtc(selectedDate.value, selectedEndWib.value).toISOString();

    const created = await request<MeetDetailSummary>('/meets', {
      method: 'POST',
      body: {
        podId: selectedPodId.value,
        courseId: selectedCourseId.value,
        title: title.value.trim(),
        goalNote: goalNote.value.trim() || null,
        startTime: startUtc,
        endTime: endUtc,
        seatLimit: seatLimit.value,
        comfortTags: selectedComfortTags.value,
        vibePreset: selectedVibePreset.value,
        isClubFeatured: canFeatureMeet.value ? isClubFeatured.value : false,
        syllabusTopicIds: selectedTopicIds.value.slice(0, 5),
        initialMcq: {
          syllabusTopicId: mcqTopicId.value || selectedTopicIds.value[0] || null,
          questionText: mcqQuestionText.value.trim(),
          optionA: options[0],
          optionB: options[1],
          optionC: options[2],
          optionD: options[3],
          correctOption: mcqCorrectOption.value,
          explanation: mcqExplanation.value.trim() || null,
        },
      },
    });

    for (const mat of stagedMaterials.value) {
      if (mat.type === 'PDF' && mat.file) {
        const presign = await request<PresignPdfUploadResponse>(
          `/meets/${created.id}/materials/presign`,
          {
            method: 'POST',
            body: {
              filename: mat.file.name,
              contentType: 'application/pdf',
              sizeBytes: mat.file.size,
            },
          },
        );
        const putRes = await fetch(presign.uploadUrl, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/pdf' },
          body: mat.file,
        });
        if (putRes.ok) {
          await request(`/meets/${created.id}/materials`, {
            method: 'POST',
            body: {
              type: 'PDF',
              title: mat.title,
              fileKey: presign.fileKey,
            },
          });
        }
      } else if (mat.type === 'LINK' && mat.externalUrl) {
        await request(`/meets/${created.id}/materials`, {
          method: 'POST',
          body: {
            type: 'LINK',
            title: mat.title,
            externalUrl: mat.externalUrl,
          },
        });
      }
    }

    void request('/telemetry/events', {
      method: 'POST',
      body: {
        meetId: created.id,
        eventType: 'host_wizard_completed',
        durationMs: Math.max(0, Date.now() - wizardOpenedAt),
        metadata: {
          courseId: selectedCourseId.value,
          vibePreset: selectedVibePreset.value,
        },
      },
    }).catch(() => undefined);

    playTicketJoin();
    await navigateTo(`/meets/${created.id}`);
  } catch (err: unknown) {
    submitError.value = extractApiErrorMessage(err, 'Could not create study meet.');
    playError();
  } finally {
    submitting.value = false;
  }
}

onMounted(() => {
  void loadInitial();
});
</script>

<template>
  <div class="mx-auto max-w-4xl space-y-6">
    <header class="quest-card flex flex-wrap items-center justify-between gap-4 p-5">
      <div class="flex items-center gap-4">
        <div class="hidden shrink-0 overflow-hidden rounded-2xl border-2 border-line bg-[#FFFDF7] p-1 sm:block">
          <img
            src="/illustrations/host-wizard-launch.webp"
            alt=""
            width="80"
            height="80"
            class="h-20 w-20 rounded-xl object-cover"
          >
        </div>
        <div class="space-y-1">
          <h1 class="heading-page text-ink">Host a Study Meet</h1>
          <p class="text-sm text-muted">
            Reserve a Labtek V pod, set your club study agenda, and lock Seat #1 in 3 quick steps.
          </p>
        </div>
      </div>

      <NuxtLink to="/rooms" class="btn-tactile btn-surface px-4 py-2 text-xs">
        Inspect 8-Pod Board
      </NuxtLink>
    </header>

    <div
      v-if="auth.isStaff"
      role="status"
      class="quest-card flex flex-wrap items-center justify-between gap-4 border-[var(--status-grace-border)] bg-[var(--status-grace-bg)] p-5 text-sm text-[var(--status-grace-ink)]"
    >
      <div class="space-y-1">
        <p class="font-display text-base font-bold">Campus Venue Admin accounts cannot host student meets</p>
        <p class="text-xs">Use Staff Admin to place room blocks or toggle maintenance locks, or sign in as a student or Club Captain.</p>
      </div>
      <NuxtLink to="/admin" class="btn-tactile btn-surface px-4 py-2 text-xs">
        Open Staff Admin
      </NuxtLink>
    </div>

    <div
      v-else-if="cooldownActive"
      role="alert"
      class="quest-card flex items-start gap-3 border-[var(--status-occupied-border)] bg-[var(--status-occupied-bg)] p-5 text-sm text-[var(--status-occupied-ink)]"
    >
      <ShieldAlert class="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
      <div class="space-y-1">
        <p class="font-display text-base font-bold">Hosting cooldown active</p>
        <p class="text-xs">
          Your account has an active no-show cooldown until {{ auth.user?.bookingCooldownUntil }}. Hosting unlocks automatically once it expires.
        </p>
      </div>
    </div>

    <div v-else-if="loading" class="quest-card p-6 text-sm text-muted">
      Loading pod availability and course clubs...
    </div>

    <div
      v-else-if="loadError"
      role="alert"
      class="quest-card flex flex-wrap items-center justify-between gap-3 border-[var(--status-occupied-border)] bg-[var(--status-occupied-bg)] p-6 text-sm text-[var(--status-occupied-ink)]"
    >
      <span>{{ loadError }}</span>
      <button type="button" class="btn-tactile btn-surface px-4 py-2 text-xs" @click="loadInitial">
        Retry
      </button>
    </div>

    <template v-else-if="liveData">
      <!-- 3-Step Tactile Progress Stepper -->
      <nav aria-label="Wizard steps" class="grid grid-cols-3 gap-2.5">
        <button
          v-for="step in [
            { id: 1 as const, label: '1. Pod & Time' },
            { id: 2 as const, label: '2. Club & Topics' },
            { id: 3 as const, label: '3. Seats & MCQ' },
          ]"
          :key="step.id"
          type="button"
          class="chip-tactile w-full py-2.5 text-xs font-bold"
          :aria-pressed="currentStep === step.id"
          @click="goStep(step.id)"
        >
          {{ step.label }}
        </button>
      </nav>

      <!-- Live Card Preview Strip -->
      <aside aria-label="Live meet card preview" class="quest-card flex flex-wrap items-center justify-between gap-3 bg-recessed px-5 py-3.5 text-xs">
        <div class="flex flex-wrap items-center gap-2">
          <span class="rounded-md border border-brand bg-brand-soft px-2 py-0.5 font-mono font-bold text-ink">
            {{ selectedCourse?.code ?? 'COURSE' }}
          </span>
          <span class="font-display text-sm font-bold text-ink">
            {{ title.trim() || 'Untitled Study Meet' }}
          </span>
        </div>
        <div class="flex flex-wrap items-center gap-2 font-mono text-muted">
          <span>{{ selectedPod?.code ?? 'POD' }}</span>
          <span>·</span>
          <span>{{ selectedDate }}</span>
          <span>·</span>
          <span>{{ selectedStartWib ? `${selectedStartWib}-${selectedEndWib} WIB` : 'Pick time slot' }}</span>
          <span>·</span>
          <span>{{ seatLimit }} seats</span>
        </div>
      </aside>

      <div
        v-if="submitError"
        role="alert"
        class="rounded-xl border-2 border-[var(--status-occupied-border)] bg-[var(--status-occupied-bg)] px-4 py-3 text-sm font-semibold text-[var(--status-occupied-ink)]"
      >
        {{ submitError }}
      </div>

      <!-- STEP 1: POD, WIB DATE & TIME -->
      <section v-show="currentStep === 1" class="quest-card space-y-5 p-5 sm:p-6">
        <div class="space-y-2">
          <h2 class="heading-section text-ink">Pick WIB Date (7-Day Window)</h2>
          <div class="flex items-center gap-2 overflow-x-auto pb-1">
            <Calendar class="h-4 w-4 shrink-0 text-muted" aria-hidden="true" />
            <button
              v-for="day in dateChoices"
              :key="day.value"
              type="button"
              class="chip-tactile shrink-0 flex-col px-3 py-1.5 text-center"
              :aria-pressed="selectedDate === day.value"
              @click="selectDateChip(day.value)"
            >
              <span class="font-display text-xs font-bold">{{ day.label }}</span>
              <span class="font-mono text-[10px] opacity-85">{{ day.short }}</span>
            </button>
          </div>
        </div>

        <div class="space-y-2">
          <h2 class="heading-section text-ink">Select Discussion Pod (Labtek V)</h2>
          <div class="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            <button
              v-for="pod in liveData.pods"
              :key="pod.id"
              type="button"
              :disabled="pod.isMaintenance"
              class="choice-tile flex flex-col items-start gap-1 p-3 text-left"
              :class="selectedPodId === pod.id ? 'is-selected' : ''"
              @click="selectPodCard(pod.id)"
            >
              <span class="font-mono text-xs font-bold text-ink">{{ pod.code }}</span>
              <span class="text-xs font-semibold text-muted">{{ pod.capacity }} seats</span>
              <span
                class="rounded px-1.5 py-0.5 font-mono text-[10px] font-bold"
                :style="{
                  backgroundColor: pod.isMaintenance ? 'var(--status-maint-bg)' : 'var(--status-available-bg)',
                  color: pod.isMaintenance ? 'var(--status-maint-ink)' : 'var(--status-available-ink)',
                }"
              >
                {{ pod.isMaintenance ? 'MAINTENANCE' : 'OPEN' }}
              </span>
            </button>
          </div>
        </div>

        <div class="space-y-2">
          <h2 class="heading-section text-ink">Session Duration</h2>
          <div class="flex flex-wrap gap-2.5">
            <button
              v-for="dur in [60, 90, 120] as const"
              :key="dur"
              type="button"
              class="chip-tactile px-4 py-2 text-xs font-bold"
              :aria-pressed="durationMinutes === dur"
              @click="durationMinutes = dur; playTap()"
            >
              <Clock class="h-3.5 w-3.5" aria-hidden="true" />
              <span>{{ dur }} minutes</span>
            </button>
          </div>
        </div>

        <div class="space-y-2.5">
          <div class="flex flex-wrap items-baseline justify-between gap-2">
            <h2 class="heading-section text-ink">Choose Start Time ({{ selectedDate }} WIB)</h2>
            <span class="font-mono text-xs text-muted">Campus hours 09:00 to 18:00 WIB</span>
          </div>

          <div v-if="scheduleLoading" class="rounded-xl border border-line bg-recessed p-4 text-xs text-muted">
            Refreshing 30-minute WIB pod grid...
          </div>

          <div v-else class="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <button
              v-for="opt in contiguousStartOptions"
              :key="opt.startWib"
              type="button"
              :disabled="!opt.available"
              class="chip-tactile justify-between px-3 py-2 font-mono text-xs font-bold"
              :class="!opt.available ? 'opacity-45' : ''"
              :aria-pressed="selectedStartWib === opt.startWib"
              @click="selectedStartWib = opt.startWib; playTap()"
            >
              <span>{{ opt.startWib }}-{{ opt.endWib }}</span>
            </button>
          </div>
        </div>

        <div class="flex justify-end pt-2">
          <button type="button" class="btn-tactile btn-cobalt px-6 py-2.5 text-sm" @click="goStep(2)">
            Next: Club &amp; Syllabus
          </button>
        </div>
      </section>

      <!-- STEP 2: COURSE CLUB, VIBE, TOPICS & MATERIALS -->
      <section v-show="currentStep === 2" class="quest-card space-y-5 p-5 sm:p-6">
        <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div class="space-y-1.5">
            <label for="wizard-course" class="block text-xs font-bold text-ink">Course Study Club</label>
            <select id="wizard-course" v-model="selectedCourseId" class="field-input text-sm">
              <option v-for="course in courses" :key="course.id" :value="course.id">
                {{ course.code }} · {{ course.clubName }}
              </option>
            </select>
          </div>

          <div class="space-y-1.5">
            <span class="block text-xs font-bold text-ink">Session Vibe</span>
            <div class="grid grid-cols-2 gap-2">
              <button
                v-for="vibe in [
                  StudyVibePreset.EXAM_DRILL,
                  StudyVibePreset.HOMEWORK_JAM,
                  StudyVibePreset.CONCEPT_REVIEW,
                  StudyVibePreset.SILENT_SPRINT,
                ]"
                :key="vibe"
                type="button"
                class="chip-tactile px-2.5 py-2 text-xs font-bold"
                :aria-pressed="selectedVibePreset === vibe"
                @click="selectVibe(vibe)"
              >
                {{ formatVibeLabel(vibe) }}
              </button>
            </div>
          </div>
        </div>

        <div class="space-y-1.5">
          <label for="wizard-title" class="block text-xs font-bold text-ink">Study Meet Title</label>
          <input
            id="wizard-title"
            v-model="title"
            type="text"
            maxlength="160"
            placeholder="e.g. IF2110 Past UTS Graph & Tree Drill"
            class="field-input text-sm"
          >
        </div>

        <div class="space-y-1.5">
          <label for="wizard-goal" class="block text-xs font-bold text-ink">Session Goal Note (optional)</label>
          <textarea
            id="wizard-goal"
            v-model="goalNote"
            rows="2"
            maxlength="500"
            placeholder="Describe what your group wants to finish before quiz time."
            class="field-input text-sm"
          />
        </div>

        <div class="space-y-2">
          <div class="flex items-baseline justify-between gap-2">
            <h2 class="heading-section text-ink">Target Syllabus Topics (pick 1 to 5)</h2>
            <span class="font-mono text-xs text-muted">{{ selectedTopicIds.length }}/5 selected</span>
          </div>
          <ul v-if="selectedCourse" class="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <li v-for="topic in selectedCourse.topics" :key="topic.id">
              <label
                class="choice-tile flex items-start gap-2.5 p-3 text-xs"
                :class="selectedTopicIds.includes(topic.id) ? 'is-selected' : ''"
              >
                <input
                  v-model="selectedTopicIds"
                  type="checkbox"
                  :value="topic.id"
                  :disabled="!selectedTopicIds.includes(topic.id) && selectedTopicIds.length >= 5"
                  class="mt-0.5 h-4 w-4 shrink-0"
                  @change="playTap"
                >
                <span class="min-w-0 flex-1 font-semibold text-ink">
                  <span class="font-mono text-muted">W{{ topic.weekNumber }} · </span>{{ topic.title }}
                </span>
              </label>
            </li>
          </ul>
        </div>

        <div class="space-y-3 rounded-2xl border-2 border-line bg-recessed p-4">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <h3 class="font-display text-sm font-bold text-ink">Pin Study Materials (optional, max 3)</h3>
            <span class="font-mono text-xs text-muted">{{ stagedMaterials.length }}/3 attached</span>
          </div>

          <p
            v-if="materialError"
            role="alert"
            class="rounded-lg border border-[var(--status-occupied-border)] bg-[var(--status-occupied-bg)] px-3 py-2 text-xs font-semibold text-[var(--status-occupied-ink)]"
          >
            {{ materialError }}
          </p>

          <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label class="btn-tactile btn-surface cursor-pointer justify-center px-3 py-2 text-xs">
              <FileUp class="h-4 w-4" aria-hidden="true" />
              <span>Attach PDF (max 10 MB)</span>
              <input type="file" accept="application/pdf,.pdf" class="sr-only" @change="onPdfSelected">
            </label>

            <div class="flex gap-2">
              <input
                v-model="newLinkTitle"
                type="text"
                aria-label="External link title"
                placeholder="Link title"
                class="field-input min-w-0 flex-1 py-2 text-xs"
              >
              <input
                v-model="newLinkUrl"
                type="url"
                aria-label="External link URL"
                placeholder="https://..."
                class="field-input min-w-0 flex-1 py-2 text-xs"
              >
              <button
                type="button"
                class="btn-tactile btn-surface shrink-0 px-3 py-2 text-xs"
                @click="addExternalLink"
              >
                <Link2 class="h-4 w-4" aria-hidden="true" />
                <span>Add</span>
              </button>
            </div>
          </div>

          <ul v-if="stagedMaterials.length > 0" class="space-y-1.5">
            <li
              v-for="mat in stagedMaterials"
              :key="mat.id"
              class="flex items-center justify-between gap-2 rounded-xl border border-line bg-surface px-3 py-2 text-xs"
            >
              <span class="truncate font-semibold text-ink">
                [{{ mat.type }}] {{ mat.title }}
              </span>
              <button
                type="button"
                class="rounded-lg p-1.5 text-muted hover:text-ink"
                :aria-label="`Remove ${mat.title}`"
                @click="removeStagedMaterial(mat.id)"
              >
                <Trash2 class="h-4 w-4" aria-hidden="true" />
              </button>
            </li>
          </ul>
        </div>

        <div class="flex flex-wrap items-center justify-between gap-3 pt-2">
          <button type="button" class="btn-tactile btn-surface px-5 py-2.5 text-sm" @click="goStep(1)">
            Back
          </button>
          <button type="button" class="btn-tactile btn-cobalt px-6 py-2.5 text-sm" @click="goStep(3)">
            Next: Seats &amp; Host MCQ
          </button>
        </div>
      </section>

      <!-- STEP 3: SEATS, COMFORT RULES & INITIAL MCQ -->
      <section v-show="currentStep === 3" class="quest-card space-y-5 p-5 sm:p-6">
        <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div class="space-y-2">
            <span class="block text-xs font-bold text-ink">
              Seat Limit (min 2, max {{ selectedPod?.capacity ?? 6 }} for {{ selectedPod?.code }})
            </span>
            <div class="flex flex-wrap gap-2">
              <button
                v-for="n in Array.from({ length: Math.max(1, (selectedPod?.capacity ?? 4) - 1) }, (_, idx) => idx + 2)"
                :key="n"
                type="button"
                class="chip-tactile px-4 py-2 font-mono text-xs font-bold"
                :aria-pressed="seatLimit === n"
                @click="seatLimit = n; playTap()"
              >
                {{ n }} seats
              </button>
            </div>
          </div>

          <div v-if="canFeatureMeet" class="space-y-2">
            <span class="block text-xs font-bold text-ink">Club Highlight</span>
            <label class="choice-tile flex items-center gap-2.5 p-3 text-xs font-bold" :class="isClubFeatured ? 'is-selected' : ''">
              <input v-model="isClubFeatured" type="checkbox" class="h-4 w-4" @change="playTap">
              <Sparkles class="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Mark as Official Club Meet</span>
            </label>
          </div>
        </div>

        <div class="space-y-2">
          <h2 class="heading-section text-ink">Comfort Filters</h2>
          <div class="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
            <label
              class="choice-tile flex items-start gap-2.5 p-3 text-xs"
              :class="[
                selectedComfortTags.includes(ComfortTag.SILENT_FOCUS) ? 'is-selected' : '',
              ]"
            >
              <input
                v-model="selectedComfortTags"
                type="checkbox"
                :value="ComfortTag.SILENT_FOCUS"
                class="mt-0.5 h-4 w-4"
                @change="playTap"
              >
              <span>
                <strong class="block text-ink">Silent Focus</strong>
                <span class="text-muted">Quiet solo work sprint in one pod.</span>
              </span>
            </label>

            <label
              class="choice-tile flex items-start gap-2.5 p-3 text-xs"
              :class="[
                selectedComfortTags.includes(ComfortTag.GIRLS_ONLY) ? 'is-selected' : '',
                !canUseGirlsOnly ? 'opacity-60' : '',
              ]"
            >
              <input
                v-model="selectedComfortTags"
                type="checkbox"
                :value="ComfortTag.GIRLS_ONLY"
                :disabled="!canUseGirlsOnly"
                class="mt-0.5 h-4 w-4"
                @change="playTap"
              >
              <span>
                <strong class="block text-ink">Girls Only</strong>
                <span class="text-muted">
                  {{ canUseGirlsOnly ? 'Verified female students only.' : 'Requires verified female profile.' }}
                </span>
              </span>
            </label>

            <label
              class="choice-tile flex items-start gap-2.5 p-3 text-xs"
              :class="[
                selectedComfortTags.includes(ComfortTag.PEER_MENTOR_ASSISTED) ? 'is-selected' : '',
                !canUseMentorTag ? 'opacity-60' : '',
              ]"
            >
              <input
                v-model="selectedComfortTags"
                type="checkbox"
                :value="ComfortTag.PEER_MENTOR_ASSISTED"
                :disabled="!canUseMentorTag"
                class="mt-0.5 h-4 w-4"
                @change="playTap"
              >
              <span>
                <strong class="block text-ink">Peer-Mentor Assisted</strong>
                <span class="text-muted">
                  {{ canUseMentorTag ? 'Guided tutor clinic badge.' : 'Requires Peer Mentor role.' }}
                </span>
              </span>
            </label>
          </div>
        </div>

        <!-- Host Initial Seed MCQ -->
        <div class="space-y-3 rounded-2xl border-2 border-line bg-recessed p-4">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <h2 class="heading-section text-ink">Host Ticket MCQ (Seeds Final Quiz)</h2>
            <span class="rounded-md border border-line bg-surface px-2 py-0.5 font-mono text-[11px] font-semibold text-muted">
              Required · Host auto-claims Seat #1
            </span>
          </div>

          <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div class="space-y-1">
              <label for="host-mcq-topic" class="block text-xs font-bold text-ink">Linked Syllabus Topic</label>
              <select id="host-mcq-topic" v-model="mcqTopicId" class="field-input py-2 text-xs">
                <option v-for="t in selectedCourse?.topics ?? []" :key="t.id" :value="t.id">
                  Week {{ t.weekNumber }}: {{ t.title }}
                </option>
              </select>
            </div>

            <div class="space-y-1">
              <label for="host-mcq-correct" class="block text-xs font-bold text-ink">Correct Option</label>
              <select id="host-mcq-correct" v-model="mcqCorrectOption" class="field-input py-2 text-xs">
                <option value="A">Option A</option>
                <option value="B">Option B</option>
                <option value="C">Option C</option>
                <option value="D">Option D</option>
              </select>
            </div>
          </div>

          <div class="space-y-1">
            <label for="host-mcq-question" class="block text-xs font-bold text-ink">Question Text (min 15 chars)</label>
            <textarea
              id="host-mcq-question"
              v-model="mcqQuestionText"
              rows="2"
              placeholder="Write 1 practice MCQ peers will answer in the final 10-minute quiz."
              class="field-input text-sm"
            />
          </div>

          <div class="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <input v-model="mcqOptionA" type="text" aria-label="Option A" placeholder="Option A" class="field-input py-2 text-xs">
            <input v-model="mcqOptionB" type="text" aria-label="Option B" placeholder="Option B" class="field-input py-2 text-xs">
            <input v-model="mcqOptionC" type="text" aria-label="Option C" placeholder="Option C" class="field-input py-2 text-xs">
            <input v-model="mcqOptionD" type="text" aria-label="Option D" placeholder="Option D" class="field-input py-2 text-xs">
          </div>

          <div class="space-y-1">
            <label for="host-mcq-expl" class="block text-xs font-bold text-ink">Short Explanation (optional)</label>
            <input
              id="host-mcq-expl"
              v-model="mcqExplanation"
              type="text"
              maxlength="300"
              placeholder="Why is this option correct?"
              class="field-input py-2 text-xs"
            >
          </div>
        </div>

        <div class="flex flex-wrap items-center justify-between gap-3 pt-2">
          <button type="button" class="btn-tactile btn-surface px-5 py-2.5 text-sm" @click="goStep(2)">
            Back
          </button>
          <button
            type="button"
            :disabled="submitting"
            class="btn-tactile btn-cobalt px-6 py-2.5 text-sm"
            @click="submitMeet"
          >
            <CheckCircle2 class="h-4 w-4" aria-hidden="true" />
            <span>{{ submitting ? 'Booking Pod & Publishing...' : 'Book Pod & Launch Meet' }}</span>
          </button>
        </div>
      </section>
    </template>
  </div>
</template>
