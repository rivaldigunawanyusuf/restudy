<script setup lang="ts">
import {
  ComfortTag,
  MAX_PDF_BYTES,
  type McqOption,
  type MeetDetailSummary,
  type JoinMeetResponse,
  type LeaveMeetResponse,
  type MeetCheckinRecordedPayload,
  type MeetSeatUpdatedPayload,
  type MeetStateChangedPayload,
  type PresignPdfUploadResponse,
  SOCKET_EVENTS,
  StudyVibePreset,
  UserRole,
} from '@restudy/shared';
import {
  CheckCircle2,
  Download,
  FileUp,
  Flame,
  Link2,
  Lock,
  QrCode,
  Share2,
  ShieldCheck,
  Sparkles,
  Ticket,
  Users,
} from 'lucide-vue-next';
import { extractApiErrorMessage, useApi } from '~/composables/useApi';

const route = useRoute();
const auth = useAuthStore();
const { request } = useApi();
const { subscribeMeet } = useRealtime();
const { playTap, playTicketJoin, playWaitlist, playSuccess, playError } = useSoundEffects();

const meet = ref<MeetDetailSummary | null>(null);
const loading = ref(true);
const errorMessage = ref<string | null>(null);
const actionFeedback = ref<string | null>(null);
const activeRosterTab = ref<'confirmed' | 'waitlist'>('confirmed');

const mcqDialogRef = ref<HTMLDialogElement | null>(null);
const mcqModalOpenedAt = ref<number>(Date.now());
const joinSubmitting = ref(false);
const joinError = ref<string | null>(null);

const mcqTopicId = ref<string>('');
const mcqQuestionText = ref('');
const mcqOptionA = ref('');
const mcqOptionB = ref('');
const mcqOptionC = ref('');
const mcqOptionD = ref('');
const mcqCorrectOption = ref<McqOption>('A');
const mcqExplanation = ref('');

const leaving = ref(false);
const linkTitle = ref('');
const linkUrl = ref('');
const materialBusy = ref(false);
const materialError = ref<string | null>(null);

useHead(() => ({
  title: meet.value ? `${meet.value.title} · Restudy` : 'Lobby Roster · Restudy',
}));

const openSeatsRemaining = computed(() => {
  if (!meet.value) return 0;
  return Math.max(0, meet.value.seatLimit - meet.value.confirmedCount);
});

const isFullForJoin = computed(() => openSeatsRemaining.value === 0);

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

function formatComfortLabel(tag: ComfortTag): string {
  switch (tag) {
    case ComfortTag.GIRLS_ONLY:
      return 'Girls Only';
    case ComfortTag.SILENT_FOCUS:
      return 'Silent Focus';
    case ComfortTag.PEER_MENTOR_ASSISTED:
      return 'Peer-Mentor Assisted';
  }
}

function formatMemberBadge(role: UserRole, isHost: boolean): string {
  if (isHost) return 'Host';
  if (role === UserRole.CLUB_LEADER) return 'Club Captain';
  if (role === UserRole.PEER_MENTOR) return 'Peer Mentor';
  return 'Member';
}

async function loadMeet(): Promise<void> {
  const id = String(route.params.id ?? '');
  loading.value = true;
  errorMessage.value = null;
  try {
    const data = await request<MeetDetailSummary>(`/meets/${id}`);
    meet.value = data;
    if (!mcqTopicId.value && data.checklist.length > 0) {
      mcqTopicId.value = data.checklist[0]!.syllabusTopicId;
    }
    if (data.eligibility.viewerStatus === 'WAITLISTED') {
      activeRosterTab.value = 'waitlist';
    }
  } catch (err: unknown) {
    errorMessage.value = extractApiErrorMessage(err, 'Unable to load study meet details.');
  } finally {
    loading.value = false;
  }
}

function openMcqModal(): void {
  if (!meet.value?.eligibility.canJoin) return;
  joinError.value = null;
  mcqModalOpenedAt.value = Date.now();
  playTap();
  mcqDialogRef.value?.showModal();
}

function closeMcqModal(): void {
  mcqDialogRef.value?.close();
}

