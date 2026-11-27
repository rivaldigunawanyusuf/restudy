import type { SafeUserProfile } from '@restudy/shared';

export type OnboardingModalMode = 'auto' | 'manual';

const STORAGE_KEY_PREFIX = 'restudy_onboarding_skipped_';

function storageKey(userId: string): string {
  return `${STORAGE_KEY_PREFIX}${userId}`;
}

export function clearOnboardingSkipForUser(userId: string): void {
  if (!import.meta.client) {
    return;
  }
  try {
    sessionStorage.removeItem(storageKey(userId));
  } catch {
    // Ignore storage access errors in restricted browser contexts.
  }
}

export function useOnboardingModal() {
  const isOpen = useState<boolean>('restudy-onboarding-modal-open', () => false);
  const modalMode = useState<OnboardingModalMode>('restudy-onboarding-modal-mode', () => 'manual');
  const clubsUpdatedTick = useState<number>('restudy-clubs-updated-tick', () => 0);

  function isSkippedForUser(userId: string): boolean {
    if (!import.meta.client) {
      return false;
    }
    try {
      return sessionStorage.getItem(storageKey(userId)) === '1';
    } catch {
      return false;
    }
  }

  function markSkippedForUser(userId: string): void {
    if (!import.meta.client) {
      return;
    }
    try {
      sessionStorage.setItem(storageKey(userId), '1');
    } catch {
      // Ignore storage access errors in restricted browser contexts.
    }
  }

  function openOnboardingModal(mode: OnboardingModalMode = 'manual'): void {
    modalMode.value = mode;
    isOpen.value = true;
  }

  function closeOnboardingModal(options?: { markSkipped?: boolean; userId?: string }): void {
    isOpen.value = false;
    if (options?.markSkipped && options.userId) {
      markSkippedForUser(options.userId);
    }
  }

  function maybeAutoOpenForUser(user: SafeUserProfile | null): void {
    if (!import.meta.client || !user?.needsOnboarding) {
      return;
    }
    if (!isSkippedForUser(user.id)) {
      openOnboardingModal('auto');
    }
  }

  function notifyClubsSaved(userId?: string): void {
    if (userId) {
      clearOnboardingSkipForUser(userId);
    }
    clubsUpdatedTick.value += 1;
    isOpen.value = false;
  }

  return {
    isOpen,
    modalMode,
    clubsUpdatedTick,
    openOnboardingModal,
    closeOnboardingModal,
    maybeAutoOpenForUser,
    notifyClubsSaved,
  };
}
