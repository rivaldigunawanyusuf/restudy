<script setup lang="ts">
import {
  KudosBadge,
  type McqOption,
  type MeetStateChangedPayload,
  type QuizAttemptAnswerDetail,
  type QuizKudosRecipient,
  type QuizQuestionPublicItem,
  type QuizSessionResponse,
  SOCKET_EVENTS,
  type SubmitKudosResponse,
} from '@restudy/shared';
import {
  Award,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  ShieldCheck,
  Sparkles,
  XCircle,
} from 'lucide-vue-next';
import { extractApiErrorMessage, useApi } from '~/composables/useApi';

const route = useRoute();
const { request } = useApi();
const { subscribeMeet } = useRealtime();
const { playTap, playSuccess, playError } = useSoundEffects();

const meetId = computed(() => String(route.params.id ?? ''));
const session = ref<QuizSessionResponse | null>(null);
const loading = ref(true);
const errorMessage = ref<string | null>(null);

const currentStep = ref(0);
const selectedAnswers = ref<Record<string, McqOption>>({});
const submittingQuiz = ref(false);
const triggeringEarly = ref(false);
const actionError = ref<string | null>(null);
const kudosPendingUserId = ref<string | null>(null);
const kudosFeedback = ref<string | null>(null);

let unsubMeet: (() => void) | null = null;

useHead(() => ({
  title: session.value ? `Final Quiz · ${session.value.meetTitle} · Restudy` : 'Final 10-Min Quiz · Restudy',
}));

const questions = computed<QuizQuestionPublicItem[]>(() => session.value?.questions ?? []);
const activeQuestion = computed<QuizQuestionPublicItem | null>(
  () => questions.value[currentStep.value] ?? null,
);
const answeredCount = computed(
  () =>
    questions.value.filter((q: QuizQuestionPublicItem) => Boolean(selectedAnswers.value[q.mcqId]))
      .length,
);
const allAnswered = computed(
  () => questions.value.length > 0 && answeredCount.value === questions.value.length,
);
const progressPercent = computed(() => {
  if (questions.value.length === 0) return 0;
  return Math.round((answeredCount.value / questions.value.length) * 100);
});

const KUDOS_CHOICES: Array<{ badge: KudosBadge; label: string }> = [
  { badge: KudosBadge.CLEAR_EXPLAINER, label: 'Clear Explainer' },
  { badge: KudosBadge.GREAT_MCQ, label: 'Great MCQ' },
  { badge: KudosBadge.ON_TIME_HERO, label: 'On-Time Hero' },
];

async function loadQuiz(): Promise<void> {
  loading.value = true;
  errorMessage.value = null;
  try {
    const data = await request<QuizSessionResponse>(`/meets/${meetId.value}/quiz`);
    session.value = data;
    if (currentStep.value >= data.questions.length) {
      currentStep.value = 0;
    }
  } catch (err: unknown) {
    errorMessage.value = extractApiErrorMessage(err, 'Unable to load final quiz session.');
  } finally {
    loading.value = false;
  }
}

async function handleTriggerEarlyQuiz(): Promise<void> {
  if (!session.value) return;
  actionError.value = null;
  triggeringEarly.value = true;
  try {
    await request(`/meets/${session.value.meetId}/quiz/trigger`, { method: 'POST' });
    playSuccess();
    await loadQuiz();
  } catch (err: unknown) {
    actionError.value = extractApiErrorMessage(err, 'Could not start quiz early.');
    playError();
  } finally {
    triggeringEarly.value = false;
  }
}

function selectOption(mcqId: string, option: McqOption): void {
  playTap();
  selectedAnswers.value = {
    ...selectedAnswers.value,
    [mcqId]: option,
  };
}

async function handleSubmitQuiz(): Promise<void> {
  if (!session.value || !allAnswered.value) return;
  actionError.value = null;
  submittingQuiz.value = true;
  try {
    const answers = session.value.questions.map((q: QuizQuestionPublicItem) => ({
      mcqId: q.mcqId,
      selectedOption: selectedAnswers.value[q.mcqId]!,
    }));
    await request(`/meets/${session.value.meetId}/quiz/submit`, {
      method: 'POST',
      body: { answers },
    });
    playSuccess();
    await loadQuiz();
  } catch (err: unknown) {
    actionError.value = extractApiErrorMessage(err, 'Quiz submission failed.');
    playError();
  } finally {
    submittingQuiz.value = false;
  }
}

