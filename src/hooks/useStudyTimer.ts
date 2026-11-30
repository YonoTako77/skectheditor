import { useSyncExternalStore } from 'react';

export type TimerMode = 'countdown' | 'stopwatch';

export interface StudyTimerSnapshot {
  mode: TimerMode;
  durationSec: number;
  displaySec: number;
  progress: number; // 0..1 (countdown: remaining / total, stopwatch: 0)
  isRunning: boolean;
  isFinished: boolean;
  isWarning: boolean; // countdown running & <= 10s
  soundEnabled: boolean;
}

interface TimerPrefs {
  mode: TimerMode;
  durationSec: number;
  soundEnabled: boolean;
}

const PREFS_STORAGE_KEY = 'etude-timer-prefs-v1';
const DEFAULT_DURATION_SEC = 300; // 5分
const MIN_DURATION_SEC = 5;
const MAX_DURATION_SEC = 180 * 60 + 59; // 180分59秒

function clampDurationSec(sec: number): number {
  if (!Number.isFinite(sec)) return DEFAULT_DURATION_SEC;
  return Math.max(MIN_DURATION_SEC, Math.min(MAX_DURATION_SEC, Math.round(sec)));
}

function loadPrefs(): TimerPrefs {
  try {
    const raw = window.localStorage.getItem(PREFS_STORAGE_KEY);
    if (!raw) {
      return {
        mode: 'countdown',
        durationSec: DEFAULT_DURATION_SEC,
        soundEnabled: true,
      };
    }
    const parsed = JSON.parse(raw) as Partial<TimerPrefs>;
    return {
      mode: parsed.mode === 'stopwatch' ? 'stopwatch' : 'countdown',
      durationSec: clampDurationSec(parsed.durationSec ?? DEFAULT_DURATION_SEC),
      soundEnabled:
        typeof parsed.soundEnabled === 'boolean' ? parsed.soundEnabled : true,
    };
  } catch {
    return {
      mode: 'countdown',
      durationSec: DEFAULT_DURATION_SEC,
      soundEnabled: true,
    };
  }
}

function savePrefs(prefs: TimerPrefs): void {
  try {
    window.localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Private mode or storage quota full — safely ignore
  }
}

// --- Web Audio API やさしいチャイム音（外部音声不要・オフラインPWA完全対応） ---

let sharedAudioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (sharedAudioCtx) return sharedAudioCtx;
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;
  if (!Ctor) return null;
  try {
    sharedAudioCtx = new Ctor();
    return sharedAudioCtx;
  } catch {
    return null;
  }
}

function unlockAudio(): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  if (ctx.state === 'suspended') {
    void ctx.resume().catch(() => {});
  }
}

function playTimerChime(): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  try {
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }
    const now = ctx.currentTime;
    // 穏やかな2音チャイム（C5 -> G5）
    const notes = [
      { freq: 523.25, offset: 0, duration: 0.55, peak: 0.13 },
      { freq: 783.99, offset: 0.2, duration: 0.85, peak: 0.14 },
    ];

    for (const note of notes) {
      const osc = ctx.createOscillator();
      const harmonic = ctx.createOscillator();
      const gain = ctx.createGain();
      const harmonicGain = ctx.createGain();

      osc.type = 'sine';
      osc.frequency.setValueAtTime(note.freq, now + note.offset);

      harmonic.type = 'triangle';
      harmonic.frequency.setValueAtTime(note.freq * 2, now + note.offset);

      gain.gain.setValueAtTime(0.0001, now + note.offset);
      gain.gain.exponentialRampToValueAtTime(
        note.peak,
        now + note.offset + 0.025
      );
      gain.gain.exponentialRampToValueAtTime(
        0.0001,
        now + note.offset + note.duration
      );

      harmonicGain.gain.setValueAtTime(0.0001, now + note.offset);
      harmonicGain.gain.exponentialRampToValueAtTime(
        note.peak * 0.18,
        now + note.offset + 0.02
      );
      harmonicGain.gain.exponentialRampToValueAtTime(
        0.0001,
        now + note.offset + note.duration * 0.7
      );

      osc.connect(gain);
      harmonic.connect(harmonicGain);
      gain.connect(ctx.destination);
      harmonicGain.connect(ctx.destination);

      osc.start(now + note.offset);
      harmonic.start(now + note.offset);
      osc.stop(now + note.offset + note.duration + 0.02);
      harmonic.stop(now + note.offset + note.duration + 0.02);
    }
  } catch {
    // Audio playback unavailable — fail silently
  }
}

// --- 独立タイマーストア（App本体やキャンバスを再レンダリングしない） ---

const initialPrefs =
  typeof window !== 'undefined'
    ? loadPrefs()
    : {
        mode: 'countdown' as TimerMode,
        durationSec: DEFAULT_DURATION_SEC,
        soundEnabled: true,
      };

let mode: TimerMode = initialPrefs.mode;
let durationSec = initialPrefs.durationSec;
let remainingMs = durationSec * 1000;
let elapsedMs = 0;
let isRunning = false;
let isFinished = false;
let soundEnabled = initialPrefs.soundEnabled;

let targetEndAt = 0;
let stopwatchAnchorAt = 0;
let tickIntervalId: number | null = null;

const listeners = new Set<() => void>();

