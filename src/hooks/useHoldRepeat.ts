import React, { useCallback, useEffect, useRef } from 'react';

export const HISTORY_REPEAT_INITIAL_DELAY_MS = 350;
export const HISTORY_REPEAT_INTERVAL_MS = 100;

interface UseHoldRepeatOptions {
  action: () => void;
  disabled: boolean;
  initialDelayMs?: number;
  intervalMs?: number;
}

/**
 * UIボタンの長押し連続実行（マウス／ペン／タッチ対応・キーボードEnter/Space二重発火防止）
 */
export function useHoldRepeat({
  action,
  disabled,
  initialDelayMs = HISTORY_REPEAT_INITIAL_DELAY_MS,
  intervalMs = HISTORY_REPEAT_INTERVAL_MS,
}: UseHoldRepeatOptions) {
  const actionRef = useRef(action);
  actionRef.current = action;

  const disabledRef = useRef(disabled);
  disabledRef.current = disabled;

  const delayTimerRef = useRef<number | null>(null);
  const intervalTimerRef = useRef<number | null>(null);
  const activePointerIdRef = useRef<number | null>(null);
  const lastPointerDownAtRef = useRef<number>(0);

  const stop = useCallback(() => {
    if (delayTimerRef.current !== null) {
      window.clearTimeout(delayTimerRef.current);
      delayTimerRef.current = null;
    }
    if (intervalTimerRef.current !== null) {
      window.clearInterval(intervalTimerRef.current);
      intervalTimerRef.current = null;
    }
    activePointerIdRef.current = null;
  }, []);

  useEffect(() => {
    if (disabled) {
      stop();
    }
  }, [disabled, stop]);

  useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        stop();
      }
    };
    window.addEventListener('blur', stop);
    window.addEventListener('pointerup', stop);
    window.addEventListener('pointercancel', stop);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      stop();
      window.removeEventListener('blur', stop);
      window.removeEventListener('pointerup', stop);
      window.removeEventListener('pointercancel', stop);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [stop]);

  const onPointerDown = useCallback(
    (e: React.PointerEvent<HTMLButtonElement>) => {
      if (disabledRef.current) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;

      e.preventDefault();
      stop();
      lastPointerDownAtRef.current = performance.now();
      activePointerIdRef.current = e.pointerId;

      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // ignore if pointer capture is unavailable
      }

      actionRef.current();

      delayTimerRef.current = window.setTimeout(() => {
        delayTimerRef.current = null;
        if (disabledRef.current) {
          stop();
          return;
        }
        actionRef.current();
        intervalTimerRef.current = window.setInterval(() => {
          if (disabledRef.current) {
            stop();
            return;
          }
          actionRef.current();
        }, intervalMs);
      }, initialDelayMs);
    },
    [initialDelayMs, intervalMs, stop]
  );

  const onPointerUp = useCallback(
    (e: React.PointerEvent<HTMLButtonElement>) => {
      if (
        activePointerIdRef.current === null ||
        activePointerIdRef.current === e.pointerId
      ) {
        try {
          if (e.currentTarget.hasPointerCapture(e.pointerId)) {
            e.currentTarget.releasePointerCapture(e.pointerId);
          }
        } catch {
          // ignore
        }
        stop();
      }
    },
    [stop]
  );

  const onPointerCancel = useCallback(
    (e: React.PointerEvent<HTMLButtonElement>) => {
      onPointerUp(e);
    },
    [onPointerUp]
  );

  const onLostPointerCapture = useCallback(() => {
    stop();
  }, [stop]);

  const onClick = useCallback((e: React.MouseEvent<HTMLButtonElement>) => {
    if (disabledRef.current) return;
    // ポインタ操作は onPointerDown で既に初回実行済み。キーボード操作（Enter/Space）のみ処理
    if (e.detail === 0 && performance.now() - lastPointerDownAtRef.current > 400) {
      actionRef.current();
    }
  }, []);

  const onContextMenu = useCallback((e: React.MouseEvent<HTMLButtonElement>) => {
    e.preventDefault();
  }, []);

  return {
    onPointerDown,
    onPointerUp,
    onPointerCancel,
    onLostPointerCapture,
    onClick,
    onContextMenu,
  };
}