async function handleSendKudos(recipient: QuizKudosRecipient, badge: KudosBadge): Promise<void> {
  if (!session.value) return;
  actionError.value = null;
  kudosFeedback.value = null;
  kudosPendingUserId.value = recipient.userId;
  try {
    const saved = await request<SubmitKudosResponse>(`/meets/${session.value.meetId}/kudos`, {
      method: 'POST',
      body: {
        toUserId: recipient.userId,
        badge,
      },
    });
    const nextRecipients = session.value.kudosRecipients.map((r: QuizKudosRecipient) =>
      r.userId === recipient.userId ? { ...r, alreadyGivenBadge: saved.badge } : r,
    );
    session.value = {
      ...session.value,
      kudosRecipients: nextRecipients,
    };
    kudosFeedback.value = `Peer Kudos sent to ${recipient.displayName}.`;
    playSuccess();
  } catch (err: unknown) {
    actionError.value = extractApiErrorMessage(err, 'Could not send Peer Kudos.');
    playError();
  } finally {
    kudosPendingUserId.value = null;
  }
}

onMounted(() => {
  void loadQuiz();
  unsubMeet = subscribeMeet(meetId.value, (socket) => {
    socket.on(SOCKET_EVENTS.MEET_STATE_CHANGED, (payload: MeetStateChangedPayload) => {
      if (payload.meetId === meetId.value) {
        void loadQuiz();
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
      <NuxtLink :to="`/meets/${meetId}/live`" class="btn-tactile btn-surface px-4 py-2 text-xs">
        Back to Live Session
      </NuxtLink>
      <NuxtLink :to="`/meets/${meetId}`" class="btn-tactile btn-surface px-4 py-2 text-xs">
        Meet Roster
      </NuxtLink>
    </nav>

    <div v-if="loading" class="quest-card p-6 text-sm text-muted">
      Loading Final 10-Min Quiz and Peer Kudos...
    </div>

    <div
      v-else-if="errorMessage"
      role="alert"
      class="quest-card flex flex-wrap items-center justify-between gap-3 border-[var(--status-occupied-border)] bg-[var(--status-occupied-bg)] p-6 text-sm text-[var(--status-occupied-ink)]"
    >
      <span>{{ errorMessage }}</span>
      <button type="button" class="btn-tactile btn-surface px-4 py-2 text-xs" @click="loadQuiz">
        Retry
      </button>
    </div>

    <template v-else-if="session">
      <header class="quest-card space-y-3 p-5 sm:p-6">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="flex flex-wrap items-center gap-2">
            <span class="rounded-lg border-2 border-brand bg-brand-soft px-2.5 py-0.5 font-mono text-xs font-bold text-ink">
              {{ session.courseCode }}
            </span>
            <span class="rounded-md border border-line bg-recessed px-2.5 py-0.5 font-mono text-xs font-bold text-ink">
              {{ session.meetStatus }}
            </span>
          </div>

          <span class="inline-flex items-center gap-1.5 rounded-lg border-2 border-[var(--status-available-border)] bg-[var(--status-available-bg)] px-2.5 py-1 font-mono text-xs font-bold text-[var(--status-available-ink)]">
            <ShieldCheck class="h-3.5 w-3.5" aria-hidden="true" />
            <span>{{ session.excludedSelfAuthoredCount }} self-authored MCQ excluded</span>
          </span>
        </div>

        <h1 class="heading-page text-ink">Final 10-Min Peer Quiz</h1>
        <p class="text-sm text-muted">{{ session.meetTitle }}</p>
      </header>

      <div
        v-if="actionError"
        role="alert"
        class="quest-card border-[var(--status-occupied-border)] bg-[var(--status-occupied-bg)] px-4 py-3 text-xs font-semibold text-[var(--status-occupied-ink)]"
      >
        {{ actionError }}
      </div>

      <div
        v-if="kudosFeedback"
        role="status"
        class="quest-card border-[var(--status-available-border)] bg-[var(--status-available-bg)] px-4 py-3 text-xs font-semibold text-[var(--status-available-ink)]"
      >
        {{ kudosFeedback }}
      </div>

      <!-- Waiting for Quiz Window -->
      <section
        v-if="session.meetStatus === 'SCHEDULED' || session.meetStatus === 'CHECKIN_OPEN' || session.meetStatus === 'ACTIVE'"
        class="quest-card space-y-4 p-6"
      >
        <div class="flex flex-wrap items-center gap-4">
          <div class="shrink-0 overflow-hidden rounded-2xl border-2 border-line bg-[#FFFDF7] p-1">
            <img
              src="/illustrations/mcq-ticket-gate.webp"
              alt=""
              width="84"
              height="84"
              class="h-20 w-20 rounded-xl object-cover"
            >
          </div>
          <div class="min-w-0 flex-1 space-y-1.5">
            <h2 class="heading-section text-ink">Quiz unlocks in the final 10 minutes</h2>
            <p class="text-xs text-muted">
              Once active, you will answer {{ session.eligibleCount }} peer-authored MCQ(s) created by fellow attendees while keeping explanations private until submission.
            </p>
          </div>
        </div>

        <div class="flex flex-wrap items-center gap-3">
          <button
            v-if="session.canStartEarly"
            type="button"
            :disabled="triggeringEarly"
            class="btn-tactile btn-gold px-4 py-2.5 text-xs"
            @click="handleTriggerEarlyQuiz"
          >
            <Clock class="h-4 w-4" aria-hidden="true" />
            <span>{{ triggeringEarly ? 'Starting Quiz...' : 'Start Final Quiz Early (Host)' }}</span>
          </button>
          <span v-else class="font-mono text-xs text-muted">
            Waiting for the host or scheduled final 10-minute window...
          </span>
        </div>
      </section>

      <!-- Active Quiz Stepper -->
      <section
        v-else-if="session.meetStatus === 'QUIZ_ACTIVE' && !session.attempt"
        class="quest-card space-y-5 p-5 sm:p-6"
      >
        <template v-if="!session.isParticipantCheckedIn">
          <p class="rounded-xl border-2 border-[var(--status-grace-border)] bg-[var(--status-grace-bg)] px-4 py-3 text-xs font-bold text-[var(--status-grace-ink)]">
            Complete QR check-in at the pod before submitting answers to the peer quiz.
          </p>
        </template>

        <template v-else-if="questions.length === 0">
          <p class="text-sm text-muted">
            No peer-authored MCQs are available outside your own question in this session.
          </p>
        </template>

        <template v-else-if="activeQuestion">
          <div class="space-y-2">
            <div class="flex items-center justify-between text-xs font-bold text-ink">
              <span>Question {{ currentStep + 1 }} of {{ questions.length }}</span>
              <span class="font-mono text-muted">{{ answeredCount }} / {{ questions.length }} answered</span>
            </div>
            <div class="quest-meter">
              <div class="quest-meter-fill quest-meter-fill-brand" :style="{ width: `${progressPercent}%` }" />
            </div>
          </div>

          <div class="space-y-3 rounded-2xl border-2 border-line bg-recessed p-4">
            <div class="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span class="font-mono font-bold text-brand">
                Authored by {{ activeQuestion.authorPublicHandle }}
              </span>
              <span v-if="activeQuestion.syllabusTopicTitle" class="rounded-md border border-line bg-canvas px-2 py-0.5 text-[11px] font-semibold text-muted">
                {{ activeQuestion.syllabusTopicTitle }}
              </span>
            </div>
            <h2 class="heading-section text-ink">{{ activeQuestion.questionText }}</h2>
          </div>

          <div class="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <button
              v-for="optKey in (['A', 'B', 'C', 'D'] as McqOption[])"
              :key="optKey"
              type="button"
              class="choice-tile flex items-start gap-3 p-3.5 text-left"
              :class="selectedAnswers[activeQuestion.mcqId] === optKey ? 'is-selected' : ''"
              @click="selectOption(activeQuestion.mcqId, optKey)"
            >
              <span class="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md border-2 border-control bg-surface font-mono text-xs font-bold text-ink">
                {{ optKey }}
              </span>
              <span class="text-sm font-medium text-ink">{{ activeQuestion.options[optKey] }}</span>
            </button>
          </div>

          <div class="flex flex-wrap items-center justify-between gap-3 pt-2">
            <div class="flex items-center gap-2">
              <button
                type="button"
                :disabled="currentStep === 0"
                class="btn-tactile btn-surface px-3.5 py-2 text-xs"
                @click="currentStep = Math.max(0, currentStep - 1)"
              >
                <ChevronLeft class="h-4 w-4" aria-hidden="true" />
                <span>Prev</span>
              </button>
              <button
                type="button"
                :disabled="currentStep >= questions.length - 1"
                class="btn-tactile btn-surface px-3.5 py-2 text-xs"
                @click="currentStep = Math.min(questions.length - 1, currentStep + 1)"
              >
                <span>Next</span>
                <ChevronRight class="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <button
              type="button"
              :disabled="!allAnswered || submittingQuiz"
              class="btn-tactile btn-cobalt px-5 py-2.5 text-xs"
              @click="handleSubmitQuiz"
            >
              <Sparkles class="h-4 w-4" aria-hidden="true" />
              <span>{{ submittingQuiz ? 'Grading Quiz...' : 'Submit Final Quiz' }}</span>
            </button>
          </div>
        </template>
      </section>

      <!-- Submitted Results & Explanations -->
      <section v-if="session.attempt" class="quest-card space-y-5 p-5 sm:p-6">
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
              <h2 class="heading-section text-ink">Quiz Score Locked</h2>
              <p class="text-xs text-muted">
                Answered {{ session.attempt.correctCount }} of {{ session.attempt.totalQuestions }} peer questions correctly.
              </p>
            </div>
          </div>

          <span class="rounded-xl border-2 border-[var(--status-available-border)] bg-[var(--status-available-bg)] px-4 py-2 font-display text-2xl font-bold text-[var(--status-available-ink)]">
            {{ Math.round(session.attempt.scorePercent) }}%
          </span>
        </div>

        <ul class="space-y-3">
          <li
            v-for="(ans, idx) in session.attempt.answers"
            :key="(ans as QuizAttemptAnswerDetail).mcqId"
            class="space-y-2 rounded-xl border-2 border-line bg-recessed p-4 text-sm"
          >
            <div class="flex items-start justify-between gap-2">
              <p class="font-semibold text-ink">{{ idx + 1 }}. {{ ans.questionText }}</p>
              <span
                class="inline-flex shrink-0 items-center gap-1 rounded-md border px-2 py-0.5 font-mono text-[11px] font-bold"
                :class="
                  ans.isCorrect
                    ? 'border-[var(--status-available-border)] bg-[var(--status-available-bg)] text-[var(--status-available-ink)]'
                    : 'border-[var(--status-occupied-border)] bg-[var(--status-occupied-bg)] text-[var(--status-occupied-ink)]'
                "
              >
                <CheckCircle2 v-if="ans.isCorrect" class="h-3.5 w-3.5" aria-hidden="true" />
                <XCircle v-else class="h-3.5 w-3.5" aria-hidden="true" />
                <span>{{ ans.isCorrect ? 'Correct' : `Key: ${ans.correctOption}` }}</span>
              </span>
            </div>
            <p class="font-mono text-xs text-muted">
              Your answer: {{ ans.selectedOption }} ({{ ans.options[ans.selectedOption] }}) · Correct: {{ ans.correctOption }} ({{ ans.options[ans.correctOption] }})
            </p>
            <p v-if="ans.explanation" class="rounded-lg border border-line bg-canvas px-3 py-2 text-xs text-ink">
              {{ ans.explanation }}
            </p>
          </li>
        </ul>
      </section>

      <!-- Peer Kudos Recognition Panel -->
      <section
        v-if="(session.meetStatus === 'QUIZ_ACTIVE' || session.meetStatus === 'COMPLETED') && session.kudosRecipients.length > 0"
        class="quest-card space-y-4 p-5 sm:p-6"
      >
        <div class="flex items-center gap-2">
          <Award class="h-5 w-5 text-brand" aria-hidden="true" />
          <h2 class="heading-section text-ink">Send Peer Kudos</h2>
        </div>
        <p class="text-xs text-muted">
          Celebrate teammates who explained concepts clearly, crafted helpful MCQs, or arrived right on time.
        </p>

        <ul class="space-y-3">
          <li
            v-for="peer in session.kudosRecipients"
            :key="peer.userId"
            class="flex flex-col gap-3 rounded-xl border-2 border-line bg-recessed p-3.5 sm:flex-row sm:items-center sm:justify-between"
          >
            <div>
              <p class="font-semibold text-ink">{{ peer.displayName }}</p>
              <p class="font-mono text-[11px] text-muted">{{ peer.roleBadge }}</p>
            </div>

            <div class="flex flex-wrap gap-2">
              <button
                v-for="choice in KUDOS_CHOICES"
                :key="choice.badge"
                type="button"
                :disabled="kudosPendingUserId === peer.userId"
                class="chip-tactile px-3 py-1.5 text-xs font-bold"
                :aria-pressed="peer.alreadyGivenBadge === choice.badge"
                @click="handleSendKudos(peer, choice.badge)"
              >
                <span>{{ choice.label }}</span>
              </button>
            </div>
          </li>
        </ul>
      </section>
    </template>
  </div>
</template>
