import { MutableRefObject, useCallback } from 'react';
import {
  CanvasRefs,
  HistoryEntry,
  MergeDownHistoryEntry,
} from '../types/app';

export const MAX_HISTORY_STEPS = 25;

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
  onAvailabilityChange: (canUndo: boolean, canRedo: boolean) => void;
}

export function useHistory({
  canvasRefs,
  onAvailabilityChange,
}: UseHistoryOptions) {
  const syncAvailability = useCallback(() => {
    const { undoStack, redoStack } = canvasRefs.current;
    onAvailabilityChange(undoStack.length > 0, redoStack.length > 0);
  }, [canvasRefs, onAvailabilityChange]);

  const pushHistory = useCallback(
    (entry: HistoryEntry) => {
      const refs = canvasRefs.current;
      refs.undoStack.push(entry);
      if (refs.undoStack.length > MAX_HISTORY_STEPS) {
        refs.undoStack.shift();
      }
      refs.redoStack = [];
      syncAvailability();
    },
    [canvasRefs, syncAvailability]
  );

  const undo = useCallback((): HistoryUndoResult => {
    const refs = canvasRefs.current;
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
        if (refs.redoStack.length > MAX_HISTORY_STEPS) {
          refs.redoStack.shift();
        }
        result = { type: 'undo-merge-down', entry };
        break;
      }

      const canvas = refs.layerCanvases.get(entry.layerId);
      if (!canvas) {
        // 削除済みレイヤーの履歴はスキップ
        continue;
      }
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) continue;

      if (
        canvas.width === entry.before.width &&
        canvas.height === entry.before.height
      ) {
        ctx.putImageData(entry.before, 0, 0);
        refs.redoStack.push(entry);
        if (refs.redoStack.length > MAX_HISTORY_STEPS) {
          refs.redoStack.shift();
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
    let result: HistoryRedoResult = null;

    while (refs.redoStack.length > 0) {
      const entry = refs.redoStack.pop();
      if (!entry) break;

      if (entry.kind === 'merge-down') {
        const lowerCanvas = refs.layerCanvases.get(entry.lowerLayerAfter.id);
        const lowerCtx = lowerCanvas?.getContext('2d', {
          willReadFrequently: true,
        });
        if (
          !lowerCanvas ||
          !lowerCtx ||
          lowerCanvas.width !== entry.lowerAfter.width ||
          lowerCanvas.height !== entry.lowerAfter.height
        ) {
          continue;
        }
        lowerCtx.putImageData(entry.lowerAfter, 0, 0);
        refs.undoStack.push(entry);
        if (refs.undoStack.length > MAX_HISTORY_STEPS) {
          refs.undoStack.shift();
        }
        result = { type: 'redo-merge-down', entry };
        break;
      }

      const canvas = refs.layerCanvases.get(entry.layerId);
      if (!canvas) {
        continue;
      }
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) continue;

      if (
        canvas.width === entry.after.width &&
        canvas.height === entry.after.height
      ) {
        ctx.putImageData(entry.after, 0, 0);
        refs.undoStack.push(entry);
        if (refs.undoStack.length > MAX_HISTORY_STEPS) {
          refs.undoStack.shift();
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
