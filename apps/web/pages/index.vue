<script setup lang="ts">
import {
  ComfortTag,
  type CourseWithTopics,
  type MeetCardSummary,
  StudyVibePreset,
  formatWibDate,
} from '@restudy/shared';
import { Calendar, Flame, Lock, ShieldCheck, Sparkles, Users } from 'lucide-vue-next';
import { extractApiErrorMessage, useApi } from '~/composables/useApi';

useHead({
  title: 'Explore Study Clubs & Meets · Restudy',
});

const auth = useAuthStore();
const { request } = useApi();
const { playTap } = useSoundEffects();
const { openOnboardingModal, clubsUpdatedTick } = useOnboardingModal();

type CourseFilterMode = 'MY_COURSES' | 'ALL' | string;

interface DateStripItem {
  value: string;
  label: string;
  shortDate: string;
}

const courses = ref<CourseWithTopics[]>([]);
const meets = ref<MeetCardSummary[]>([]);
const loading = ref(true);
const errorMessage = ref<string | null>(null);

const selectedCourseFilter = ref<CourseFilterMode>(
  auth.user?.enrolledCourseIds.length ? 'MY_COURSES' : 'ALL',
);
const selectedDate = ref<string>('ALL');
const selectedTag = ref<ComfortTag | null>(null);
const openOnly = ref(false);
const clubFeaturedOnly = ref(false);

const enrolledCourses = computed(() => {
  const enrolledSet = new Set(auth.user?.enrolledCourseIds ?? []);
  return courses.value.filter((c: CourseWithTopics) => enrolledSet.has(c.id));
});

const dateStripItems = computed<DateStripItem[]>(() => {
  const items: DateStripItem[] = [{ value: 'ALL', label: 'All Days', shortDate: 'Upcoming' }];
  const now = Date.now();
  for (let offset = 0; offset < 7; offset += 1) {
    const dt = new Date(now + offset * 86_400_000);
    const ymd = formatWibDate(dt);
    let label: string;
    if (offset === 0) {
      label = 'Today';
    } else if (offset === 1) {
      label = 'Tomorrow';
    } else {
      label = new Intl.DateTimeFormat('en-US', {
        weekday: 'short',
        timeZone: 'Asia/Jakarta',
      }).format(dt);
    }
    const shortDate = ymd.slice(5);
    items.push({ value: ymd, label, shortDate });
  }
  return items;
});

async function loadInitial(): Promise<void> {
  loading.value = true;
  errorMessage.value = null;
  try {
    courses.value = await request<CourseWithTopics[]>('/courses');
    await fetchMeets();
  } catch (err: unknown) {
    errorMessage.value = extractApiErrorMessage(err, 'Failed to load study clubs and meets.');
    loading.value = false;
  }
}

async function fetchMeets(): Promise<void> {
  loading.value = true;
  errorMessage.value = null;
  try {
    const params = new URLSearchParams();
    if (selectedCourseFilter.value === 'MY_COURSES') {
      const ids = auth.user?.enrolledCourseIds ?? [];
      if (ids.length > 0) {
        params.set('courseIds', ids.join(','));
      }
    } else if (selectedCourseFilter.value !== 'ALL') {
      params.set('courseId', selectedCourseFilter.value);
    }

    if (selectedDate.value !== 'ALL') {
      params.set('date', selectedDate.value);
    }
    if (selectedTag.value) {
      params.set('tag', selectedTag.value);
    }
    if (openOnly.value) {
      params.set('openOnly', 'true');
    }
    if (clubFeaturedOnly.value) {
      params.set('clubFeatured', 'true');
    }

    const query = params.toString();
    meets.value = await request<MeetCardSummary[]>(`/meets${query ? `?${query}` : ''}`);
  } catch (err: unknown) {
    errorMessage.value = extractApiErrorMessage(err, 'Could not refresh study meets.');
  } finally {
    loading.value = false;
  }
}

function selectCourseFilter(next: CourseFilterMode): void {
  playTap();
  selectedCourseFilter.value = next;
  void fetchMeets();
}

function selectDate(ymd: string): void {
  playTap();
  selectedDate.value = ymd;
  void fetchMeets();
}

function toggleTag(tag: ComfortTag): void {
  playTap();
  selectedTag.value = selectedTag.value === tag ? null : tag;
  void fetchMeets();
}

function toggleOpenOnly(): void {
  playTap();
  openOnly.value = !openOnly.value;
  void fetchMeets();
}

function toggleClubFeatured(): void {
  playTap();
  clubFeaturedOnly.value = !clubFeaturedOnly.value;
  void fetchMeets();
}

