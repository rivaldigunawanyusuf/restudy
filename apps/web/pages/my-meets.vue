<script setup lang="ts">
import {
  formatWibDate,
  formatWibTime,
  KudosBadge,
  type MeetCardSummary,
  type PastMeetArchiveItem,
  type QuizAttemptAnswerDetail,
} from '@restudy/shared';
import { Award, Calendar, CheckCircle2, ChevronDown, Clock, Sparkles } from 'lucide-vue-next';
import { extractApiErrorMessage, useApi } from '~/composables/useApi';

useHead({
  title: 'My Meets & Quiz Archive · Restudy',
});

const { request } = useApi();
const { playTap } = useSoundEffects();

type MyMeetTab = 'confirmed' | 'waitlisted' | 'archive';

const meets = ref<MeetCardSummary[]>([]);
const archive = ref<PastMeetArchiveItem[]>([]);
const expandedArchiveIds = ref<Record<string, boolean>>({});
const activeTab = ref<MyMeetTab>('confirmed');
const loading = ref(true);
const errorMessage = ref<string | null>(null);

const confirmedMeets = computed(() =>
  meets.value.filter(
    (m: MeetCardSummary) => m.eligibility.viewerStatus === 'CONFIRMED' || m.eligibility.isHost,
  ),
);

const waitlistedMeets = computed(() =>
  meets.value.filter((m: MeetCardSummary) => m.eligibility.viewerStatus === 'WAITLISTED'),
);

const displayedMeets = computed(() =>
  activeTab.value === 'waitlisted' ? waitlistedMeets.value : confirmedMeets.value,
);

function formatKudosLabel(badge: KudosBadge): string {
  switch (badge) {
    case KudosBadge.CLEAR_EXPLAINER:
      return 'Clear Explainer';
    case KudosBadge.GREAT_MCQ:
      return 'Great MCQ';
    case KudosBadge.ON_TIME_HERO:
      return 'On-Time Hero';
  }
}

async function loadMyMeets(): Promise<void> {
  loading.value = true;
  errorMessage.value = null;
  try {
    const [activeData, archiveData] = await Promise.all([
      request<MeetCardSummary[]>('/meets?joined=me'),
      request<PastMeetArchiveItem[]>('/users/me/archive'),
    ]);
    meets.value = activeData;
    archive.value = archiveData;
  } catch (err: unknown) {
    errorMessage.value = extractApiErrorMessage(err, 'Unable to load your joined study meets.');
  } finally {
    loading.value = false;
  }
}

function switchTab(tab: MyMeetTab): void {
  playTap();
  activeTab.value = tab;
}

function toggleArchiveExpand(meetId: string): void {
  playTap();
  expandedArchiveIds.value = {
    ...expandedArchiveIds.value,
    [meetId]: !expandedArchiveIds.value[meetId],
  };
}

onMounted(() => {
  void loadMyMeets();
});
</script>

