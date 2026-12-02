import { useEffect, useRef } from 'react';
import { useShortcutConfig } from './useShortcutConfig';
import {
  eventToShortcutBinding,
  hasAltComboBinding,
  isAltModifierEvent,
  SHORTCUT_DEFINITIONS,
  ShortcutActionId,
  ShortcutMap,
} from '../utils/shortcuts';

interface ShortcutHandlers {
  disabled?: boolean;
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
  onZoomIn?: () => void;
  onZoomOut?: () => void;
  onZoomReset?: () => void;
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

export function useShortcuts({
  disabled = false,
  onSelectPen,
  onSelectWatercolor,
  onSelectOil,
  onSelectEraser,
  onSelectEyedropper,
  onTogglePressure,
  onToggleGrid,
  onToggleFlipH,
  onToggleDrawingFlipH,
  onRotateDrawingLeft,
  onRotateDrawingRight,
  onResetDrawingRotation,
  onToggleGrayscale,
  onToggleLayout,
  onToggleReferencePane,
  onToggleFocusMode,
  onToggleLayerPanel,
  onToggleTimer,
  onUndo,
  onRedo,
  onAdjustBrushSize,
  onZoomIn,
  onZoomOut,
  onZoomReset,
}: ShortcutHandlers) {
  const shortcuts = useShortcutConfig();
  const pendingStandaloneAltRef = useRef(false);

  useEffect(() => {
    if (disabled) {
      pendingStandaloneAltRef.current = false;
      return;
    }

    const executeAction = (actionId: ShortcutActionId, e: KeyboardEvent) => {
      switch (actionId) {
        case 'selectPen':
          e.preventDefault();
          onSelectPen();
          break;
        case 'selectWatercolor':
          e.preventDefault();
          onSelectWatercolor();
          break;
        case 'selectOil':
          e.preventDefault();
          onSelectOil();
          break;
        case 'selectEraser':
          e.preventDefault();
          onSelectEraser();
          break;
        case 'selectEyedropper':
          e.preventDefault();
          if (!e.repeat) {
            onSelectEyedropper();
          }
          break;
        case 'brushSizeDown':
          if (onAdjustBrushSize) {
            e.preventDefault();
            onAdjustBrushSize(-2);
          }
          break;
        case 'brushSizeUp':
          if (onAdjustBrushSize) {
            e.preventDefault();
            onAdjustBrushSize(2);
          }
          break;
        case 'togglePressure':
          if (onTogglePressure) {
            e.preventDefault();
            onTogglePressure();
          }
          break;
        case 'toggleGrid':
          e.preventDefault();
          onToggleGrid();
          break;
        case 'toggleFlipH':
          e.preventDefault();
          onToggleFlipH();
          break;
        case 'toggleDrawingFlipH':
          if (onToggleDrawingFlipH) {
            e.preventDefault();
            onToggleDrawingFlipH();
          }
          break;
        case 'rotateDrawingLeft':
          if (onRotateDrawingLeft) {
            e.preventDefault();
            onRotateDrawingLeft();
          }
          break;
        case 'rotateDrawingRight':
          if (onRotateDrawingRight) {
            e.preventDefault();
            onRotateDrawingRight();
          }
          break;
        case 'resetDrawingRotation':
          if (onResetDrawingRotation) {
            e.preventDefault();
            onResetDrawingRotation();
          }
          break;
        case 'toggleGrayscale':
          e.preventDefault();
          onToggleGrayscale();
          break;
        case 'toggleLayout':
          if (onToggleLayout) {
            e.preventDefault();
            onToggleLayout();
          }
          break;
        case 'toggleReferencePane':
          if (onToggleReferencePane) {
            e.preventDefault();
            onToggleReferencePane();
          }
          break;
        case 'zoomOut':
          if (onZoomOut) {
            e.preventDefault();
            onZoomOut();
          }
          break;
        case 'zoomIn':
          if (onZoomIn) {
            e.preventDefault();
            onZoomIn();
          }
          break;
        case 'zoomReset':
          if (onZoomReset) {
            e.preventDefault();
            onZoomReset();
          }
          break;
        case 'undo':
          e.preventDefault();
          onUndo();
          break;
        case 'redo':
          e.preventDefault();
          onRedo();
          break;
        case 'toggleFocusMode':
          e.preventDefault();
          onToggleFocusMode();
          break;
        case 'toggleLayerPanel':
          if (onToggleLayerPanel) {
            e.preventDefault();
            onToggleLayerPanel();
          }
          break;
        case 'toggleTimer':
          if (onToggleTimer) {
            e.preventDefault();
            onToggleTimer();
          }
          break;
      }
    };

    const altComboExists = hasAltComboBinding(shortcuts);

    const handleKeyDown = (e: KeyboardEvent) => {
      // 入力フィールド操作中はすべてのショートカットを無効化
      if (isEditableElement(e.target)) {
        pendingStandaloneAltRef.current = false;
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

      // 他のキーが押されたため Option 単体待機を解除
      pendingStandaloneAltRef.current = false;

      const pressed = eventToShortcutBinding(e);
      if (!pressed) return;

      const actionId = resolveMatchedAction(pressed, shortcuts);
      if (!actionId) return;

      executeAction(actionId, e);
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      if (!pendingStandaloneAltRef.current || !isAltModifierEvent(e)) return;
      pendingStandaloneAltRef.current = false;
      if (isEditableElement(e.target)) return;

      const altAction = resolveMatchedAction('alt', shortcuts);
      if (!altAction) return;
      executeAction(altAction, e);
    };

    const cancelPendingAlt = () => {
      pendingStandaloneAltRef.current = false;
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    window.addEventListener('blur', cancelPendingAlt);
    window.addEventListener('pointerdown', cancelPendingAlt);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
      window.removeEventListener('blur', cancelPendingAlt);
      window.removeEventListener('pointerdown', cancelPendingAlt);
    };
  }, [
    disabled,
    shortcuts,
    onAdjustBrushSize,
    onRedo,
    onResetDrawingRotation,
    onRotateDrawingLeft,
    onRotateDrawingRight,
    onSelectEraser,
    onSelectEyedropper,
    onSelectOil,
    onSelectPen,
    onSelectWatercolor,
    onToggleDrawingFlipH,
    onToggleFlipH,
    onToggleFocusMode,
    onToggleGrayscale,
    onToggleGrid,
    onToggleLayerPanel,
    onToggleLayout,
    onTogglePressure,
    onToggleReferencePane,
    onToggleTimer,
    onUndo,
    onZoomIn,
    onZoomOut,
    onZoomReset,
  ]);
}
