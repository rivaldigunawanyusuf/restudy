const SFX_STORAGE_KEY = 'restudy_sfx';

let sharedAudioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (!import.meta.client) {
    return null;
  }
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) {
    return null;
  }
  try {
    if (!sharedAudioCtx) {
      sharedAudioCtx = new Ctor();
    }
    if (sharedAudioCtx.state === 'suspended') {
      void sharedAudioCtx.resume();
    }
    return sharedAudioCtx;
  } catch {
    return null;
  }
}

function playNotes(notes: Array<{ freq: number; delayMs: number; durationMs: number; gain?: number }>) {
  const ctx = getAudioContext();
  if (!ctx) {
    return;
  }
  try {
    const baseTime = ctx.currentTime;
    for (const note of notes) {
      const start = baseTime + note.delayMs / 1000;
      const stop = start + note.durationMs / 1000;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(note.freq, start);

      const peak = note.gain ?? 0.08;
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(peak, start + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, stop);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(stop + 0.02);
    }
  } catch {
    // Ignore Web Audio errors on restricted headless browsers.
  }
}

export function useSoundEffects() {
  const soundEnabled = useState<boolean>('restudy-sfx-enabled', () => {
    if (!import.meta.client) {
      return true;
    }
    try {
      const saved = window.localStorage.getItem(SFX_STORAGE_KEY);
      if (saved === 'off') return false;
      if (saved === 'on') return true;
      return !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    } catch {
      return true;
    }
  });

  function setSoundEnabled(next: boolean): void {
    soundEnabled.value = next;
    if (import.meta.client) {
      try {
        window.localStorage.setItem(SFX_STORAGE_KEY, next ? 'on' : 'off');
      } catch {
        // Ignore storage errors in private contexts.
      }
    }
    if (next) {
      playNotes([
        { freq: 523.25, delayMs: 0, durationMs: 80, gain: 0.06 },
        { freq: 659.25, delayMs: 55, durationMs: 110, gain: 0.07 },
      ]);
    }
  }

  function toggleSound(): void {
    setSoundEnabled(!soundEnabled.value);
  }

  function playTap(): void {
    if (!soundEnabled.value) return;
    playNotes([{ freq: 587.33, delayMs: 0, durationMs: 55, gain: 0.045 }]);
  }

  function playTicketJoin(): void {
    if (!soundEnabled.value) return;
    playNotes([
      { freq: 523.25, delayMs: 0, durationMs: 90, gain: 0.07 },
      { freq: 659.25, delayMs: 70, durationMs: 95, gain: 0.07 },
      { freq: 783.99, delayMs: 140, durationMs: 140, gain: 0.085 },
      { freq: 1046.5, delayMs: 220, durationMs: 190, gain: 0.085 },
    ]);
  }

  function playWaitlist(): void {
    if (!soundEnabled.value) return;
    playNotes([
      { freq: 440, delayMs: 0, durationMs: 85, gain: 0.06 },
      { freq: 554.37, delayMs: 75, durationMs: 120, gain: 0.065 },
    ]);
  }

  function playSuccess(): void {
    if (!soundEnabled.value) return;
    playNotes([
      { freq: 523.25, delayMs: 0, durationMs: 90, gain: 0.065 },
      { freq: 659.25, delayMs: 65, durationMs: 100, gain: 0.07 },
      { freq: 783.99, delayMs: 130, durationMs: 150, gain: 0.08 },
    ]);
  }

  function playError(): void {
    if (!soundEnabled.value) return;
    playNotes([
      { freq: 293.66, delayMs: 0, durationMs: 95, gain: 0.06 },
      { freq: 233.08, delayMs: 85, durationMs: 130, gain: 0.065 },
    ]);
  }

  return {
    soundEnabled: readonly(soundEnabled),
    setSoundEnabled,
    toggleSound,
    playTap,
    playTicketJoin,
    playWaitlist,
    playSuccess,
    playError,
  };
}
