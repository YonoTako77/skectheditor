import { MutableRefObject, useCallback, useEffect, useRef } from 'react';
import {
  CanvasRefs,
  HistoryEntry,
  MergeDownHistoryEntry,
} from '../types/app';

export const DEFAULT_HISTORY_STEPS = 25;
export const MAX_HISTORY_STEPS = DEFAULT_HISTORY_STEPS;
export const MIN_HISTORY_STEPS = 5;
export const MAX_HISTORY_STEPS_LIMIT = 100;
export const HISTORY_STEP_PRESETS = [10, 25, 50, 100] as const;

const HISTORY_LIMIT_STORAGE_KEY = 'etude-history-limit-v1';

export function clampHistoryLimit(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_HISTORY_STEPS;
  return Math.max(
    MIN_HISTORY_STEPS,
    Math.min(MAX_HISTORY_STEPS_LIMIT, Math.round(value))
  );
}

export function loadHistoryLimit(): number {
  if (typeof window === 'undefined') return DEFAULT_HISTORY_STEPS;
  try {
    const raw = window.localStorage.getItem(HISTORY_LIMIT_STORAGE_KEY);
    if (!raw) return DEFAULT_HISTORY_STEPS;
    const parsed = Number.parseInt(raw, 10);
    if (Number.isNaN(parsed)) return DEFAULT_HISTORY_STEPS;
    return clampHistoryLimit(parsed);
  } catch {
    return DEFAULT_HISTORY_STEPS;
  }
}

export function saveHistoryLimit(limit: number): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      HISTORY_LIMIT_STORAGE_KEY,
      String(clampHistoryLimit(limit))
    );
  } catch {
    // Private mode or storage quota full — safely ignore
  }
}

export type HistoryUndoResult =
  | { type: 'stroke'; layerId: string }
  | { type: 'undo-merge-down'; entry: MergeDownHistoryEntry }
  | null;

export type HistoryRedoResult =
  | { type: 'stroke'; layerId: string }
  | { type: 'redo-merge-down'; entry: MergeDownHistoryEntry }
  | null;

interface UseHistoryOptions {
  canvasRefs: MutableRefObject<CanvasRefs>;
  maxSteps?: number;
  onAvailabilityChange: (
    canUndo: boolean,
    canRedo: boolean,
    undoCount: number,
    redoCount: number
  ) => void;
}

