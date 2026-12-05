import { useEffect, useRef } from 'react';
import { useShortcutConfig } from './useShortcutConfig';
import {
  HISTORY_REPEAT_INITIAL_DELAY_MS,
  HISTORY_REPEAT_INTERVAL_MS,
} from './useHoldRepeat';
import {
  eventToShortcutBinding,
  hasAltComboBinding,
  isAltModifierEvent,
  isShiftModifierEvent,
  SHORTCUT_DEFINITIONS,
  ShortcutActionId,
  ShortcutMap,
} from '../utils/shortcuts';

interface ShortcutHandlers {
  disabled?: boolean;
  canUndo?: boolean;
  canRedo?: boolean;
  onSelectPen: () => void;
  onSelectWatercolor: () => void;
  onSelectOil: () => void;
  onSelectEraser: () => void;
  onSelectEyedropper: () => void;
  onTogglePressure?: () => void;
  onToggleGrid: () => void;
  onToggleFlipH: () => void;
  onToggleDrawingFlipH?: () => void;
  onRotateDrawingLeft?: () => void;
  onRotateDrawingRight?: () => void;
  onResetDrawingRotation?: () => void;
  onToggleGrayscale: () => void;
  onToggleLayout?: () => void;
  onToggleReferencePane?: () => void;
  onToggleFocusMode: () => void;
  onToggleLayerPanel?: () => void;
  onToggleTimer?: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onAdjustBrushSize?: (delta: number) => void;
  onStraightLineHoldChange?: (active: boolean) => void;
  onZoomIn?: () => void;
  onZoomOut?: () => void;
  onZoomReset?: () => void;
}

interface ActiveHistoryRepeat {
  actionId: 'undo' | 'redo';
  code: string;
  key: string;
  hasMeta: boolean;
  hasCtrl: boolean;
  hasShift: boolean;
  hasAlt: boolean;
}

interface ActiveStraightLineHold {
  binding: string;
  code: string;
  key: string;
  hasMeta: boolean;
  hasCtrl: boolean;
  hasShift: boolean;
  hasAlt: boolean;
}

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') {
    return true;
  }
  return target.isContentEditable;
}

function resolveMatchedAction(
  pressed: string,
  shortcuts: ShortcutMap
): ShortcutActionId | null {
  // 1. ユーザー設定・標準設定との完全一致を最優先
  for (const def of SHORTCUT_DEFINITIONS) {
    if (shortcuts[def.id] === pressed) {
      return def.id;
    }
  }

  // 2. 標準割り当てを維持している場合の操作互換エイリアス（他機能に明示割当されていない場合のみ有効）
  if (shortcuts.redo === 'mod+y' && pressed === 'mod+shift+z') {
    return 'redo';
  }
  if (
    shortcuts.zoomIn === '+' &&
    (pressed === '=' || pressed === 'mod++' || pressed === 'mod+=')
  ) {
    return 'zoomIn';
  }
  if (
    shortcuts.zoomOut === '-' &&
    (pressed === 'mod+-' || pressed === 'mod+_')
  ) {
    return 'zoomOut';
  }
  if (shortcuts.zoomReset === '0' && pressed === 'mod+0') {
    return 'zoomReset';
  }

  return null;
}

