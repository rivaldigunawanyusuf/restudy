import { useAuthStore } from '~/stores/auth';

export default defineNuxtRouteMiddleware(async (to) => {
  if (to.path.startsWith('/kiosk/')) {
    return;
  }

  const auth = useAuthStore();
  await auth.initSession();

  if (to.path === '/login') {
    if (auth.isAuthenticated) {
      return navigateTo('/');
    }
    return;
  }

  if (!auth.isAuthenticated) {
    return navigateTo('/login');
  }

  if (to.path === '/admin' && !auth.isStaff) {
    return navigateTo('/');
  }
});
