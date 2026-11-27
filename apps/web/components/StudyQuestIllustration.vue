<script setup lang="ts">
defineProps<{
  variant: 'welcome' | 'empty';
}>();
</script>

<template>
  <svg
    v-if="variant === 'welcome'"
    viewBox="0 0 220 92"
    width="220"
    height="92"
    class="h-20 w-auto shrink-0"
    aria-hidden="true"
  >
    <!-- 3D Discussion Pod Tile -->
    <rect x="8" y="20" width="96" height="62" rx="14" fill="var(--brand-lip)" />
    <rect
      x="8"
      y="14"
      width="96"
      height="62"
      rx="14"
      fill="var(--brand-tint)"
      stroke="var(--brand-primary)"
      stroke-width="2.5"
    />
    <!-- Tabletop & 4 stools -->
    <circle cx="38" cy="28" r="5.5" fill="var(--accent-primary)" stroke="var(--accent-edge)" stroke-width="1.5" />
    <circle cx="74" cy="28" r="5.5" fill="var(--status-available-border)" stroke="var(--status-available-lip)" stroke-width="1.5" />
    <circle cx="38" cy="60" r="5.5" fill="var(--brand-primary)" />
    <circle cx="74" cy="60" r="5.5" fill="var(--bg-surface)" stroke="var(--border-control)" stroke-width="1.5" />
    <rect x="34" y="37" width="44" height="15" rx="6" fill="var(--bg-surface)" stroke="var(--brand-primary)" stroke-width="2" />

    <!-- Golden MCQ Ticket Stub -->
    <g transform="translate(116, 16)">
      <rect x="0" y="6" width="94" height="58" rx="12" fill="var(--accent-lip)" />
      <rect
        x="0"
        y="0"
        width="94"
        height="58"
        rx="12"
        fill="var(--accent-primary)"
        stroke="var(--accent-edge)"
        stroke-width="2"
      />
      <line x1="62" y1="4" x2="62" y2="54" stroke="var(--accent-edge)" stroke-width="2" stroke-dasharray="4 3" />
      <text
        x="12"
        y="25"
        fill="#181D27"
        font-size="11"
        font-weight="700"
        font-family="JetBrains Mono Variable, monospace"
      >
        MCQ PASS
      </text>
      <text
        x="12"
        y="42"
        fill="#181D27"
        font-size="10"
        font-weight="600"
        font-family="JetBrains Mono Variable, monospace"
      >
        POD-01
      </text>
      <circle cx="78" cy="29" r="8" fill="#FFFDF7" stroke="var(--accent-edge)" stroke-width="2" />
      <path d="M74.5 29.5 L77 32 L82 26.5" fill="none" stroke="#14532D" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" />
    </g>
  </svg>

  <svg
    v-else
    viewBox="0 0 140 84"
    width="140"
    height="84"
    class="h-20 w-auto"
    aria-hidden="true"
  >
    <rect x="14" y="16" width="112" height="56" rx="14" fill="var(--card-lip)" />
    <rect
      x="14"
      y="10"
      width="112"
      height="56"
      rx="14"
      fill="var(--bg-recessed)"
      stroke="var(--border-control)"
      stroke-width="2"
    />
    <rect x="44" y="28" width="52" height="20" rx="6" fill="var(--bg-surface)" stroke="var(--border-control)" stroke-width="2" />
    <circle cx="54" cy="20" r="5" fill="var(--bg-surface)" stroke="var(--border-control)" stroke-width="1.8" />
    <circle cx="86" cy="20" r="5" fill="var(--bg-surface)" stroke="var(--border-control)" stroke-width="1.8" />
    <circle cx="54" cy="56" r="5" fill="var(--bg-surface)" stroke="var(--border-control)" stroke-width="1.8" />
    <circle cx="86" cy="56" r="5" fill="var(--bg-surface)" stroke="var(--border-control)" stroke-width="1.8" />
  </svg>
</template>
