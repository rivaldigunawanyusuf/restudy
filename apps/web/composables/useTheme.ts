import { computed, onMounted, onUnmounted } from 'vue';

export type ThemePreference = 'system' | 'light' | 'dark';

const STORAGE_KEY = 'color-scheme';
let listenersAttached = false;

export function useTheme() {
  const preference = useState<ThemePreference>('restudy-theme-preference', () => 'system');
  const systemDark = useState<boolean>('restudy-theme-system-dark', () => false);

  const resolvedTheme = computed<'light' | 'dark'>(() => {
    if (preference.value === 'light' || preference.value === 'dark') {
      return preference.value;
    }
    return systemDark.value ? 'dark' : 'light';
  });

  function syncMeta(pref: ThemePreference): void {
    if (!import.meta.client) {
      return;
    }
    const meta = document.querySelector('meta[name="color-scheme"]');
    if (meta) {
      meta.setAttribute('content', pref === 'system' ? 'light dark' : pref);
    }
  }

  function readStoredPreference(): ThemePreference {
    if (!import.meta.client) {
      return 'system';
    }
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      return raw === 'light' || raw === 'dark' ? raw : 'system';
    } catch {
      return 'system';
    }
  }

  function setPreference(next: ThemePreference): void {
    preference.value = next;
    syncMeta(next);
    if (!import.meta.client) {
      return;
    }
    try {
      if (next === 'system') {
        localStorage.removeItem(STORAGE_KEY);
      } else {
        localStorage.setItem(STORAGE_KEY, next);
      }
    } catch {
      // Ignore storage failures when private mode blocks localStorage.
    }
  }

  function toggleTwoState(): void {
    const target = resolvedTheme.value === 'dark' ? 'light' : 'dark';
    const currentOsScheme = systemDark.value ? 'dark' : 'light';
    // Returning to the current OS scheme removes the override so OS changes resume taking effect.
    setPreference(target === currentOsScheme ? 'system' : target);
  }

  let mediaQuery: MediaQueryList | null = null;

  function onMediaChange(e: MediaQueryListEvent): void {
    systemDark.value = e.matches;
  }

  function onStorageChange(e: StorageEvent): void {
    if (e.key === STORAGE_KEY) {
      preference.value = readStoredPreference();
      syncMeta(preference.value);
    }
  }

  onMounted(() => {
    mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
    systemDark.value = mediaQuery.matches;
    preference.value = readStoredPreference();
    syncMeta(preference.value);
    if (!listenersAttached) {
      mediaQuery.addEventListener('change', onMediaChange);
      window.addEventListener('storage', onStorageChange);
      listenersAttached = true;
    }
  });

  onUnmounted(() => {
    if (listenersAttached) {
      mediaQuery?.removeEventListener('change', onMediaChange);
      window.removeEventListener('storage', onStorageChange);
      listenersAttached = false;
    }
  });

  return {
    preference,
    resolvedTheme,
    systemDark,
    setPreference,
    toggleTwoState,
  };
}
