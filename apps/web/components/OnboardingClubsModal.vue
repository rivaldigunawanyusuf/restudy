<script setup lang="ts">
import type { CourseWithTopics, SyllabusTopicItem } from '@restudy/shared';
import { extractApiErrorMessage, useApi } from '~/composables/useApi';

const auth = useAuthStore();
const { request } = useApi();
const { playTap, playSuccess, playError } = useSoundEffects();
const { isOpen, modalMode, closeOnboardingModal, notifyClubsSaved } = useOnboardingModal();

const dialogRef = ref<HTMLDialogElement | null>(null);
const courses = ref<CourseWithTopics[]>([]);
const selectedIds = ref<string[]>([]);
const loading = ref(false);
const saving = ref(false);
const loadError = ref<string | null>(null);
const saveError = ref<string | null>(null);

const isFirstTimeOnboarding = computed(
  () => modalMode.value === 'auto' || Boolean(auth.user?.needsOnboarding),
);

const loadoutPercent = computed(() => {
  if (courses.value.length === 0) return 0;
  return Math.min(100, Math.round((selectedIds.value.length / courses.value.length) * 100));
});

async function loadCourses(forceRefresh = false): Promise<void> {
  selectedIds.value = [...(auth.user?.enrolledCourseIds ?? [])];
  if (courses.value.length > 0 && !forceRefresh) {
    return;
  }

  loading.value = true;
  loadError.value = null;
  try {
    courses.value = await request<CourseWithTopics[]>('/courses');
  } catch (err: unknown) {
    loadError.value = extractApiErrorMessage(err, 'Unable to load active campus clubs.');
  } finally {
    loading.value = false;
  }
}

watch(
  isOpen,
  async (open: boolean) => {
    if (!import.meta.client) {
      return;
    }

    if (open) {
      saveError.value = null;
      void loadCourses();
      await nextTick();
      if (dialogRef.value && !dialogRef.value.open) {
        dialogRef.value.showModal();
      }
      return;
    }

    if (dialogRef.value?.open) {
      dialogRef.value.close();
    }
  },
  { immediate: true },
);

function handleDismiss(): void {
  playTap();
  closeOnboardingModal({
    markSkipped: Boolean(auth.user?.needsOnboarding),
    userId: auth.user?.id,
  });
}

function onBackdropClick(event: MouseEvent): void {
  if (event.target === dialogRef.value) {
    handleDismiss();
  }
}