function onDialogBackdropClick(event: MouseEvent): void {
  if (event.target === mcqDialogRef.value) {
    closeMcqModal();
  }
}

async function submitMcqJoin(): Promise<void> {
  if (!meet.value) return;
  joinError.value = null;

  if (mcqQuestionText.value.trim().length < 15) {
    joinError.value = 'Question must be at least 15 characters long.';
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
    joinError.value = 'Fill in all four options (A, B, C, D).';
    playError();
    return;
  }
  if (new Set(options.map((o) => o.toLowerCase())).size !== 4) {
    joinError.value = 'All four MCQ options must be distinct.';
    playError();
    return;
  }

  joinSubmitting.value = true;
  try {
    const res = await request<JoinMeetResponse>(`/meets/${meet.value.id}/join`, {
      method: 'POST',
      body: {
        mcq: {
          syllabusTopicId: mcqTopicId.value || null,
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

    meet.value = res.meet;
    closeMcqModal();

    void request('/telemetry/events', {
      method: 'POST',
      body: {
        meetId: res.meet.id,
        eventType: 'seat_claimed_mcq',
        durationMs: Math.max(0, Date.now() - mcqModalOpenedAt.value),
        metadata: {
          participantStatus: res.participantStatus,
        },
      },
    }).catch(() => undefined);

    if (res.participantStatus === 'CONFIRMED') {
      playTicketJoin();
      activeRosterTab.value = 'confirmed';
      actionFeedback.value = 'Seat confirmed! Your MCQ Ticket has been added to the quiz pool.';
    } else {
      playWaitlist();
      activeRosterTab.value = 'waitlist';
      actionFeedback.value = `Added to Waitlist (#${res.waitlistPosition}). You will promote automatically if a seat opens.`;
    }
  } catch (err: unknown) {
    joinError.value = extractApiErrorMessage(err, 'Failed to submit MCQ Ticket.');
    playError();
  } finally {
    joinSubmitting.value = false;
  }
}

async function handleLeaveOrCancel(): Promise<void> {
  if (!meet.value) return;
  leaving.value = true;
  actionFeedback.value = null;
  try {
    const res = await request<LeaveMeetResponse>(`/meets/${meet.value.id}/leave`, {
      method: 'DELETE',
    });
    playTap();
    if (res.action === 'MEET_CANCELLED') {
      actionFeedback.value =
        res.reliabilityPenaltyApplied > 0
          ? `Meet cancelled inside H-30m (-${res.reliabilityPenaltyApplied} reliability score).`
          : 'Study meet cancelled cleanly with zero reliability penalty.';
      await auth.refreshSession();
    } else {
      actionFeedback.value = 'Seat released. Thank you for freeing your spot in advance.';
    }
    await loadMeet();
  } catch (err: unknown) {
    actionFeedback.value = extractApiErrorMessage(err, 'Unable to update your seat status.');
    playError();
  } finally {
    leaving.value = false;
  }
}

async function shareMeetInvite(): Promise<void> {
  if (!meet.value || !import.meta.client) return;
  const spotsText =
    openSeatsRemaining.value > 0
      ? `${openSeatsRemaining.value} seat${openSeatsRemaining.value === 1 ? '' : 's'} left`
      : 'Waitlist open';
  const shareUrl = window.location.href;
  const inviteText = `[Restudy ${meet.value.course.code}] ${meet.value.title} at ${meet.value.pod.code} (${meet.value.wibDate}, ${meet.value.startTimeWib}-${meet.value.endTimeWib} WIB). ${spotsText}! Join with 1 MCQ: ${shareUrl}`;

  try {
    if (navigator.share) {
      await navigator.share({
        title: meet.value.title,
        text: inviteText,
        url: shareUrl,
      });
    } else if (navigator.clipboard) {
      await navigator.clipboard.writeText(inviteText);
    }
    playWaitlist();
    actionFeedback.value = 'Invite card copied to clipboard. Share it in your class chat!';
  } catch {
    // Ignore aborted native share sheet.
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
    materialError.value = extractApiErrorMessage(err, 'Could not open study material.');
  }
}

async function uploadPdfMaterial(event: Event): Promise<void> {
  if (!meet.value) return;
  materialError.value = null;
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  if (!file) return;

  if (file.type !== 'application/pdf' && !file.name.toLowerCase().endsWith('.pdf')) {
    materialError.value = 'Only PDF files are accepted.';
    return;
  }
  if (file.size <= 0 || file.size > MAX_PDF_BYTES) {
    materialError.value = 'PDF file must be <= 10 MB.';
    return;
  }

  materialBusy.value = true;
  try {
    const presign = await request<PresignPdfUploadResponse>(
      `/meets/${meet.value.id}/materials/presign`,
      {
        method: 'POST',
        body: {
          filename: file.name,
          contentType: 'application/pdf',
          sizeBytes: file.size,
        },
      },
    );
    const putRes = await fetch(presign.uploadUrl, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/pdf' },
      body: file,
    });
    if (!putRes.ok) {
      throw new Error('Object storage upload failed.');
    }
    await request(`/meets/${meet.value.id}/materials`, {
      method: 'POST',
      body: {
        type: 'PDF',
        title: file.name.replace(/\.pdf$/i, '').slice(0, 120) || 'Study Notes PDF',
        fileKey: presign.fileKey,
      },
    });
    playSuccess();
    await loadMeet();
  } catch (err: unknown) {
    materialError.value = extractApiErrorMessage(err, 'Could not upload PDF material.');
    playError();
  } finally {
    materialBusy.value = false;
  }
}

async function addLinkMaterial(): Promise<void> {
  if (!meet.value) return;
  materialError.value = null;
  const cleanTitle = linkTitle.value.trim();
  const cleanUrl = linkUrl.value.trim();
  if (cleanTitle.length < 2) {
    materialError.value = 'Enter a short material title.';
    return;
  }
  if (!cleanUrl.startsWith('https://')) {
    materialError.value = 'Material URL must start with https://';
    return;
  }

  materialBusy.value = true;
  try {
    await request(`/meets/${meet.value.id}/materials`, {
      method: 'POST',
      body: {
        type: 'LINK',
        title: cleanTitle,
        externalUrl: cleanUrl,
      },
    });
    linkTitle.value = '';
    linkUrl.value = '';
    playSuccess();
    await loadMeet();
  } catch (err: unknown) {
    materialError.value = extractApiErrorMessage(err, 'Could not attach study link.');
    playError();
  } finally {
    materialBusy.value = false;
  }
}

let unsubMeet: (() => void) | null = null;

onMounted(() => {
  void loadMeet();
  const id = String(route.params.id ?? '');
  unsubMeet = subscribeMeet(id, (socket) => {
    socket.on(SOCKET_EVENTS.MEET_SEAT_UPDATED, (payload: MeetSeatUpdatedPayload) => {
      if (payload.meetId === id) {
        void loadMeet();
      }
    });
    socket.on(SOCKET_EVENTS.MEET_CHECKIN_RECORDED, (payload: MeetCheckinRecordedPayload) => {
      if (payload.meetId === id) {
        void loadMeet();
      }
    });
    socket.on(SOCKET_EVENTS.MEET_STATE_CHANGED, (payload: MeetStateChangedPayload) => {
      if (payload.meetId === id && meet.value) {
        meet.value.status = payload.status;
      }
    });
  });
});

onBeforeUnmount(() => {
  unsubMeet?.();
});
</script>

<template>
  <div class="mx-auto max-w-3xl space-y-6">
    <nav aria-label="Breadcrumb" class="flex flex-wrap items-center justify-between gap-2">
      <NuxtLink to="/" class="btn-tactile btn-surface px-4 py-2 text-xs">
        Back to Explore Clubs
      </NuxtLink>

      <button
        v-if="meet"
        type="button"
        class="btn-tactile btn-surface px-4 py-2 text-xs"
        @click="shareMeetInvite"
      >
        <Share2 class="h-3.5 w-3.5" aria-hidden="true" />
        <span>Share Invite</span>
      </button>
    </nav>

    <div
      v-if="actionFeedback"
      role="status"
      class="quest-card border-[var(--status-available-border)] bg-[var(--status-available-bg)] px-4 py-3 text-sm font-semibold text-[var(--status-available-ink)]"
    >
      {{ actionFeedback }}
    </div>

    <div v-if="loading" class="quest-card p-6 text-sm text-muted">
      Loading live study roster...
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

    <article v-else-if="meet" class="ticket-card">
      <!-- Top Lobby Details -->
      <div class="space-y-5 p-6">
        <header class="space-y-3">
          <div class="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-recessed px-3.5 py-2 font-mono text-xs font-bold text-ink">
            <span>{{ meet.pod.code }} · {{ meet.wibDate }} · {{ meet.startTimeWib }}-{{ meet.endTimeWib }} WIB</span>
            <span class="text-muted">{{ meet.status }}</span>
          </div>

          <div class="flex flex-wrap items-center gap-2">
            <span class="rounded-lg border-2 border-brand bg-brand-soft px-2.5 py-0.5 font-mono text-xs font-bold text-ink">
              {{ meet.course.code }}
            </span>
            <span class="text-xs font-bold text-ink">{{ meet.course.clubName }}</span>
            <span
              v-if="meet.isClubFeatured"
              class="inline-flex items-center gap-1 rounded-md border border-[var(--accent-edge)] bg-[var(--accent-primary)] px-2 py-0.5 text-[11px] font-bold text-[var(--accent-primary-ink)]"
            >
              <Sparkles class="h-3 w-3" aria-hidden="true" />
              Official Club Meet
            </span>
            <span class="ml-auto inline-flex items-center gap-1 rounded-md border border-line bg-recessed px-2 py-0.5 text-[11px] font-semibold text-muted">
              <Flame class="h-3 w-3" aria-hidden="true" />
              {{ formatVibeLabel(meet.vibePreset) }}
            </span>
          </div>

          <h1 class="heading-page text-ink">{{ meet.title }}</h1>
          <p v-if="meet.goalNote" class="text-sm text-muted">{{ meet.goalNote }}</p>

          <div v-if="meet.comfortTags.length > 0" class="flex flex-wrap gap-1.5">
            <span
              v-for="tag in meet.comfortTags"
              :key="tag"
              class="inline-flex items-center gap-1 rounded-lg border-2 border-[var(--accent-edge)] bg-[var(--accent-primary)] px-2.5 py-0.5 text-xs font-bold text-[var(--accent-primary-ink)]"
            >
              <ShieldCheck class="h-3 w-3" aria-hidden="true" />
              {{ formatComfortLabel(tag) }}
            </span>
          </div>
        </header>

        <!-- Reclub 2-Tab Live Roster Lineup -->
        <section aria-labelledby="roster-heading" class="space-y-3">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <h2 id="roster-heading" class="heading-section text-ink">Session Roster</h2>
            <span class="font-mono text-xs font-bold text-muted">
              {{ meet.mcqCount }} MCQs in quiz bank
            </span>
          </div>

          <div class="grid grid-cols-2 gap-2">
            <button
              type="button"
              class="chip-tactile w-full py-2 text-xs font-bold"
              :aria-pressed="activeRosterTab === 'confirmed'"
              @click="activeRosterTab = 'confirmed'; playTap()"
            >
              <Users class="h-3.5 w-3.5" aria-hidden="true" />
              <span>Confirmed ({{ meet.confirmedCount }}/{{ meet.seatLimit }})</span>
            </button>
            <button
              type="button"
              class="chip-tactile w-full py-2 text-xs font-bold"
              :aria-pressed="activeRosterTab === 'waitlist'"
              @click="activeRosterTab = 'waitlist'; playTap()"
            >
              <span>Waitlist ({{ meet.waitlistCount }})</span>
            </button>
          </div>

          <!-- Confirmed Roster & Interactive Open Slots -->
          <ul v-if="activeRosterTab === 'confirmed'" class="space-y-2">
            <li
              v-for="(member, idx) in meet.confirmedRoster"
              :key="member.userId"
              class="flex items-center justify-between gap-3 rounded-xl border-2 border-line bg-canvas px-3.5 py-2.5 text-sm"
            >
              <div class="flex min-w-0 items-center gap-3">
                <span class="seat-avatar shrink-0" aria-hidden="true">{{ member.initials }}</span>
                <div class="min-w-0">
                  <p class="truncate font-semibold text-ink">
                    {{ member.displayName }}
                    <span v-if="member.userId === auth.user?.id" class="font-mono text-xs text-brand"> (You)</span>
                  </p>
                  <p class="font-mono text-[11px] text-muted">
                    Seat #{{ idx + 1 }} · {{ formatMemberBadge(member.role, member.isHost) }}
                  </p>
                </div>
              </div>
              <span
                class="shrink-0 rounded-md border px-2 py-0.5 font-mono text-[11px] font-bold"
                :class="
                  member.checkedIn
                    ? 'border-[var(--status-available-border)] bg-[var(--status-available-bg)] text-[var(--status-available-ink)]'
                    : 'border-line bg-recessed text-muted'
                "
              >
                {{ member.checkedIn ? 'Checked In' : 'Confirmed' }}
              </span>
            </li>

            <!-- Dashed Open Seat Rows (Invite Action) -->
            <li v-for="slotNum in openSeatsRemaining" :key="`open-seat-${slotNum}`">
              <button
                v-if="meet.eligibility.canJoin"
                type="button"
                class="flex w-full items-center justify-between gap-3 rounded-xl border-2 border-dashed border-control bg-recessed px-3.5 py-2.5 text-left text-sm hover:border-brand"
                @click="openMcqModal"
              >
                <div class="flex items-center gap-3">
                  <span class="seat-open-circle shrink-0" aria-hidden="true">+</span>
                  <div>
                    <p class="font-display text-sm font-bold text-ink">
                      Open Seat #{{ meet.confirmedCount + slotNum }}
                    </p>
                    <p class="text-xs text-muted">Submit 1 course MCQ to lock this seat instantly</p>
                  </div>
                </div>
                <span class="font-mono text-xs font-bold text-brand">Claim +</span>
              </button>
              <div
                v-else
                class="flex items-center justify-between gap-3 rounded-xl border-2 border-dashed border-control bg-recessed px-3.5 py-2.5 text-sm"
              >
                <div class="flex items-center gap-3">
                  <span class="seat-open-circle shrink-0" aria-hidden="true">+</span>
                  <span class="font-semibold text-ink">Open Seat #{{ meet.confirmedCount + slotNum }}</span>
                </div>
              </div>
            </li>
          </ul>

          <!-- Waitlist Queue Tab -->
          <div v-else class="space-y-2">
            <p class="rounded-xl border border-line bg-recessed px-3.5 py-2 text-xs text-muted">
              Waitlisted peers keep their contributed MCQ ready and promote automatically in FIFO order whenever a confirmed member leaves.
            </p>
            <p v-if="meet.waitlistRoster.length === 0" class="p-3 text-sm text-muted">
              No students in the waitlist queue right now.
            </p>
            <ul v-else class="space-y-2">
              <li
                v-for="member in meet.waitlistRoster"
                :key="member.userId"
                class="flex items-center justify-between gap-3 rounded-xl border-2 border-line bg-canvas px-3.5 py-2.5 text-sm"
              >
                <div class="flex min-w-0 items-center gap-3">
                  <span class="seat-avatar shrink-0" aria-hidden="true">{{ member.initials }}</span>
                  <div class="min-w-0">
                    <p class="truncate font-semibold text-ink">
                      {{ member.displayName }}
                      <span v-if="member.userId === auth.user?.id" class="font-mono text-xs text-brand"> (You)</span>
                    </p>
                    <p class="font-mono text-[11px] text-muted">
                      {{ formatMemberBadge(member.role, false) }}
                    </p>
                  </div>
                </div>
                <span class="rounded-md border border-[var(--status-grace-border)] bg-[var(--status-grace-bg)] px-2.5 py-0.5 font-mono text-xs font-bold text-[var(--status-grace-ink)]">
                  Queue #{{ member.waitlistPosition ?? '?' }}
                </span>
              </li>
            </ul>
          </div>
        </section>

        <!-- Syllabus Topics -->
        <section aria-labelledby="topics-heading" class="space-y-2.5">
          <h2 id="topics-heading" class="heading-section text-ink">Target Syllabus Topics</h2>
          <ul v-if="meet.checklist.length > 0" class="space-y-2">
            <li
              v-for="item in meet.checklist"
              :key="item.id"
              class="flex items-center justify-between gap-3 rounded-xl border-2 border-line bg-canvas px-3.5 py-2.5 text-sm"
            >
              <span class="font-medium text-ink">{{ item.title }}</span>
              <span class="rounded-md border border-line bg-recessed px-2 py-0.5 font-mono text-xs font-semibold text-muted">
                Week {{ item.weekNumber }}
              </span>
            </li>
          </ul>
          <p v-else class="text-sm text-muted">No syllabus topics pinned yet.</p>
        </section>

        <!-- Study Materials -->
        <section aria-labelledby="materials-heading" class="space-y-3">
          <div class="flex items-center justify-between gap-2">
            <h2 id="materials-heading" class="heading-section text-ink">Pinned Study Materials</h2>
            <span class="font-mono text-xs text-muted">{{ meet.materials.length }}/3 attached</span>
          </div>

          <ul v-if="meet.materials.length > 0" class="space-y-2">
            <li
              v-for="mat in meet.materials"
              :key="mat.id"
              class="flex items-center justify-between gap-3 rounded-xl border-2 border-line bg-canvas px-3.5 py-2.5 text-sm"
            >
              <div class="min-w-0">
                <p class="truncate font-semibold text-ink">{{ mat.title }}</p>
                <p class="font-mono text-[11px] text-muted">
                  {{ mat.hasFile ? `PDF · ${Math.max(1, Math.round(mat.sizeBytes / 1024))} KB` : mat.externalUrl }}
                </p>
              </div>
              <button
                type="button"
                class="btn-tactile btn-surface shrink-0 px-3 py-1.5 text-xs"
                @click="openMaterial(mat.id)"
              >
                <Download class="h-3.5 w-3.5" aria-hidden="true" />
                <span>Open</span>
              </button>
            </li>
          </ul>
          <p v-else class="text-xs text-muted">No PDFs or study links attached yet.</p>

          <div
            v-if="meet.canUploadMaterial && meet.materials.length < 3"
            class="space-y-2.5 rounded-xl border-2 border-line bg-recessed p-3.5"
          >
            <p
              v-if="materialError"
              role="alert"
              class="text-xs font-semibold text-[var(--status-occupied-ink)]"
            >
              {{ materialError }}
            </p>
            <div class="flex flex-wrap items-center gap-2">
              <label class="btn-tactile btn-surface cursor-pointer px-3 py-1.5 text-xs">
                <FileUp class="h-3.5 w-3.5" aria-hidden="true" />
                <span>{{ materialBusy ? 'Uploading...' : 'Upload PDF' }}</span>
                <input
                  type="file"
                  accept="application/pdf,.pdf"
                  :disabled="materialBusy"
                  class="sr-only"
                  @change="uploadPdfMaterial"
                >
              </label>

              <input
                v-model="linkTitle"
                type="text"
                aria-label="Study link title"
                placeholder="Link title"
                class="field-input min-w-[8rem] flex-1 py-1.5 text-xs"
              >
              <input
                v-model="linkUrl"
                type="url"
                aria-label="Study link URL"
                placeholder="https://..."
                class="field-input min-w-[10rem] flex-1 py-1.5 text-xs"
              >
              <button
                type="button"
                :disabled="materialBusy"
                class="btn-tactile btn-surface px-3 py-1.5 text-xs"
                @click="addLinkMaterial"
              >
                <Link2 class="h-3.5 w-3.5" aria-hidden="true" />
                <span>Attach Link</span>
              </button>
            </div>
          </div>
        </section>
      </div>

      <div class="ticket-divider" />

      <!-- Bottom Ticket Gate & Attendance Rules -->
      <div class="space-y-4 p-6 pt-5">
        <div class="rounded-xl border border-line bg-recessed px-4 py-3 text-xs text-muted">
          <strong class="text-ink">Pod Etiquette:</strong>
          Free cancellation up to 30 minutes before {{ meet.startTimeWib }} WIB. Physical QR check-in opens 5 minutes early and auto-releases empty pods after 10 minutes.
        </div>

        <div
          v-if="meet.eligibility.reason"
          class="flex items-center gap-2 rounded-xl border-2 border-[var(--status-grace-border)] bg-[var(--status-grace-bg)] px-4 py-3 text-xs font-bold text-[var(--status-grace-ink)]"
        >
          <Lock class="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{{ meet.eligibility.reason }}</span>
        </div>

        <!-- Already Seated / Host State -->
        <div
          v-if="meet.eligibility.isHost || meet.eligibility.viewerStatus"
          class="flex flex-wrap items-center justify-between gap-3"
        >
          <div class="flex items-center gap-2 text-sm font-bold text-ink">
            <CheckCircle2 class="h-5 w-5 text-[var(--status-available-border)]" aria-hidden="true" />
            <span>
              {{
                meet.eligibility.isHost
                  ? 'You are Host Seat #1 for this meet'
                  : meet.eligibility.viewerStatus === 'CONFIRMED'
                    ? 'You hold a Confirmed Seat'
                    : 'You are in the Waitlist Queue'
              }}
            </span>
          </div>

          <div class="flex flex-wrap items-center gap-2">
            <NuxtLink
              v-if="meet.eligibility.isHost || meet.eligibility.viewerStatus === 'CONFIRMED'"
              :to="`/meets/${meet.id}/live`"
              class="btn-tactile btn-cobalt px-4 py-2 text-xs"
            >
              <QrCode class="h-3.5 w-3.5" aria-hidden="true" />
              <span>Open Live Session &amp; QR Check-In</span>
            </NuxtLink>

            <NuxtLink
              v-if="
                (meet.eligibility.isHost || meet.eligibility.viewerStatus === 'CONFIRMED') &&
                (meet.status === 'QUIZ_ACTIVE' || meet.status === 'COMPLETED')
              "
              :to="`/meets/${meet.id}/quiz`"
              class="btn-tactile btn-gold px-4 py-2 text-xs"
            >
              <Sparkles class="h-3.5 w-3.5" aria-hidden="true" />
              <span>{{ meet.status === 'QUIZ_ACTIVE' ? 'Enter Final Quiz' : 'Quiz Review & Kudos' }}</span>
            </NuxtLink>

            <button
              v-if="meet.status === 'SCHEDULED' || meet.status === 'CHECKIN_OPEN'"
              type="button"
              :disabled="leaving"
              class="btn-tactile btn-danger-soft px-4 py-2 text-xs"
              @click="handleLeaveOrCancel"
            >
              {{
                leaving
                  ? 'Updating...'
                  : meet.eligibility.isHost
                    ? 'Cancel Study Meet'
                    : 'Leave Seat'
              }}
            </button>
          </div>
        </div>

        <!-- Claim Seat / Waitlist CTA -->
        <div v-else class="flex flex-wrap items-center justify-between gap-3">
          <div class="space-y-0.5">
            <p class="font-display text-sm font-bold text-ink">Ticket-to-Join MCQ Gate</p>
            <p class="text-xs text-muted">
              Contribute 1 original multiple-choice question to enter the group and final 10-minute quiz.
            </p>
          </div>

          <button
            type="button"
            :disabled="!meet.eligibility.canJoin"
            class="btn-tactile px-5 py-2.5 text-sm"
            :class="
              !meet.eligibility.canJoin
                ? 'btn-surface'
                : isFullForJoin
                  ? 'btn-gold'
                  : 'btn-cobalt'
            "
            @click="openMcqModal"
          >
            <Ticket class="h-4 w-4" aria-hidden="true" />
            <span>
              {{
                !meet.eligibility.canJoin
                  ? 'Seat Restricted'
                  : isFullForJoin
                    ? 'Join Waitlist via 1 MCQ'
                    : 'Claim Seat via 1 MCQ'
              }}
            </span>
          </button>
        </div>
      </div>
    </article>

    <!-- Accessible Native <dialog> MCQ Entry Ticket Modal -->
    <dialog
      ref="mcqDialogRef"
      aria-labelledby="mcq-modal-title"
      class="quest-dialog"
      @click="onDialogBackdropClick"
    >
      <form class="space-y-4 p-6" @submit.prevent="submitMcqJoin">
        <div class="flex items-start justify-between gap-3 border-b-2 border-line pb-4">
          <div class="flex items-center gap-3">
            <div class="shrink-0 overflow-hidden rounded-xl border-2 border-line bg-[#FFFDF7] p-1">
              <img
                src="/illustrations/mcq-ticket-gate.webp"
                alt=""
                width="64"
                height="64"
                class="h-16 w-16 rounded-lg object-cover"
              >
            </div>
            <div>
              <h2 id="mcq-modal-title" class="heading-section text-ink">
                {{ isFullForJoin ? 'Join Waitlist Ticket' : 'Claim Your Seat Ticket' }}
              </h2>
              <p class="text-xs text-muted">
                Submit 1 MCQ matching this meet syllabus to unlock your seat.
              </p>
            </div>
          </div>

          <button
            type="button"
            class="btn-tactile btn-surface px-3 py-1.5 text-xs"
            @click="closeMcqModal"
          >
            Close
          </button>
        </div>

        <div
          v-if="joinError"
          role="alert"
          class="rounded-xl border-2 border-[var(--status-occupied-border)] bg-[var(--status-occupied-bg)] px-3.5 py-2.5 text-xs font-semibold text-[var(--status-occupied-ink)]"
        >
          {{ joinError }}
        </div>

        <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div class="space-y-1">
            <label for="join-mcq-topic" class="block text-xs font-bold text-ink">Syllabus Topic</label>
            <select id="join-mcq-topic" v-model="mcqTopicId" class="field-input py-2 text-xs">
              <option v-for="item in meet?.checklist ?? []" :key="item.id" :value="item.syllabusTopicId">
                Week {{ item.weekNumber }}: {{ item.title }}
              </option>
            </select>
          </div>

          <div class="space-y-1">
            <label for="join-mcq-correct" class="block text-xs font-bold text-ink">Correct Answer</label>
            <select id="join-mcq-correct" v-model="mcqCorrectOption" class="field-input py-2 text-xs">
              <option value="A">Option A</option>
              <option value="B">Option B</option>
              <option value="C">Option C</option>
              <option value="D">Option D</option>
            </select>
          </div>
        </div>

        <div class="space-y-1">
          <label for="join-mcq-question" class="block text-xs font-bold text-ink">Practice Question (min 15 chars)</label>
          <textarea
            id="join-mcq-question"
            v-model="mcqQuestionText"
            rows="2"
            required
            placeholder="Ask a conceptual or calculation check for the final quiz."
            class="field-input text-sm"
          />
        </div>

        <div class="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          <input v-model="mcqOptionA" type="text" required aria-label="Option A" placeholder="Option A" class="field-input py-2 text-xs">
          <input v-model="mcqOptionB" type="text" required aria-label="Option B" placeholder="Option B" class="field-input py-2 text-xs">
          <input v-model="mcqOptionC" type="text" required aria-label="Option C" placeholder="Option C" class="field-input py-2 text-xs">
          <input v-model="mcqOptionD" type="text" required aria-label="Option D" placeholder="Option D" class="field-input py-2 text-xs">
        </div>

        <div class="space-y-1">
          <label for="join-mcq-expl" class="block text-xs font-bold text-ink">Explanation (optional)</label>
          <input
            id="join-mcq-expl"
            v-model="mcqExplanation"
            type="text"
            maxlength="300"
            placeholder="Shown to peers during quiz review"
            class="field-input py-2 text-xs"
          >
        </div>

        <div class="flex flex-wrap items-center justify-end gap-2.5 border-t border-line pt-4">
          <button type="button" class="btn-tactile btn-surface px-4 py-2 text-xs" @click="closeMcqModal">
            Cancel
          </button>
          <button
            type="submit"
            :disabled="joinSubmitting"
            class="btn-tactile px-5 py-2.5 text-sm"
            :class="isFullForJoin ? 'btn-gold' : 'btn-cobalt'"
          >
            {{
              joinSubmitting
                ? 'Locking Seat...'
                : isFullForJoin
                  ? 'Submit MCQ & Join Waitlist'
                  : 'Submit MCQ & Lock Seat'
            }}
          </button>
        </div>
      </form>
    </dialog>
  </div>
</template>
