import { useEffect } from 'react';

interface ShortcutHandlers {
  disabled?: boolean;
  onSelectPen: () => void;
  onSelectWatercolor: () => void;
  onSelectOil: () => void;
  onSelectEraser: () => void;
  onSelectEyedropper: () => void;
  onToggleGrid: () => void;
  onToggleFlipH: () => void;
  onToggleDrawingFlipH?: () => void;
  onToggleGrayscale: () => void;
  onToggleFocusMode: () => void;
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

export function useShortcuts({
  disabled = false,
  onSelectPen,
  onSelectWatercolor,
  onSelectOil,
  onSelectEraser,
  onSelectEyedropper,
  onToggleGrid,
  onToggleFlipH,
  onToggleDrawingFlipH,
  onToggleGrayscale,
  onToggleFocusMode,
  onUndo,
  onRedo,
  onAdjustBrushSize,
  onZoomIn,
  onZoomOut,
  onZoomReset,
}: ShortcutHandlers) {
  useEffect(() => {
    if (disabled) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      const hasModifier = e.ctrlKey || e.metaKey;
      const keyLower = e.key.toLowerCase();

      // Ctrl/Cmd + Z / Y (Undo / Redo)
      if (hasModifier && !e.altKey) {
        if (keyLower === 'z') {
          if (isEditableElement(e.target)) return;
          e.preventDefault();
          if (e.shiftKey) {
            onRedo();
          } else {
            onUndo();
          }
          return;
        }
        if (keyLower === 'y') {
          if (isEditableElement(e.target)) return;
          e.preventDefault();
          onRedo();
          return;
        }
        if ((e.key === '-' || e.key === '_') && onZoomOut) {
          if (isEditableElement(e.target)) return;
          e.preventDefault();
          onZoomOut();
          return;
        }
        if ((e.key === '+' || e.key === '=') && onZoomIn) {
          if (isEditableElement(e.target)) return;
          e.preventDefault();
          onZoomIn();
          return;
        }
        if (e.key === '0' && onZoomReset) {
          if (isEditableElement(e.target)) return;
          e.preventDefault();
          onZoomReset();
          return;
        }
        return;
      }

      // 入力フィールド操作中は単一キーショートカットを無効化
      if (isEditableElement(e.target)) return;
      if (e.altKey) return;

      if (e.key === 'Tab') {
        e.preventDefault();
        onToggleFocusMode();
        return;
      }

      switch (keyLower) {
        case 'b':
          e.preventDefault();
          onSelectPen();
          break;
        case 'w':
          e.preventDefault();
          onSelectWatercolor();
          break;
        case 'o':
          e.preventDefault();
          onSelectOil();
          break;
        case 'e':
          e.preventDefault();
          onSelectEraser();
          break;
        case 'i':
          e.preventDefault();
          onSelectEyedropper();
          break;
        case 'g':
          e.preventDefault();
          onToggleGrid();
          break;
        case 'h':
          e.preventDefault();
          if (e.shiftKey && onToggleDrawingFlipH) {
            onToggleDrawingFlipH();
          } else {
            onToggleFlipH();
          }
          break;
        case 'm':
          e.preventDefault();
          onToggleGrayscale();
          break;
        case '[':
          if (onAdjustBrushSize) {
            e.preventDefault();
            onAdjustBrushSize(-2);
          }
          break;
        case ']':
          if (onAdjustBrushSize) {
            e.preventDefault();
            onAdjustBrushSize(2);
          }
          break;
        case '-':
          if (onZoomOut) {
            e.preventDefault();
            onZoomOut();
          }
          break;
        case '+':
        case '=':
          if (onZoomIn) {
            e.preventDefault();
            onZoomIn();
          }
          break;
        case '0':
          if (onZoomReset) {
            e.preventDefault();
            onZoomReset();
          }
          break;
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    disabled,
    onAdjustBrushSize,
    onRedo,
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
    onUndo,
    onZoomIn,
    onZoomOut,
    onZoomReset,
  ]);
}
