import { useAuthStore } from '~/stores/auth';

export interface ApiRequestErrorPayload {
  error?: {
    code?: string;
    message?: string;
    details?: Record<string, unknown>;
  };
}

export function extractApiErrorMessage(err: unknown, fallback = 'Request failed.'): string {
  const fetchErr = err as { data?: ApiRequestErrorPayload; message?: string };
  return fetchErr?.data?.error?.message ?? fetchErr?.message ?? fallback;
}

export function useApi() {
  const config = useRuntimeConfig();
  const auth = useAuthStore();

  async function request<T>(
    path: string,
    options: Parameters<typeof $fetch<T>>[1] = {},
    allowRefreshRetry = true,
  ): Promise<T> {
    const headers = new Headers(options.headers as HeadersInit | undefined);
    if (auth.accessToken) {
      headers.set('Authorization', `Bearer ${auth.accessToken}`);
    }

    try {
      return await $fetch<T>(`${config.public.apiBase}${path}`, {
        ...options,
        headers,
        credentials: 'include',
      });
    } catch (err: unknown) {
      const status = (err as { status?: number; response?: { status?: number } })?.status ??
        (err as { response?: { status?: number } })?.response?.status;

      if (status === 401 && allowRefreshRetry && !path.startsWith('/auth/')) {
        const refreshed = await auth.refreshSession();
        if (refreshed) {
          return request<T>(path, options, false);
        }
      }
      throw err;
    }
  }

  return {
    request,
    apiBase: config.public.apiBase,
  };
}