export function useShortcuts(handlers: ShortcutHandlers) {
  const { disabled = false } = handlers;
  const shortcuts = useShortcutConfig();
  const pendingStandaloneAltRef = useRef(false);

  // 最新ハンドラ・履歴可否をRef保持し、連続Undo/Redo中の再レンダーでタイマーが途切れないようにする
  const handlersRef = useRef(handlers);
  handlersRef.current = handlers;

  const repeatDelayTimerRef = useRef<number | null>(null);
  const repeatIntervalTimerRef = useRef<number | null>(null);
  const activeRepeatRef = useRef<ActiveHistoryRepeat | null>(null);
  const activeStraightLineHoldRef = useRef<ActiveStraightLineHold | null>(null);

  useEffect(() => {
    const releaseStraightLineHold = () => {
      if (activeStraightLineHoldRef.current !== null) {
        activeStraightLineHoldRef.current = null;
        handlersRef.current.onStraightLineHoldChange?.(false);
      }
    };

    const activateStraightLineHold = (
      binding: string,
      e: KeyboardEvent
    ) => {
      const wasActive = activeStraightLineHoldRef.current !== null;
      activeStraightLineHoldRef.current = {
        binding,
        code: e.code,
        key: e.key.toLowerCase(),
        hasMeta: e.metaKey,
        hasCtrl: e.ctrlKey,
        hasShift: e.shiftKey,
        hasAlt: e.altKey,
      };
      if (!wasActive) {
        handlersRef.current.onStraightLineHoldChange?.(true);
      }
    };

    const stopHistoryRepeat = () => {
      if (repeatDelayTimerRef.current !== null) {
        window.clearTimeout(repeatDelayTimerRef.current);
        repeatDelayTimerRef.current = null;
      }
      if (repeatIntervalTimerRef.current !== null) {
        window.clearInterval(repeatIntervalTimerRef.current);
        repeatIntervalTimerRef.current = null;
      }
      activeRepeatRef.current = null;
    };

    if (disabled) {
      pendingStandaloneAltRef.current = false;
      stopHistoryRepeat();
      releaseStraightLineHold();
      return;
    }

    const canRunHistoryAction = (actionId: 'undo' | 'redo'): boolean => {
      const h = handlersRef.current;
      return actionId === 'undo' ? h.canUndo !== false : h.canRedo !== false;
    };

    const runHistoryAction = (actionId: 'undo' | 'redo') => {
      const h = handlersRef.current;
      if (actionId === 'undo') {
        h.onUndo();
      } else {
        h.onRedo();
      }
    };

    const startHistoryRepeat = (
      actionId: 'undo' | 'redo',
      e: KeyboardEvent
    ) => {
      stopHistoryRepeat();
      runHistoryAction(actionId);

      // 既にこれ以上戻せない／やり直せない場合はリピート待機を開始しない
      if (!canRunHistoryAction(actionId)) return;

      activeRepeatRef.current = {
        actionId,
        code: e.code,
        key: e.key.toLowerCase(),
        hasMeta: e.metaKey,
        hasCtrl: e.ctrlKey,
        hasShift: e.shiftKey,
        hasAlt: e.altKey,
      };

      repeatDelayTimerRef.current = window.setTimeout(() => {
        repeatDelayTimerRef.current = null;
        if (
          !activeRepeatRef.current ||
          !canRunHistoryAction(activeRepeatRef.current.actionId)
        ) {
          stopHistoryRepeat();
          return;
        }
        runHistoryAction(activeRepeatRef.current.actionId);

        repeatIntervalTimerRef.current = window.setInterval(() => {
          const current = activeRepeatRef.current;
          if (!current || !canRunHistoryAction(current.actionId)) {
            stopHistoryRepeat();
            return;
          }
          runHistoryAction(current.actionId);
        }, HISTORY_REPEAT_INTERVAL_MS);
      }, HISTORY_REPEAT_INITIAL_DELAY_MS);
    };

    const executeAction = (actionId: ShortcutActionId, e: KeyboardEvent) => {
      const h = handlersRef.current;
      switch (actionId) {
        case 'selectPen':
          e.preventDefault();
          h.onSelectPen();
          break;
        case 'selectWatercolor':
          e.preventDefault();
          h.onSelectWatercolor();
          break;
        case 'selectOil':
          e.preventDefault();
          h.onSelectOil();
          break;
        case 'selectEraser':
          e.preventDefault();
          h.onSelectEraser();
          break;
        case 'selectEyedropper':
          e.preventDefault();
          if (!e.repeat) {
            h.onSelectEyedropper();
          }
          break;
        case 'brushSizeDown':
          if (h.onAdjustBrushSize) {
            e.preventDefault();
            h.onAdjustBrushSize(-2);
          }
          break;
        case 'brushSizeUp':
          if (h.onAdjustBrushSize) {
            e.preventDefault();
            h.onAdjustBrushSize(2);
          }
          break;
        case 'togglePressure':
          if (h.onTogglePressure) {
            e.preventDefault();
            h.onTogglePressure();
          }
          break;
        case 'toggleGrid':
          e.preventDefault();
          h.onToggleGrid();
          break;
        case 'toggleFlipH':
          e.preventDefault();
          h.onToggleFlipH();
          break;
        case 'toggleDrawingFlipH':
          if (h.onToggleDrawingFlipH) {
            e.preventDefault();
            h.onToggleDrawingFlipH();
          }
          break;
        case 'rotateDrawingLeft':
          if (h.onRotateDrawingLeft) {
            e.preventDefault();
            h.onRotateDrawingLeft();
          }
          break;
        case 'rotateDrawingRight':
          if (h.onRotateDrawingRight) {
            e.preventDefault();
            h.onRotateDrawingRight();
          }
          break;
        case 'resetDrawingRotation':
          if (h.onResetDrawingRotation) {
            e.preventDefault();
            h.onResetDrawingRotation();
          }
          break;
        case 'toggleGrayscale':
          e.preventDefault();
          h.onToggleGrayscale();
          break;
        case 'toggleLayout':
          if (h.onToggleLayout) {
            e.preventDefault();
            h.onToggleLayout();
          }
          break;
        case 'toggleReferencePane':
          if (h.onToggleReferencePane) {
            e.preventDefault();
            h.onToggleReferencePane();
          }
          break;
        case 'zoomOut':
          if (h.onZoomOut) {
            e.preventDefault();
            h.onZoomOut();
          }
          break;
        case 'zoomIn':
          if (h.onZoomIn) {
            e.preventDefault();
            h.onZoomIn();
          }
          break;
        case 'zoomReset':
          if (h.onZoomReset) {
            e.preventDefault();
            h.onZoomReset();
          }
          break;
        case 'undo':
        case 'redo':
          e.preventDefault();
          if (e.type === 'keyup') {
            runHistoryAction(actionId);
            break;
          }
          // OS側の不均一な keydown repeat を無視し、アプリ制御タイマーで均一に連続実行
          if (e.repeat) {
            return;
          }
          startHistoryRepeat(actionId, e);
          break;
        case 'toggleFocusMode':
          e.preventDefault();
          h.onToggleFocusMode();
          break;
        case 'toggleLayerPanel':
          if (h.onToggleLayerPanel) {
            e.preventDefault();
            h.onToggleLayerPanel();
          }
          break;
        case 'toggleTimer':
          if (h.onToggleTimer) {
            e.preventDefault();
            h.onToggleTimer();
          }
          break;
      }
    };

    const altComboExists = hasAltComboBinding(shortcuts);
    const straightLineBinding = shortcuts.holdStraightLine;

    const handleKeyDown = (e: KeyboardEvent) => {
      // 入力フィールド操作中はすべてのショートカットを無効化
      if (isEditableElement(e.target)) {
        pendingStandaloneAltRef.current = false;
        stopHistoryRepeat();
        releaseStraightLineHold();
        return;
      }

      // Shift 単体が「直線固定（押している間）」に割り当てられている場合の即時ホールド判定
      // （Shift+H 等の組み合わせショートカットとも競合しない）
      if (
        straightLineBinding === 'shift' &&
        isShiftModifierEvent(e) &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey
      ) {
        activateStraightLineHold('shift', e);
        return;
      }

      // Option / Alt 単体が「直線固定（押している間）」に割り当てられている場合の即時ホールド判定
      if (
        straightLineBinding === 'alt' &&
        isAltModifierEvent(e) &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.shiftKey
      ) {
        e.preventDefault();
        activateStraightLineHold('alt', e);
        return;
      }

      // Option / Alt 単体ショートカットの判定（組み合わせ併用時は keyup 発動で誤作動を防止）
      if (isAltModifierEvent(e) && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
        const altAction = resolveMatchedAction('alt', shortcuts);
        if (!altAction) return;
        if (e.repeat) {
          e.preventDefault();
          return;
        }
        if (!altComboExists) {
          executeAction(altAction, e);
        } else {
          pendingStandaloneAltRef.current = true;
        }
        return;
      }

      // Shift単体ホールド中に Ctrl/Cmd/Alt 併用へ移った場合は一時解除
      if (
        activeStraightLineHoldRef.current?.binding === 'shift' &&
        (e.ctrlKey || e.metaKey || e.altKey)
      ) {
        releaseStraightLineHold();
      }

      // 他のキーが押されたため Option 単体待機を解除
      pendingStandaloneAltRef.current = false;

      const pressed = eventToShortcutBinding(e);
      if (!pressed) {
        if (!e.repeat && activeRepeatRef.current) {
          stopHistoryRepeat();
        }
        return;
      }

      // 通常キー・複合キーが「直線固定（押している間）」に割り当てられている場合のホールド判定
      if (straightLineBinding && pressed === straightLineBinding) {
        e.preventDefault();
        if (activeRepeatRef.current) {
          stopHistoryRepeat();
        }
        if (!e.repeat) {
          activateStraightLineHold(straightLineBinding, e);
        }
        return;
      }

      const actionId = resolveMatchedAction(pressed, shortcuts);
      if (!actionId || actionId === 'holdStraightLine') {
        if (!e.repeat && activeRepeatRef.current) {
          stopHistoryRepeat();
        }
        return;
      }

      // Undo/Redo 以外のキーが押されたら連続リピートを即停止
      if (
        actionId !== 'undo' &&
        actionId !== 'redo' &&
        activeRepeatRef.current
      ) {
        stopHistoryRepeat();
      }

      executeAction(actionId, e);
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      const held = activeStraightLineHoldRef.current;
      if (held) {
        if (held.binding === 'shift') {
          if (isShiftModifierEvent(e) || !e.shiftKey) {
            releaseStraightLineHold();
          }
        } else if (held.binding === 'alt') {
          if (isAltModifierEvent(e) || !e.altKey) {
            releaseStraightLineHold();
          }
        } else {
          const releasedKey = e.key.toLowerCase();
          const isMainKeyReleased =
            e.code === held.code || releasedKey === held.key;
          const isModifierReleased =
            (held.hasMeta && e.key === 'Meta') ||
            (held.hasCtrl && e.key === 'Control') ||
            (held.hasShift && isShiftModifierEvent(e)) ||
            (held.hasAlt && (isAltModifierEvent(e) || e.key === 'AltGraph'));

          if (isMainKeyReleased || isModifierReleased) {
            releaseStraightLineHold();
          }
        }
      }

      const active = activeRepeatRef.current;
      if (active) {
        const releasedKey = e.key.toLowerCase();
        const isMainKeyReleased =
          e.code === active.code || releasedKey === active.key;
        // macOS では Meta(Cmd) を先に離すと文字キーの keyup が発火しないため修飾キー解放でも即停止
        const isModifierReleased =
          (active.hasMeta && e.key === 'Meta') ||
          (active.hasCtrl && e.key === 'Control') ||
          (active.hasShift && e.key === 'Shift') ||
          (active.hasAlt && (e.key === 'Alt' || e.key === 'AltGraph'));

        if (isMainKeyReleased || isModifierReleased) {
          stopHistoryRepeat();
        }
      }

      if (!pendingStandaloneAltRef.current || !isAltModifierEvent(e)) return;
      pendingStandaloneAltRef.current = false;
      if (isEditableElement(e.target)) return;

      const altAction = resolveMatchedAction('alt', shortcuts);
      if (!altAction || altAction === 'holdStraightLine') return;
      executeAction(altAction, e);
    };

    const handlePointerDownCancel = () => {
      // 描画クリック時に直線固定ホールドは維持しつつ、Undo/Redo連続とAlt単体待機のみ解除
      pendingStandaloneAltRef.current = false;
      stopHistoryRepeat();
    };

    const handleCancelAll = () => {
      pendingStandaloneAltRef.current = false;
      stopHistoryRepeat();
      releaseStraightLineHold();
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        handleCancelAll();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    window.addEventListener('blur', handleCancelAll);
    window.addEventListener('pointerdown', handlePointerDownCancel);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      stopHistoryRepeat();
      releaseStraightLineHold();
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
      window.removeEventListener('blur', handleCancelAll);
      window.removeEventListener('pointerdown', handlePointerDownCancel);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [disabled, shortcuts]);
}
