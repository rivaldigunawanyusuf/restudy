<script setup lang="ts">
useHead({
  title: 'Course Study Clubs · Restudy',
});

onMounted(() => {
  void navigateTo({ path: '/', query: { onboarding: '1' } }, { replace: true });
});
</script>

<template>
  <div class="mx-auto max-w-xl">
    <section class="quest-card space-y-3 p-6 text-sm text-muted">
      <h1 class="heading-section text-ink">Opening Course Study Clubs...</h1>
      <p>
        Club selection now opens directly on Explore Clubs so you can join or skip anytime.
      </p>
      <NuxtLink to="/?onboarding=1" class="btn-tactile btn-cobalt inline-flex px-4 py-2 text-xs">
        Continue to Explore Clubs
      </NuxtLink>
    </section>
  </div>
</template>