function resetFilters(): void {
  playTap();
  selectedCourseFilter.value = 'ALL';
  selectedDate.value = 'ALL';
  selectedTag.value = null;
  openOnly.value = false;
  clubFeaturedOnly.value = false;
  void fetchMeets();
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

function openSlotCount(meet: MeetCardSummary): number {
  return Math.max(0, meet.seatLimit - meet.confirmedCount);
}

function openClubsModal(): void {
  playTap();
  openOnboardingModal('manual');
}

watch(clubsUpdatedTick, () => {
  if ((auth.user?.enrolledCourseIds.length ?? 0) > 0 && selectedCourseFilter.value === 'ALL') {
    selectedCourseFilter.value = 'MY_COURSES';
  } else if (
    (auth.user?.enrolledCourseIds.length ?? 0) === 0 &&
    selectedCourseFilter.value === 'MY_COURSES'
  ) {
    selectedCourseFilter.value = 'ALL';
  }
  void loadInitial();
});

onMounted(() => {
  void loadInitial();
});
</script>

<template>
  <div class="space-y-6">
    <!-- Top Club Banner -->
    <header class="quest-card flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between">
      <div class="flex items-center gap-4">
        <div class="hidden shrink-0 overflow-hidden rounded-2xl border-2 border-line bg-[#FFFDF7] p-1 sm:block">
          <img
            src="/illustrations/hero-campus-club.webp"
            alt=""
            width="80"
            height="80"
            class="h-20 w-20 rounded-xl object-cover"
          >
        </div>
        <div class="space-y-1">
          <h1 class="heading-page text-ink">Course Clubs &amp; Open Meets</h1>
          <p class="text-sm text-muted">
            Browse campus study clubs by day, spot open seats at a glance, and claim a pod spot with 1 practice MCQ.
          </p>
        </div>
      </div>

      <div class="flex flex-wrap items-center gap-2.5">
        <button
          type="button"
          class="btn-tactile btn-surface px-4 py-2 text-xs"
          @click="openClubsModal"
        >
          Manage Clubs
        </button>
        <NuxtLink
          to="/host"
          class="btn-tactile btn-gold px-4 py-2.5 text-sm"
        >
          Book a Pod &amp; Host
        </NuxtLink>
      </div>
    </header>

    <!-- Course Study Clubs Strip -->
    <section aria-labelledby="clubs-strip-heading" class="space-y-2.5">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <h2 id="clubs-strip-heading" class="heading-section text-ink">Course Study Clubs</h2>
        <span class="font-mono text-xs text-muted">{{ courses.length }} active Labtek V clubs</span>
      </div>

      <div class="flex gap-2.5 overflow-x-auto pb-1.5">
        <button
          v-if="enrolledCourses.length > 0"
          type="button"
          class="chip-tactile shrink-0 flex-col items-start px-3.5 py-2 text-left"
          :aria-pressed="selectedCourseFilter === 'MY_COURSES'"
          @click="selectCourseFilter('MY_COURSES')"
        >
          <span class="font-display text-xs font-bold">My Clubs</span>
          <span class="font-mono text-[11px] opacity-85">{{ enrolledCourses.length }} joined</span>
        </button>

        <button
          type="button"
          class="chip-tactile shrink-0 flex-col items-start px-3.5 py-2 text-left"
          :aria-pressed="selectedCourseFilter === 'ALL'"
          @click="selectCourseFilter('ALL')"
        >
          <span class="font-display text-xs font-bold">All Clubs</span>
          <span class="font-mono text-[11px] opacity-85">{{ courses.length }} courses</span>
        </button>

        <button
          v-for="course in courses"
          :key="course.id"
          type="button"
          class="chip-tactile shrink-0 flex-col items-start px-3.5 py-2 text-left"
          :aria-pressed="selectedCourseFilter === course.id"
          @click="selectCourseFilter(course.id)"
        >
          <span class="flex items-center gap-1.5 font-mono text-xs font-bold">
            <span>{{ course.code }}</span>
            <span v-if="course.viewerClubRole === 'CAPTAIN'" class="text-[10px] underline">
              Captain
            </span>
          </span>
          <span class="max-w-[11rem] truncate text-[11px] font-medium opacity-90">
            {{ course.clubName }}
          </span>
          <span class="font-mono text-[10px] opacity-80">
            {{ course.memberCount }} members · {{ course.activeMeetCount }} open
          </span>
        </button>
      </div>
    </section>

    <!-- 7-Day WIB Horizontal Date Strip + Vibe/Comfort Filters -->
    <section aria-label="Schedule and lobby filters" class="space-y-3">
      <div class="flex items-center gap-2 overflow-x-auto pb-1">
        <Calendar class="h-4 w-4 shrink-0 text-muted" aria-hidden="true" />
        <button
          v-for="day in dateStripItems"
          :key="day.value"
          type="button"
          class="chip-tactile shrink-0 flex-col items-center px-3 py-1.5 text-center"
          :aria-pressed="selectedDate === day.value"
          @click="selectDate(day.value)"
        >
          <span class="font-display text-xs font-bold">{{ day.label }}</span>
          <span class="font-mono text-[10px] opacity-85">{{ day.shortDate }}</span>
        </button>
      </div>

      <div class="flex flex-wrap gap-2">
        <button
          type="button"
          class="chip-tactile text-xs font-semibold"
          :aria-pressed="openOnly"
          @click="toggleOpenOnly"
        >
          <Users class="h-3.5 w-3.5" aria-hidden="true" />
          <span>Open Seats Only</span>
        </button>

        <button
          type="button"
          class="chip-tactile text-xs font-semibold"
          :aria-pressed="clubFeaturedOnly"
          @click="toggleClubFeatured"
        >
          <Sparkles class="h-3.5 w-3.5" aria-hidden="true" />
          <span>Official Club Meet</span>
        </button>

        <button
          v-for="tag in [ComfortTag.GIRLS_ONLY, ComfortTag.SILENT_FOCUS, ComfortTag.PEER_MENTOR_ASSISTED]"
          :key="tag"
          type="button"
          class="chip-tactile text-xs font-semibold"
          :aria-pressed="selectedTag === tag"
          @click="toggleTag(tag)"
        >
          {{ formatComfortLabel(tag) }}
        </button>
      </div>
    </section>

    <div v-if="loading" class="quest-card p-6 text-sm text-muted">
      Loading matching study meets...
    </div>

    <div
      v-else-if="errorMessage"
      role="alert"
      class="quest-card flex flex-wrap items-center justify-between gap-3 border-[var(--status-occupied-border)] bg-[var(--status-occupied-bg)] p-6 text-sm text-[var(--status-occupied-ink)]"
    >
      <span>{{ errorMessage }}</span>
      <button
        type="button"
        class="btn-tactile btn-surface px-4 py-2 text-xs"
        @click="fetchMeets"
      >
        Retry
      </button>
    </div>

    <div
      v-else-if="meets.length === 0"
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
          <h2 class="heading-section text-ink">No open meets match the active filters</h2>
          <p class="text-sm text-muted">
            Switch to All Days or open the Host Wizard to launch a fresh session in Labtek V.
          </p>
        </div>
      </div>

      <div class="flex flex-wrap gap-2.5">
        <button
          type="button"
          class="btn-tactile btn-surface px-4 py-2 text-xs"
          @click="resetFilters"
        >
          Reset Filters
        </button>
        <NuxtLink
          to="/host"
          class="btn-tactile btn-cobalt px-4 py-2 text-xs"
        >
          Host Study Meet
        </NuxtLink>
      </div>
    </div>

    <!-- Reclub x Duolingo Study Meet Feed -->
    <div v-else class="lobby-grid">
      <div class="lobby-grid-items">
        <article
          v-for="meet in meets"
          :key="meet.id"
          class="ticket-card flex flex-col justify-between"
        >
          <!-- Upper Club & Schedule Header -->
          <div class="space-y-3 p-5">
            <div class="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-recessed px-3 py-1.5 font-mono text-xs font-bold text-ink">
              <span>{{ meet.pod.code }} · {{ meet.startTimeWib }}-{{ meet.endTimeWib }} WIB</span>
              <span class="text-muted">{{ meet.wibDate }}</span>
            </div>

            <div class="flex flex-wrap items-center gap-1.5">
              <span class="rounded-lg border-2 border-brand bg-brand-soft px-2.5 py-0.5 font-mono text-xs font-bold text-ink">
                {{ meet.course.code }}
              </span>
              <span class="text-xs font-bold text-ink">{{ meet.course.clubName }}</span>
              <span
                v-if="meet.isClubFeatured"
                class="inline-flex items-center gap-1 rounded-md border border-[var(--accent-edge)] bg-[var(--accent-primary)] px-2 py-0.5 text-[11px] font-bold text-[var(--accent-primary-ink)]"
              >
                <Sparkles class="h-3 w-3" aria-hidden="true" />
                Official Club
              </span>
              <span class="ml-auto inline-flex items-center gap-1 rounded-md border border-line bg-recessed px-2 py-0.5 text-[11px] font-semibold text-muted">
                <Flame class="h-3 w-3" aria-hidden="true" />
                {{ formatVibeLabel(meet.vibePreset) }}
              </span>
            </div>

            <div class="space-y-1">
              <h2 class="heading-section text-ink">{{ meet.title }}</h2>
              <p v-if="meet.goalNote" class="text-sm text-muted">{{ meet.goalNote }}</p>
            </div>

            <div v-if="meet.topicTitles.length > 0" class="flex flex-wrap gap-1.5">
              <span
                v-for="topic in meet.topicTitles"
                :key="topic"
                class="rounded-lg border border-line bg-recessed px-2.5 py-1 text-xs font-medium text-ink"
              >
                {{ topic }}
              </span>
            </div>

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
          </div>

          <div class="ticket-divider" />

          <!-- Reclub Visual Seat Facepile Stub -->
          <div class="space-y-3 p-5 pt-4">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div class="flex flex-wrap items-center gap-1.5" aria-label="Seat lineup">
                <span
                  v-for="member in meet.rosterPreview"
                  :key="member.userId"
                  class="seat-avatar"
                  :title="`${member.displayName}${member.isHost ? ' (Host)' : ''}`"
                >
                  {{ member.initials }}
                </span>

                <NuxtLink
                  v-for="slotIdx in openSlotCount(meet)"
                  :key="`open-${meet.id}-${slotIdx}`"
                  :to="`/meets/${meet.id}`"
                  class="seat-open-circle hover:border-brand hover:text-ink"
                  :aria-label="`Open seat at ${meet.title}`"
                  title="Open seat: click to view lobby & claim via MCQ"
                >
                  +
                </NuxtLink>
              </div>

              <span
                class="rounded-lg border-2 px-2.5 py-1 font-mono text-xs font-bold"
                :class="
                  openSlotCount(meet) > 0
                    ? 'border-[var(--status-available-border)] bg-[var(--status-available-bg)] text-[var(--status-available-ink)]'
                    : 'border-[var(--status-grace-border)] bg-[var(--status-grace-bg)] text-[var(--status-grace-ink)]'
                "
              >
                {{
                  openSlotCount(meet) > 0
                    ? `${openSlotCount(meet)} spot${openSlotCount(meet) === 1 ? '' : 's'} left`
                    : `Full · ${meet.waitlistCount} waitlisted`
                }}
              </span>
            </div>

            <div class="flex items-center justify-between gap-2 text-xs text-muted">
              <span>
                Host: <strong class="text-ink">{{ meet.host.fullName }}</strong>
                <template v-if="meet.host.isClubLeader"> (Club Captain)</template>
                <template v-else-if="meet.host.isPeerMentor"> (Peer Mentor)</template>
              </span>
              <span class="font-mono">{{ meet.confirmedCount }}/{{ meet.seatLimit }} seated</span>
            </div>

            <p
              v-if="meet.eligibility.reason"
              class="flex items-center gap-2 rounded-xl border-2 border-[var(--status-grace-border)] bg-[var(--status-grace-bg)] px-3 py-2 text-xs font-semibold text-[var(--status-grace-ink)]"
            >
              <Lock class="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{{ meet.eligibility.reason }}</span>
            </p>

            <div class="flex items-center justify-between gap-2 pt-0.5">
              <span class="rounded-md border border-line bg-recessed px-2 py-0.5 font-mono text-[11px] font-semibold text-muted">
                Free cancel until H-30m
              </span>
              <NuxtLink
                :to="`/meets/${meet.id}`"
                class="btn-tactile px-4 py-2 text-xs"
                :class="
                  meet.eligibility.canJoin || meet.eligibility.viewerStatus || meet.eligibility.isHost
                    ? openSlotCount(meet) > 0 || meet.eligibility.viewerStatus || meet.eligibility.isHost
                      ? 'btn-cobalt'
                      : 'btn-gold'
                    : 'btn-surface'
                "
              >
                {{
                  meet.eligibility.isHost
                    ? 'Manage Meet'
                    : meet.eligibility.viewerStatus === 'CONFIRMED'
                      ? 'Seated · View Roster'
                      : meet.eligibility.viewerStatus === 'WAITLISTED'
                        ? 'Waitlisted · View'
                        : meet.eligibility.canJoin
                          ? openSlotCount(meet) > 0
                            ? 'View Roster & Join'
                            : 'Join Waitlist'
                          : 'View Roster'
                }}
              </NuxtLink>
            </div>
          </div>
        </article>
      </div>
    </div>
  </div>
</template>