export function useHistory({
  canvasRefs,
  maxSteps = DEFAULT_HISTORY_STEPS,
  onAvailabilityChange,
}: UseHistoryOptions) {
  const maxStepsRef = useRef<number>(clampHistoryLimit(maxSteps));
  maxStepsRef.current = clampHistoryLimit(maxSteps);

  const syncAvailability = useCallback(() => {
    const { undoStack, redoStack } = canvasRefs.current;
    onAvailabilityChange(
      undoStack.length > 0,
      redoStack.length > 0,
      undoStack.length,
      redoStack.length
    );
  }, [canvasRefs, onAvailabilityChange]);

  // 上限回数が引き下げられた場合、超過分の古い履歴を即座に解放する
  useEffect(() => {
    const limit = clampHistoryLimit(maxSteps);
    maxStepsRef.current = limit;
    const refs = canvasRefs.current;
    let trimmed = false;

    if (refs.undoStack.length > limit) {
      refs.undoStack.splice(0, refs.undoStack.length - limit);
      trimmed = true;
    }
    if (refs.redoStack.length > limit) {
      refs.redoStack.splice(0, refs.redoStack.length - limit);
      trimmed = true;
    }

    if (trimmed) {
      syncAvailability();
    }
  }, [canvasRefs, maxSteps, syncAvailability]);

  const pushHistory = useCallback(
    (entry: HistoryEntry) => {
      const refs = canvasRefs.current;
      refs.undoStack.push(entry);
      const limit = maxStepsRef.current;
      if (refs.undoStack.length > limit) {
        refs.undoStack.splice(0, refs.undoStack.length - limit);
      }
      refs.redoStack = [];
      if (entry.kind === 'merge-down') {
        refs.layerSnapshots.delete(entry.upperLayer.id);
        refs.layerSnapshots.set(entry.lowerLayerAfter.id, entry.lowerAfter);
      } else {
        refs.layerSnapshots.set(entry.layerId, entry.after);
      }
      syncAvailability();
    },
    [canvasRefs, syncAvailability]
  );

  const undo = useCallback((): HistoryUndoResult => {
    const refs = canvasRefs.current;
    const limit = maxStepsRef.current;
    let result: HistoryUndoResult = null;

    while (refs.undoStack.length > 0) {
      const entry = refs.undoStack.pop();
      if (!entry) break;

      if (entry.kind === 'merge-down') {
        const lowerCanvas = refs.layerCanvases.get(entry.lowerLayerBefore.id);
        if (
          !lowerCanvas ||
          lowerCanvas.width !== entry.lowerBefore.width ||
          lowerCanvas.height !== entry.lowerBefore.height
        ) {
          // 結合先レイヤーがすでに削除・リサイズ済みならスキップ
          continue;
        }
        refs.redoStack.push(entry);
        if (refs.redoStack.length > limit) {
          refs.redoStack.splice(0, refs.redoStack.length - limit);
        }
        refs.layerSnapshots.set(entry.lowerLayerBefore.id, entry.lowerBefore);
        refs.layerSnapshots.set(entry.upperLayer.id, entry.upperBefore);
        result = { type: 'undo-merge-down', entry };
        break;
      }

      const canvas = refs.layerCanvases.get(entry.layerId);
      if (!canvas) {
        // 削除済みレイヤーの履歴はスキップ
        continue;
      }
      const ctx = canvas.getContext('2d');
      if (!ctx) continue;

      if (
        canvas.width === entry.before.width &&
        canvas.height === entry.before.height
      ) {
        ctx.putImageData(entry.before, 0, 0);
        refs.layerSnapshots.set(entry.layerId, entry.before);
        refs.redoStack.push(entry);
        if (refs.redoStack.length > limit) {
          refs.redoStack.splice(0, refs.redoStack.length - limit);
        }
        result = { type: 'stroke', layerId: entry.layerId };
        break;
      }
    }

    syncAvailability();
    return result;
  }, [canvasRefs, syncAvailability]);

  const redo = useCallback((): HistoryRedoResult => {
    const refs = canvasRefs.current;
    const limit = maxStepsRef.current;
    let result: HistoryRedoResult = null;

    while (refs.redoStack.length > 0) {
      const entry = refs.redoStack.pop();
      if (!entry) break;

      if (entry.kind === 'merge-down') {
        const lowerCanvas = refs.layerCanvases.get(entry.lowerLayerAfter.id);
        const lowerCtx = lowerCanvas?.getContext('2d');
        if (
          !lowerCanvas ||
          !lowerCtx ||
          lowerCanvas.width !== entry.lowerAfter.width ||
          lowerCanvas.height !== entry.lowerAfter.height
        ) {
          continue;
        }
        lowerCtx.putImageData(entry.lowerAfter, 0, 0);
        refs.layerSnapshots.delete(entry.upperLayer.id);
        refs.layerSnapshots.set(entry.lowerLayerAfter.id, entry.lowerAfter);
        refs.undoStack.push(entry);
        if (refs.undoStack.length > limit) {
          refs.undoStack.splice(0, refs.undoStack.length - limit);
        }
        result = { type: 'redo-merge-down', entry };
        break;
      }

      const canvas = refs.layerCanvases.get(entry.layerId);
      if (!canvas) {
        continue;
      }
      const ctx = canvas.getContext('2d');
      if (!ctx) continue;

      if (
        canvas.width === entry.after.width &&
        canvas.height === entry.after.height
      ) {
        ctx.putImageData(entry.after, 0, 0);
        refs.layerSnapshots.set(entry.layerId, entry.after);
        refs.undoStack.push(entry);
        if (refs.undoStack.length > limit) {
          refs.undoStack.splice(0, refs.undoStack.length - limit);
        }
        result = { type: 'stroke', layerId: entry.layerId };
        break;
      }
    }

    syncAvailability();
    return result;
  }, [canvasRefs, syncAvailability]);

  const clearHistory = useCallback(() => {
    canvasRefs.current.undoStack = [];
    canvasRefs.current.redoStack = [];
    canvasRefs.current.layerSnapshots.clear();
    syncAvailability();
  }, [canvasRefs, syncAvailability]);

  const removeLayerHistory = useCallback(
    (layerId: string) => {
      const shouldKeep = (entry: HistoryEntry) => {
        if (entry.kind === 'merge-down') {
          return (
            entry.lowerLayerBefore.id !== layerId &&
            entry.upperLayer.id !== layerId
          );
        }
        return entry.layerId !== layerId;
      };
      canvasRefs.current.undoStack =
        canvasRefs.current.undoStack.filter(shouldKeep);
      canvasRefs.current.redoStack =
        canvasRefs.current.redoStack.filter(shouldKeep);
      canvasRefs.current.layerSnapshots.delete(layerId);
      syncAvailability();
    },
    [canvasRefs, syncAvailability]
  );

  return {
    pushHistory,
    undo,
    redo,
    clearHistory,
    removeLayerHistory,
  };
}