async function submitCourses(): Promise<void> {
  if (selectedIds.value.length === 0) {
    saveError.value =
      'Select at least 1 Course Study Club, or click Skip for now to explore all clubs.';
    playError();
    return;
  }

  saving.value = true;
  saveError.value = null;
  try {
    await auth.saveCourses(selectedIds.value);
    playSuccess();
    notifyClubsSaved(auth.user?.id);
  } catch (err: unknown) {
    saveError.value = extractApiErrorMessage(err, 'Could not save your club memberships.');
    playError();
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <dialog
    ref="dialogRef"
    aria-labelledby="onboarding-modal-title"
    class="quest-dialog"
    @cancel.prevent="handleDismiss"
    @click="onBackdropClick"
  >
    <form class="space-y-4 p-6" @submit.prevent="submitCourses">
      <div class="flex items-start justify-between gap-3 border-b-2 border-line pb-4">
        <div class="flex items-center gap-3">
          <div class="shrink-0 overflow-hidden rounded-xl border-2 border-line bg-[#FFFDF7] p-1">
            <img
              src="/illustrations/onboarding-clubs.webp"
              alt=""
              width="64"
              height="64"
              class="h-16 w-16 rounded-lg object-cover"
            >
          </div>
          <div class="min-w-0">
            <h2 id="onboarding-modal-title" class="heading-section text-ink">
              Join your Course Study Clubs
            </h2>
            <p class="text-xs text-muted">
              Pick clubs matching your classes this semester, or skip for now and browse all Labtek V sessions.
            </p>
          </div>
        </div>

        <button
          type="button"
          class="btn-tactile btn-surface shrink-0 px-3 py-1.5 text-xs"
          @click="handleDismiss"
        >
          Close
        </button>
      </div>

      <div v-if="loading" class="rounded-xl border-2 border-line bg-recessed p-5 text-sm text-muted">
        Loading active campus clubs...
      </div>

      <div
        v-else-if="loadError"
        role="alert"
        class="flex flex-wrap items-center justify-between gap-3 rounded-xl border-2 border-[var(--status-occupied-border)] bg-[var(--status-occupied-bg)] p-4 text-sm text-[var(--status-occupied-ink)]"
      >
        <span>{{ loadError }}</span>
        <button
          type="button"
          class="btn-tactile btn-surface px-3.5 py-1.5 text-xs"
          @click="loadCourses(true)"
        >
          Retry
        </button>
      </div>

      <div
        v-else-if="courses.length === 0"
        class="rounded-xl border-2 border-line bg-recessed p-5 text-sm text-muted"
      >
        No active clubs are configured yet. Ask Campus Staff to add semester courses.
      </div>

      <template v-else>
        <div
          v-if="saveError"
          role="alert"
          class="rounded-xl border-2 border-[var(--status-occupied-border)] bg-[var(--status-occupied-bg)] px-4 py-3 text-sm font-semibold text-[var(--status-occupied-ink)]"
        >
          {{ saveError }}
        </div>

        <div class="rounded-xl border-2 border-line bg-recessed space-y-2 p-3.5">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <span class="font-display text-sm font-bold text-ink">
              {{ selectedIds.length }} of 12 clubs joined
            </span>
            <span class="font-mono text-xs text-muted">
              {{ selectedIds.length }} / {{ courses.length }} catalog equipped
            </span>
          </div>
          <div class="quest-meter">
            <div class="quest-meter-fill quest-meter-fill-gold" :style="{ width: `${loadoutPercent}%` }" />
          </div>
        </div>

        <ul class="max-h-[45dvh] space-y-3 overflow-y-auto pr-1">
          <li v-for="course in courses" :key="course.id">
            <label
              class="choice-tile flex items-start gap-3 p-3.5"
              :class="selectedIds.includes(course.id) ? 'is-selected' : ''"
            >
              <input
                v-model="selectedIds"
                type="checkbox"
                :value="course.id"
                :disabled="!selectedIds.includes(course.id) && selectedIds.length >= 12"
                class="mt-1 h-5 w-5 shrink-0 rounded border-2 border-control"
                @change="playTap"
              >
              <div class="min-w-0 flex-1 space-y-1.5">
                <div class="flex flex-wrap items-center gap-2">
                  <span class="rounded-lg border-2 border-brand bg-brand-soft px-2 py-0.5 font-mono text-xs font-bold text-ink">
                    {{ course.code }}
                  </span>
                  <span class="font-display text-sm font-bold text-ink">{{ course.clubName }}</span>
                  <span class="ml-auto rounded-md border border-line bg-recessed px-2 py-0.5 font-mono text-[11px] font-semibold text-muted">
                    {{ course.memberCount }} members · {{ course.activeMeetCount }} open
                  </span>
                </div>
                <p v-if="course.clubBio" class="text-xs font-medium text-ink">
                  {{ course.name }} · {{ course.clubBio }}
                </p>
                <p class="text-xs text-muted">
                  {{ course.topics.length }} syllabus topics:
                  {{ course.topics.slice(0, 3).map((t: SyllabusTopicItem) => t.title).join(', ') }}
                  <span v-if="course.topics.length > 3">...</span>
                </p>
              </div>
            </label>
          </li>
        </ul>

        <div class="flex flex-wrap items-center justify-end gap-3 border-t-2 border-line pt-4">
          <button
            type="button"
            class="btn-tactile btn-surface px-4 py-2.5 text-sm"
            @click="handleDismiss"
          >
            {{ isFirstTimeOnboarding ? 'Skip for now' : 'Cancel' }}
          </button>
          <button
            type="submit"
            :disabled="saving"
            class="btn-tactile btn-cobalt px-5 py-2.5 text-sm"
          >
            {{ saving ? 'Saving memberships...' : 'Save My Clubs' }}
          </button>
        </div>
      </template>
    </form>
  </dialog>
</template>
