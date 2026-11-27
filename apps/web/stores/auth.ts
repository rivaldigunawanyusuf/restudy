import type { AuthSessionResponse, SafeUserProfile } from '@restudy/shared';
import { defineStore } from 'pinia';
import { clearOnboardingSkipForUser } from '~/composables/useOnboardingModal';

export const useAuthStore = defineStore('auth', {
  state: () => ({
    user: null as SafeUserProfile | null,
    accessToken: null as string | null,
    initialized: false,
    initializingPromise: null as Promise<void> | null,
  }),

  getters: {
    isAuthenticated: (state) => Boolean(state.accessToken && state.user),
    isStaff: (state) => state.user?.role === 'CAMPUS_STAFF',
    userInitials: (state) => {
      const name = state.user?.fullName ?? '';
      const parts = name
        .replace(/\(.*?\)/g, '')
        .trim()
        .split(/\s+/)
        .filter(Boolean);
      if (parts.length === 0) return 'RS';
      if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
      return `${parts[0]![0] ?? ''}${parts[parts.length - 1]![0] ?? ''}`.toUpperCase();
    },
  },

  actions: {
    setSession(session: AuthSessionResponse) {
      this.accessToken = session.accessToken;
      this.user = session.user;
      this.initialized = true;
    },

    clearSession() {
      this.accessToken = null;
      this.user = null;
      this.initialized = true;
    },

    async initSession(): Promise<void> {
      if (this.initialized) {
        return;
      }
      if (this.initializingPromise) {
        return this.initializingPromise;
      }

      this.initializingPromise = (async () => {
        await this.refreshSession();
        this.initialized = true;
        this.initializingPromise = null;
      })();

      return this.initializingPromise;
    },

    async refreshSession(): Promise<boolean> {
      const config = useRuntimeConfig();
      try {
        const session = await $fetch<AuthSessionResponse>(`${config.public.apiBase}/auth/refresh`, {
          method: 'POST',
          credentials: 'include',
        });
        this.setSession(session);
        return true;
      } catch {
        this.clearSession();
        return false;
      }
    },

    async login(email: string, password: string): Promise<SafeUserProfile> {
      const config = useRuntimeConfig();
      const session = await $fetch<AuthSessionResponse>(`${config.public.apiBase}/auth/login`, {
        method: 'POST',
        body: { email, password },
        credentials: 'include',
      });
      this.setSession(session);
      return session.user;
    },

    async logout(): Promise<void> {
      const config = useRuntimeConfig();
      const previousUserId = this.user?.id;
      try {
        await $fetch(`${config.public.apiBase}/auth/logout`, {
          method: 'POST',
          credentials: 'include',
        });
      } finally {
        if (previousUserId) {
          clearOnboardingSkipForUser(previousUserId);
        }
        this.clearSession();
      }
    },

    async saveCourses(courseIds: string[]): Promise<void> {
      const config = useRuntimeConfig();
      if (!this.accessToken) {
        throw new Error('Authentication required.');
      }
      const updated = await $fetch<{ enrolledCourseIds: string[]; needsOnboarding: boolean }>(
        `${config.public.apiBase}/users/me/courses`,
        {
          method: 'PUT',
          headers: { Authorization: `Bearer ${this.accessToken}` },
          body: { courseIds },
          credentials: 'include',
        },
      );

      if (this.user) {
        this.user = {
          ...this.user,
          enrolledCourseIds: updated.enrolledCourseIds,
          needsOnboarding: updated.needsOnboarding,
        };
      }
    },
  },
});