function computeSnapshot(): StudyTimerSnapshot {
  const totalMs = Math.max(1000, durationSec * 1000);
  const displaySec =
    mode === 'countdown'
      ? remainingMs > 0
        ? Math.ceil(remainingMs / 1000)
        : 0
      : Math.floor(elapsedMs / 1000);

  const progress =
    mode === 'countdown' ? Math.max(0, Math.min(1, remainingMs / totalMs)) : 0;

  const isWarning =
    mode === 'countdown' && isRunning && remainingMs > 0 && remainingMs <= 10000;

  return {
    mode,
    durationSec,
    displaySec,
    progress,
    isRunning,
    isFinished,
    isWarning,
    soundEnabled,
  };
}

let cachedSnapshot: StudyTimerSnapshot = computeSnapshot();

function snapshotsEqual(a: StudyTimerSnapshot, b: StudyTimerSnapshot): boolean {
  return (
    a.mode === b.mode &&
    a.durationSec === b.durationSec &&
    a.displaySec === b.displaySec &&
    a.isRunning === b.isRunning &&
    a.isFinished === b.isFinished &&
    a.isWarning === b.isWarning &&
    a.soundEnabled === b.soundEnabled &&
    Math.abs(a.progress - b.progress) < 0.002
  );
}

function emitIfChanged(force = false): void {
  const next = computeSnapshot();
  if (!force && snapshotsEqual(cachedSnapshot, next)) return;
  cachedSnapshot = next;
  for (const listener of listeners) {
    listener();
  }
}

function stopInterval(): void {
  if (tickIntervalId !== null) {
    window.clearInterval(tickIntervalId);
    tickIntervalId = null;
  }
}

function tick(): void {
  if (!isRunning) {
    stopInterval();
    return;
  }

  const now = Date.now();
  if (mode === 'countdown') {
    const nextRemaining = Math.max(0, targetEndAt - now);
    remainingMs = nextRemaining;
    if (nextRemaining <= 0) {
      isRunning = false;
      isFinished = true;
      stopInterval();
      if (soundEnabled) {
        playTimerChime();
      }
      emitIfChanged(true);
      return;
    }
    emitIfChanged(false);
  } else {
    elapsedMs = Math.max(0, now - stopwatchAnchorAt);
    emitIfChanged(false);
  }
}

function startInterval(): void {
  stopInterval();
  tickIntervalId = window.setInterval(tick, 200);
}

export const studyTimerActions = {
  setMode(nextMode: TimerMode): void {
    if (mode === nextMode) return;
    if (isRunning) {
      // 切り替え時に現在の経過／残りを確定して一時停止
      tick();
      isRunning = false;
      stopInterval();
    }
    mode = nextMode;
    isFinished = false;
    savePrefs({ mode, durationSec, soundEnabled });
    emitIfChanged(true);
  },

  setDurationSec(nextSec: number): void {
    const clamped = clampDurationSec(nextSec);
    if (isRunning && mode === 'countdown') {
      isRunning = false;
      stopInterval();
    }
    durationSec = clamped;
    remainingMs = clamped * 1000;
    isFinished = false;
    savePrefs({ mode, durationSec, soundEnabled });
    emitIfChanged(true);
  },

  start(): void {
    unlockAudio();
    if (isRunning) return;

    const now = Date.now();
    if (mode === 'countdown') {
      if (remainingMs <= 0) {
        remainingMs = durationSec * 1000;
      }
      isFinished = false;
      targetEndAt = now + remainingMs;
    } else {
      isFinished = false;
      stopwatchAnchorAt = now - elapsedMs;
    }

    isRunning = true;
    startInterval();
    emitIfChanged(true);
  },

  pause(): void {
    if (!isRunning) return;
    const now = Date.now();
    if (mode === 'countdown') {
      remainingMs = Math.max(0, targetEndAt - now);
    } else {
      elapsedMs = Math.max(0, now - stopwatchAnchorAt);
    }
    isRunning = false;
    stopInterval();
    emitIfChanged(true);
  },

  toggle(): void {
    if (isRunning) {
      studyTimerActions.pause();
    } else {
      studyTimerActions.start();
    }
  },

  reset(): void {
    isRunning = false;
    isFinished = false;
    stopInterval();
    if (mode === 'countdown') {
      remainingMs = durationSec * 1000;
    } else {
      elapsedMs = 0;
    }
    emitIfChanged(true);
  },

  restartCountdown(): void {
    unlockAudio();
    mode = 'countdown';
    remainingMs = durationSec * 1000;
    isFinished = false;
    targetEndAt = Date.now() + remainingMs;
    isRunning = true;
    savePrefs({ mode, durationSec, soundEnabled });
    startInterval();
    emitIfChanged(true);
  },

  dismissFinished(): void {
    if (!isFinished) return;
    isFinished = false;
    if (mode === 'countdown' && remainingMs <= 0) {
      remainingMs = durationSec * 1000;
    }
    emitIfChanged(true);
  },

  toggleSound(): void {
    soundEnabled = !soundEnabled;
    if (soundEnabled) {
      unlockAudio();
    }
    savePrefs({ mode, durationSec, soundEnabled });
    emitIfChanged(true);
  },
};

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getSnapshot(): StudyTimerSnapshot {
  return cachedSnapshot;
}

export function useStudyTimer(): StudyTimerSnapshot {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

export function formatTimerDisplay(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  const mm = String(mins).padStart(2, '0');
  const ss = String(secs).padStart(2, '0');
  if (hours > 0) {
    return `${hours}:${mm}:${ss}`;
  }
  return `${mm}:${ss}`;
}