<template>
  <div class="space-y-6">
    <header class="quest-card flex flex-wrap items-center justify-between gap-4 p-5">
      <div class="space-y-1">
        <h1 class="heading-page text-ink">My Study Meets</h1>
        <p class="text-sm text-muted">
          Track confirmed pod seats, automatic FIFO waitlist positions, and completed quiz archives.
        </p>
      </div>
      <NuxtLink to="/" class="btn-tactile btn-cobalt px-4 py-2 text-xs">
        Explore Open Clubs
      </NuxtLink>
    </header>

    <div class="grid grid-cols-3 gap-2.5">
      <button
        type="button"
        class="chip-tactile w-full py-2 text-xs font-bold"
        :aria-pressed="activeTab === 'confirmed'"
        @click="switchTab('confirmed')"
      >
        <CheckCircle2 class="h-3.5 w-3.5" aria-hidden="true" />
        <span>Confirmed ({{ confirmedMeets.length }})</span>
      </button>
      <button
        type="button"
        class="chip-tactile w-full py-2 text-xs font-bold"
        :aria-pressed="activeTab === 'waitlisted'"
        @click="switchTab('waitlisted')"
      >
        <Clock class="h-3.5 w-3.5" aria-hidden="true" />
        <span>Waitlisted ({{ waitlistedMeets.length }})</span>
      </button>
      <button
        type="button"
        class="chip-tactile w-full py-2 text-xs font-bold"
        :aria-pressed="activeTab === 'archive'"
        @click="switchTab('archive')"
      >
        <Calendar class="h-3.5 w-3.5" aria-hidden="true" />
        <span>Past Archive ({{ archive.length }})</span>
      </button>
    </div>

    <div v-if="loading" class="quest-card p-6 text-sm text-muted">
      Loading your study meets...
    </div>

    <div
      v-else-if="errorMessage"
      role="alert"
      class="quest-card flex flex-wrap items-center justify-between gap-3 border-[var(--status-occupied-border)] bg-[var(--status-occupied-bg)] p-6 text-sm text-[var(--status-occupied-ink)]"
    >
      <span>{{ errorMessage }}</span>
      <button type="button" class="btn-tactile btn-surface px-4 py-2 text-xs" @click="loadMyMeets">
        Retry
      </button>
    </div>

    <!-- Past Archive Tab -->
    <template v-else-if="activeTab === 'archive'">
      <div
        v-if="archive.length === 0"
        class="quest-card flex flex-col items-start gap-4 p-6 sm:flex-row sm:items-center sm:justify-between"
      >
        <div class="flex items-center gap-4">
          <div class="shrink-0 overflow-hidden rounded-2xl border-2 border-line bg-[#FFFDF7] p-1">
            <img
              src="/illustrations/empty-feed-pod.webp"
              alt=""
              width="88"
              height="88"
              class="h-22 w-22 rounded-xl object-cover"
            >
          </div>
          <div class="space-y-1">
            <h2 class="heading-section text-ink">No completed study sessions yet</h2>
            <p class="text-sm text-muted">
              Once a session finishes its Final 10-Min Quiz, your scores, explanations, and Peer Kudos appear here.
            </p>
          </div>
        </div>
        <NuxtLink to="/" class="btn-tactile btn-cobalt px-4 py-2.5 text-xs">
          Browse Study Clubs
        </NuxtLink>
      </div>

      <ul v-else class="space-y-4">
        <li
          v-for="item in archive"
          :key="item.meetId"
          class="ticket-card space-y-3 p-5"
        >
          <div class="flex flex-wrap items-start justify-between gap-3">
            <div class="min-w-0 space-y-1.5">
              <p class="font-mono text-xs font-bold text-muted">
                {{ item.podCode }} · {{ formatWibDate(item.startTime) }} · {{ formatWibTime(item.startTime) }}-{{ formatWibTime(item.endTime) }} WIB
              </p>
              <h2 class="heading-section text-ink">{{ item.title }}</h2>
              <div class="flex flex-wrap items-center gap-2 text-xs">
                <span class="rounded border border-brand bg-brand-soft px-2 py-0.5 font-mono font-bold text-ink">
                  {{ item.courseCode }}
                </span>
                <span class="rounded border border-line bg-recessed px-2 py-0.5 font-mono font-bold text-ink">
                  {{ item.status }}
                </span>
                <span v-if="item.wasHost" class="font-mono text-muted">Host Seat #1</span>
              </div>
            </div>

            <div class="flex flex-wrap items-center gap-2">
              <span
                v-if="item.attempt"
                class="inline-flex items-center gap-1 rounded-lg border-2 border-[var(--status-available-border)] bg-[var(--status-available-bg)] px-3 py-1 font-mono text-xs font-bold text-[var(--status-available-ink)]"
              >
                <Sparkles class="h-3.5 w-3.5" aria-hidden="true" />
                <span>Quiz {{ Math.round(item.attempt.scorePercent) }}% ({{ item.attempt.correctCount }}/{{ item.attempt.totalQuestions }})</span>
              </span>
              <span
                v-else
                class="rounded-lg border border-line bg-recessed px-3 py-1 font-mono text-xs font-semibold text-muted"
              >
                No quiz attempt
              </span>
            </div>
          </div>

          <div v-if="item.receivedKudos.length > 0" class="flex flex-wrap items-center gap-2">
            <span
              v-for="k in item.receivedKudos"
              :key="k.badge"
              class="inline-flex items-center gap-1 rounded-lg border-2 border-[var(--accent-edge)] bg-[var(--accent-primary)] px-2.5 py-0.5 font-mono text-xs font-bold text-[var(--accent-primary-ink)]"
            >
              <Award class="h-3.5 w-3.5" aria-hidden="true" />
              <span>{{ formatKudosLabel(k.badge) }} x{{ k.count }}</span>
            </span>
          </div>

          <div class="flex flex-wrap items-center justify-between gap-2 pt-1">
            <button
              v-if="item.attempt && item.attempt.answers.length > 0"
              type="button"
              class="btn-tactile btn-surface px-3.5 py-1.5 text-xs"
              @click="toggleArchiveExpand(item.meetId)"
            >
              <ChevronDown class="h-3.5 w-3.5" aria-hidden="true" />
              <span>{{ expandedArchiveIds[item.meetId] ? 'Hide Quiz Explanations' : 'Review Quiz Explanations' }}</span>
            </button>
            <span v-else />

            <NuxtLink :to="`/meets/${item.meetId}/quiz`" class="btn-tactile btn-cobalt px-3.5 py-1.5 text-xs">
              Open Quiz &amp; Kudos
            </NuxtLink>
          </div>

          <ul
            v-if="item.attempt && expandedArchiveIds[item.meetId]"
            class="space-y-2.5 border-t border-line pt-3"
          >
            <li
              v-for="(ans, idx) in item.attempt.answers"
              :key="(ans as QuizAttemptAnswerDetail).mcqId"
              class="rounded-xl border border-line bg-recessed p-3 text-xs"
            >
              <p class="font-bold text-ink">
                {{ idx + 1 }}. {{ ans.questionText }}
              </p>
              <p class="mt-1 font-mono text-muted">
                Picked {{ ans.selectedOption }} · Key {{ ans.correctOption }} ({{ ans.isCorrect ? 'Correct' : 'Missed' }})
              </p>
              <p v-if="ans.explanation" class="mt-1 text-ink">
                {{ ans.explanation }}
              </p>
            </li>
          </ul>
        </li>
      </ul>
    </template>

    <!-- Confirmed & Waitlist Tabs -->
    <div
      v-else-if="displayedMeets.length === 0"
      class="quest-card flex flex-col items-start gap-4 p-6 sm:flex-row sm:items-center sm:justify-between"
    >
      <div class="flex items-center gap-4">
        <div class="shrink-0 overflow-hidden rounded-2xl border-2 border-line bg-[#FFFDF7] p-1">
          <img
            src="/illustrations/empty-feed-pod.webp"
            alt=""
            width="88"
            height="88"
            class="h-22 w-22 rounded-xl object-cover"
          >
        </div>
        <div class="space-y-1">
          <h2 class="heading-section text-ink">
            {{ activeTab === 'waitlisted' ? 'No waitlisted meets' : 'No confirmed study tickets yet' }}
          </h2>
          <p class="text-sm text-muted">
            Browse active Course Study Clubs to claim an open pod seat or start your own session.
          </p>
        </div>
      </div>
      <NuxtLink to="/" class="btn-tactile btn-cobalt px-4 py-2.5 text-xs">
        Browse Study Clubs
      </NuxtLink>
    </div>

    <ul v-else class="space-y-3.5">
      <li
        v-for="meet in displayedMeets"
        :key="meet.id"
        class="ticket-card flex flex-wrap items-center justify-between gap-3 p-5"
      >
        <div class="min-w-0 space-y-1.5">
          <p class="font-mono text-xs font-bold text-muted">
            {{ meet.pod.code }} · {{ meet.wibDate }} · {{ meet.startTimeWib }}-{{ meet.endTimeWib }} WIB
          </p>
          <h2 class="heading-section text-ink">{{ meet.title }}</h2>
          <div class="flex flex-wrap items-center gap-2 text-xs text-muted">
            <span class="rounded border border-brand bg-brand-soft px-2 py-0.5 font-mono font-bold text-ink">
              {{ meet.course.code }}
            </span>
            <span>{{ meet.confirmedCount }}/{{ meet.seatLimit }} seated</span>
            <span>·</span>
            <span>
              {{ meet.eligibility.isHost ? 'Host Seat #1' : meet.eligibility.viewerStatus ?? meet.status }}
            </span>
          </div>
        </div>
        <NuxtLink :to="`/meets/${meet.id}`" class="btn-tactile btn-cobalt px-4 py-2 text-xs">
          Open Roster
        </NuxtLink>
      </li>
    </ul>
  </div>
</template>
