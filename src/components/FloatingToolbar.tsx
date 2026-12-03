import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  Columns2,
  Contrast,
  Download,
  Droplets,
  Eraser,
  EyeOff,
  FilePlus2,
  FlipHorizontal2,
  Gauge,
  Grid3X3,
  Image as ImageIcon,
  ImageOff,
  Keyboard,
  Layers,
  Minus,
  Paintbrush,
  Pen,
  Pipette,
  Plus,
  Redo2,
  RotateCcw,
  Rows2,
  Scaling,
  Search,
  SlidersHorizontal,
  Square,
  Undo2,
} from 'lucide-react';
import {
  BrushConfig,
  CanvasSize,
  ExportMode,
  GridConfig,
  GridStyle,
  ViewConfig,
} from '../types/app';
import {
  isDrawingTool,
  isPaintTool,
  MAX_STABILIZER,
  MIN_STABILIZER,
  STABILIZER_PRESETS,
} from '../utils/brushEngine';
import { getExportDimensions } from '../utils/canvasUtils';
import { PressurePopoverContent } from './PressurePopoverContent';
import { PWAInstallButton } from './PWAInstallButton';
import { StudyTimerPopover, StudyTimerTrigger } from './StudyTimer';
import {
  clampHistoryLimit,
  HISTORY_STEP_PRESETS,
  MAX_HISTORY_STEPS_LIMIT,
  MIN_HISTORY_STEPS,
} from '../hooks/useHistory';
import { useHoldRepeat } from '../hooks/useHoldRepeat';
import { useShortcutConfig } from '../hooks/useShortcutConfig';
import {
  formatShortcutBinding,
  formatTooltipWithShortcut,
} from '../utils/shortcuts';

const PRESET_COLORS = [
  { hex: '#141414', label: '黒' },
  { hex: '#737373', label: 'グレー' },
  { hex: '#dc2626', label: '赤' },
  { hex: '#2563eb', label: '青' },
];

const GRID_COLOR_PRESETS = [
  { hex: '#ffffff', label: '白' },
  { hex: '#141414', label: '黒' },
  { hex: '#4f8ef7', label: '青' },
  { hex: '#ef4444', label: '赤' },
  { hex: '#22c55e', label: '緑' },
];

const GRID_PRESETS = [
  { rows: 2, cols: 2 },
  { rows: 3, cols: 3 },
  { rows: 4, cols: 4 },
  { rows: 6, cols: 6 },
];

const SIZE_PRESETS = [4, 12, 28, 56];
const OPACITY_PRESETS = [25, 50, 75, 100];
const OIL_MIX_PRESETS = [0, 35, 60, 85];
const ZOOM_MIN_PERCENT = 25;
const ZOOM_DEFAULT_PERCENT = 100;
const ZOOM_MAX_PERCENT = 200;
const ZOOM_STEP_PERCENT = 5;
const ZOOM_PRESETS = [25, 50, 100, 150, 200];

interface FloatingToolbarProps {
  canvasSize: CanvasSize;
  hasReference: boolean;
  brush: BrushConfig;
  grid: GridConfig;
  view: ViewConfig;
  canUndo: boolean;
  canRedo: boolean;
  undoCount: number;
  redoCount: number;
  historyLimit: number;
  layerCount: number;
  isLayerPanelOpen: boolean;
  onChangeBrush: (patch: Partial<BrushConfig>) => void;
  onSelectColor: (hex: string) => void;
  onResetBrushPreset: () => void;
  onResetPressureSettings: () => void;
  onChangeGrid: (patch: Partial<GridConfig>) => void;
  onChangeGridStyle: (
    target: 'referenceStyle' | 'drawingStyle',
    patch: Partial<GridStyle>
  ) => void;
  onToggleLayout: () => void;
  onToggleReferencePane: () => void;
  onChangeZoom: (zoom: number) => void;
  onToggleFlipH: () => void;
  onToggleGrayscale: () => void;
  onToggleFocusMode: () => void;
  onToggleLayerPanel: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onChangeHistoryLimit: (limit: number) => void;
  onExportPng: (mode: ExportMode) => void;
  onOpenCanvasSize: () => void;
  onRequestResetWorkspace: () => void;
  onOpenShortcuts: () => void;
}

export const FloatingToolbar: React.FC<FloatingToolbarProps> = ({
  canvasSize,
  hasReference,
  brush,
  grid,
  view,
  canUndo,
  canRedo,
  undoCount,
  redoCount,
  historyLimit,
  layerCount,
  isLayerPanelOpen,
  onChangeBrush,
  onSelectColor,
  onResetBrushPreset,
  onResetPressureSettings,
  onChangeGrid,
  onChangeGridStyle,
  onToggleLayout,
  onToggleReferencePane,
  onChangeZoom,
  onToggleFlipH,
  onToggleGrayscale,
  onToggleFocusMode,
  onToggleLayerPanel,
  onUndo,
  onRedo,
  onChangeHistoryLimit,
  onExportPng,
  onOpenCanvasSize,
  onRequestResetWorkspace,
  onOpenShortcuts,
}) => {
  const shortcuts = useShortcutConfig();
  const [showColorPalette, setShowColorPalette] = useState(false);
  const [showBrushSettings, setShowBrushSettings] = useState(false);
  const [showPressureSettings, setShowPressureSettings] = useState(false);
  const [showHistorySettings, setShowHistorySettings] = useState(false);
  const [showGridSettings, setShowGridSettings] = useState(false);
  const [showZoomSettings, setShowZoomSettings] = useState(false);
  const [showTimerSettings, setShowTimerSettings] = useState(false);
  const [showExportMenu, setShowExportMenu] = useState(false);
  const [historyLimitDraft, setHistoryLimitDraft] = useState(
    String(historyLimit)
  );
  const colorPopoverRef = useRef<HTMLDivElement | null>(null);
  const colorTriggerRef = useRef<HTMLButtonElement | null>(null);
  const brushPopoverRef = useRef<HTMLDivElement | null>(null);
  const brushTriggerRef = useRef<HTMLButtonElement | null>(null);
  const mobileBrushTriggerRef = useRef<HTMLButtonElement | null>(null);
  const pressurePopoverRef = useRef<HTMLDivElement | null>(null);
  const pressureTriggerRef = useRef<HTMLButtonElement | null>(null);
  const historyPopoverRef = useRef<HTMLDivElement | null>(null);
  const historyTriggerRef = useRef<HTMLButtonElement | null>(null);
  const gridPopoverRef = useRef<HTMLDivElement | null>(null);
  const gridTriggerRef = useRef<HTMLButtonElement | null>(null);
  const zoomPopoverRef = useRef<HTMLDivElement | null>(null);
  const zoomTriggerRef = useRef<HTMLButtonElement | null>(null);
  const timerPopoverRef = useRef<HTMLDivElement | null>(null);
  const timerTriggerRef = useRef<HTMLDivElement | null>(null);
  const exportMenuRef = useRef<HTMLDivElement | null>(null);
  const exportTriggerRef = useRef<HTMLButtonElement | null>(null);

  const undoHoldProps = useHoldRepeat({ action: onUndo, disabled: !canUndo });
  const redoHoldProps = useHoldRepeat({ action: onRedo, disabled: !canRedo });

  const isActivePaintTool = isPaintTool(brush.tool);
  const isActiveDrawingTool = isDrawingTool(brush.tool);
  const brushOpacityPercent = Math.round(brush.opacity * 100);
  const brushMixPercent = Math.round(brush.mix * 100);
  const zoomPercent = Math.max(
    ZOOM_MIN_PERCENT,
    Math.min(ZOOM_MAX_PERCENT, Math.round(view.zoom * 100))
  );

  const closeAllPopovers = () => {
    setShowColorPalette(false);
    setShowBrushSettings(false);
    setShowPressureSettings(false);
    setShowHistorySettings(false);
    setShowGridSettings(false);
    setShowZoomSettings(false);
    setShowTimerSettings(false);
    setShowExportMenu(false);
  };

  useEffect(() => {
    setHistoryLimitDraft(String(historyLimit));
  }, [historyLimit]);

  useEffect(() => {
    if (!showHistorySettings) return;
    const handleOutsideClick = (e: PointerEvent) => {
      const target = e.target as Node;
      if (
        historyPopoverRef.current &&
        !historyPopoverRef.current.contains(target) &&
        historyTriggerRef.current &&
        !historyTriggerRef.current.contains(target)
      ) {
        setShowHistorySettings(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setShowHistorySettings(false);
      }
    };
    window.addEventListener('pointerdown', handleOutsideClick);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('pointerdown', handleOutsideClick);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [showHistorySettings]);

  useEffect(() => {
    if (!showColorPalette) return;
    const handleOutsideClick = (e: PointerEvent) => {
      const target = e.target as Node;
      if (
        colorPopoverRef.current &&
        !colorPopoverRef.current.contains(target) &&
        colorTriggerRef.current &&
        !colorTriggerRef.current.contains(target)
      ) {
        setShowColorPalette(false);
      }
    };
    window.addEventListener('pointerdown', handleOutsideClick);
    return () => window.removeEventListener('pointerdown', handleOutsideClick);
  }, [showColorPalette]);

  useEffect(() => {
    if (!showBrushSettings) return;
    const handleOutsideClick = (e: PointerEvent) => {
      const target = e.target as Node;
      const inDesktopTrigger = brushTriggerRef.current?.contains(target);
      const inMobileTrigger = mobileBrushTriggerRef.current?.contains(target);
      if (
        brushPopoverRef.current &&
        !brushPopoverRef.current.contains(target) &&
        !inDesktopTrigger &&
        !inMobileTrigger
      ) {
        setShowBrushSettings(false);
      }
    };
    window.addEventListener('pointerdown', handleOutsideClick);
    return () => window.removeEventListener('pointerdown', handleOutsideClick);
  }, [showBrushSettings]);

  useEffect(() => {
    if (!isActiveDrawingTool && showBrushSettings) {
      setShowBrushSettings(false);
    }
  }, [isActiveDrawingTool, showBrushSettings]);

  useEffect(() => {
    if (!showPressureSettings) return;
    const handleOutsideClick = (e: PointerEvent) => {
      const target = e.target as Node;
      if (
        pressurePopoverRef.current &&
        !pressurePopoverRef.current.contains(target) &&
        pressureTriggerRef.current &&
        !pressureTriggerRef.current.contains(target)
      ) {
        setShowPressureSettings(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setShowPressureSettings(false);
      }
    };
    window.addEventListener('pointerdown', handleOutsideClick);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('pointerdown', handleOutsideClick);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [showPressureSettings]);

  useEffect(() => {
    if (!showGridSettings) return;
    const handleOutsideClick = (e: PointerEvent) => {
      const target = e.target as Node;
      if (
        gridPopoverRef.current &&
        !gridPopoverRef.current.contains(target) &&
        gridTriggerRef.current &&
        !gridTriggerRef.current.contains(target)
      ) {
        setShowGridSettings(false);
      }
    };
    window.addEventListener('pointerdown', handleOutsideClick);
    return () => window.removeEventListener('pointerdown', handleOutsideClick);
  }, [showGridSettings]);

  useEffect(() => {
    if (!showZoomSettings) return;
    const handleOutsideClick = (e: PointerEvent) => {
      const target = e.target as Node;
      if (
        zoomPopoverRef.current &&
        !zoomPopoverRef.current.contains(target) &&
        zoomTriggerRef.current &&
        !zoomTriggerRef.current.contains(target)
      ) {
        setShowZoomSettings(false);
      }
    };
    window.addEventListener('pointerdown', handleOutsideClick);
    return () => window.removeEventListener('pointerdown', handleOutsideClick);
  }, [showZoomSettings]);

  useEffect(() => {
    if (!showTimerSettings) return;
    const handleOutsideClick = (e: PointerEvent) => {
      const target = e.target as Node;
      if (
        timerPopoverRef.current &&
        !timerPopoverRef.current.contains(target) &&
        timerTriggerRef.current &&
        !timerTriggerRef.current.contains(target)
      ) {
        setShowTimerSettings(false);
      }
    };
    window.addEventListener('pointerdown', handleOutsideClick);
    return () => window.removeEventListener('pointerdown', handleOutsideClick);
  }, [showTimerSettings]);

  useEffect(() => {
    if (!showExportMenu) return;
    const handleOutsideClick = (e: PointerEvent) => {
      const target = e.target as Node;
      if (
        exportMenuRef.current &&
        !exportMenuRef.current.contains(target) &&
        exportTriggerRef.current &&
        !exportTriggerRef.current.contains(target)
      ) {
        setShowExportMenu(false);
      }
    };
    window.addEventListener('pointerdown', handleOutsideClick);
    return () => window.removeEventListener('pointerdown', handleOutsideClick);
  }, [showExportMenu]);

  const setZoomByPercent = (nextPercent: number) => {
    const clamped = Math.max(
      ZOOM_MIN_PERCENT,
      Math.min(ZOOM_MAX_PERCENT, Math.round(nextPercent))
    );
    onChangeZoom(clamped / 100);
  };

  const drawingExportDims = getExportDimensions(canvasSize, 'drawing-only');
  const sideBySideExportDims = getExportDimensions(canvasSize, 'side-by-side');

  const activeAids: string[] = [];
  if (view.isFlippedH) activeAids.push('全体反転');
  if (view.isDrawingFlippedH) activeAids.push('描画反転');
  if (view.isGrayscale) activeAids.push('グレースケール');
  if (grid.visible) activeAids.push(`グリッド ${grid.rows}×${grid.cols}`);

  const handleSizeInput = (raw: string) => {
    const parsed = Number.parseInt(raw, 10);
    if (Number.isNaN(parsed)) return;
    onChangeBrush({ size: Math.max(1, Math.min(100, parsed)) });
  };

  const handleGridCount = (key: 'rows' | 'cols', raw: number) => {
    const clamped = Math.max(1, Math.min(20, Math.floor(raw || 1)));
    onChangeGrid({ [key]: clamped });
  };

  return (
    <header className="safe-area-header relative z-40 shrink-0 border-b border-white/[0.08] bg-[#252527]/95 backdrop-blur-md">
      <div className="flex flex-col gap-1.5 px-2 py-1.5 sm:px-3 xl:h-[54px] xl:flex-row xl:items-center xl:justify-between xl:gap-1.5 xl:py-0">
        {/* 1段目（xl以上は左側）：描画ツール・色・太さ/詳細・筆圧・Undo/Redo */}
      <div className="flex flex-wrap items-center gap-1 sm:gap-1.5 xl:shrink-0 xl:flex-nowrap">
        {/* 描画ツール（ペン / 水彩 / 油彩 / 消しゴム / スポイト） */}
        <div
          className="flex shrink-0 items-center gap-0.5 rounded-lg bg-[#1b1b1d] p-0.5 ring-1 ring-white/[0.06]"
          role="group"
          aria-label="描画ツール"
        >
          <button
            type="button"
            onClick={() => onChangeBrush({ tool: 'pen' })}
            title={formatTooltipWithShortcut('ペン', shortcuts.selectPen)}
            aria-label="ペン"
            aria-pressed={brush.tool === 'pen'}
            className={`flex h-8 w-8 items-center justify-center rounded-md text-xs font-medium transition-colors sm:h-9 sm:w-9 xl:h-8.5 xl:w-8.5 ${
              brush.tool === 'pen'
                ? 'bg-[#4f8ef7] text-white shadow-xs'
                : 'text-[#b4b4b8] hover:bg-white/[0.06] hover:text-white'
            }`}
          >
            <Pen className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onChangeBrush({ tool: 'watercolor' })}
            title={formatTooltipWithShortcut(
              '水彩ブラシ（透明感・重ね塗り）',
              shortcuts.selectWatercolor
            )}
            aria-label="水彩"
            aria-pressed={brush.tool === 'watercolor'}
            className={`flex h-8 w-8 items-center justify-center rounded-md text-xs font-medium transition-colors sm:h-9 sm:w-9 xl:h-8.5 xl:w-8.5 ${
              brush.tool === 'watercolor'
                ? 'bg-[#4f8ef7] text-white shadow-xs'
                : 'text-[#b4b4b8] hover:bg-white/[0.06] hover:text-white'
            }`}
          >
            <Droplets className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onChangeBrush({ tool: 'oil' })}
            title={formatTooltipWithShortcut(
              '油彩ブラシ（厚塗り・混色）',
              shortcuts.selectOil
            )}
            aria-label="油彩"
            aria-pressed={brush.tool === 'oil'}
            className={`flex h-8 w-8 items-center justify-center rounded-md text-xs font-medium transition-colors sm:h-9 sm:w-9 xl:h-8.5 xl:w-8.5 ${
              brush.tool === 'oil'
                ? 'bg-[#4f8ef7] text-white shadow-xs'
                : 'text-[#b4b4b8] hover:bg-white/[0.06] hover:text-white'
            }`}
          >
            <Paintbrush className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onChangeBrush({ tool: 'eraser' })}
            title={formatTooltipWithShortcut('消しゴム', shortcuts.selectEraser)}
            aria-label="消しゴム"
            aria-pressed={brush.tool === 'eraser'}
            className={`flex h-8 w-8 items-center justify-center rounded-md text-xs font-medium transition-colors sm:h-9 sm:w-9 xl:h-8.5 xl:w-8.5 ${
              brush.tool === 'eraser'
                ? 'bg-[#4f8ef7] text-white shadow-xs'
                : 'text-[#b4b4b8] hover:bg-white/[0.06] hover:text-white'
            }`}
          >
            <Eraser className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onChangeBrush({ tool: 'eyedropper' })}
            title={formatTooltipWithShortcut(
              'スポイト（資料・描画から色抽出）',
              shortcuts.selectEyedropper
            )}
            aria-label="スポイト"
            aria-pressed={brush.tool === 'eyedropper'}
            className={`flex h-8 w-8 items-center justify-center rounded-md text-xs font-medium transition-colors sm:h-9 sm:w-9 xl:h-8.5 xl:w-8.5 ${
              brush.tool === 'eyedropper'
                ? 'bg-[#4f8ef7] text-white shadow-xs'
                : 'text-[#b4b4b8] hover:bg-white/[0.06] hover:text-white'
            }`}
          >
            <Pipette className="h-3.5 w-3.5" />
          </button>
        </div>

        <div
          className="hidden h-5 w-px shrink-0 bg-white/10 md:block"
          aria-hidden="true"
        />

        {/* カラー（狭幅 < md は1ボタン＋ポップオーバー収納 / md以上はインライン表示） */}
        <button
          ref={colorTriggerRef}
          type="button"
          onClick={() => {
            const next = !showColorPalette;
            closeAllPopovers();
            setShowColorPalette(next);
          }}
          title={`描画色を選択（現在: ${brush.color.toUpperCase()}）`}
          aria-label="描画色パレットを開く"
          aria-expanded={showColorPalette}
          className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-md border transition-colors sm:h-9 sm:w-9 md:hidden ${
            showColorPalette
              ? 'border-[#4f8ef7]/60 bg-[#4f8ef7]/20'
              : 'border-white/10 bg-[#1b1b1d] hover:bg-white/[0.08]'
          }`}
        >
          <span
            className="flex h-5 w-5 items-center justify-center rounded-full p-[2px]"
            style={{
              background:
                'conic-gradient(from 0deg, #ef4444, #f59e0b, #10b981, #3b82f6, #8b5cf6, #ef4444)',
            }}
          >
            <span
              className="h-full w-full rounded-full border border-black/35"
              style={{ backgroundColor: brush.color }}
            />
          </span>
        </button>

        <div
          className="hidden shrink-0 items-center gap-1.5 md:flex"
          role="group"
          aria-label="描画色"
        >
          {PRESET_COLORS.map((swatch) => {
            const isActive =
              isActivePaintTool &&
              brush.color.toLowerCase() === swatch.hex.toLowerCase();
            return (
              <button
                key={swatch.hex}
                type="button"
                onClick={() => onSelectColor(swatch.hex)}
                title={`描画色: ${swatch.label}`}
                aria-label={`描画色 ${swatch.label}`}
                className={`flex h-6 w-6 items-center justify-center rounded-full transition-transform 2xl:h-7 2xl:w-7 ${
                  isActive
                    ? 'scale-105 ring-2 ring-[#4f8ef7] ring-offset-2 ring-offset-[#252527]'
                    : 'ring-1 ring-white/20 hover:scale-105'
                }`}
                style={{ backgroundColor: swatch.hex }}
              />
            );
          })}

          <label
            title="カスタムカラーを選択"
            className="relative flex h-6 w-6 cursor-pointer items-center justify-center overflow-hidden rounded-full ring-1 ring-white/25 transition-transform hover:scale-105 2xl:h-7 2xl:w-7"
            style={{
              background:
                'conic-gradient(from 0deg, #ef4444, #f59e0b, #10b981, #3b82f6, #8b5cf6, #ef4444)',
            }}
          >
            <span
              className="h-3 w-3 rounded-full border border-black/30 2xl:h-3.5 2xl:w-3.5"
              style={{ backgroundColor: brush.color }}
            />
            <input
              type="color"
              value={brush.color}
              onChange={(e) => onSelectColor(e.target.value)}
              aria-label="カラーピッカー"
              className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
            />
          </label>
        </div>

        <div
          className="hidden h-5 w-px shrink-0 bg-white/10 md:block"
          aria-hidden="true"
        />

        {/* ブラシサイズ・濃さ/詳細・筆圧 */}
        <div className="flex shrink-0 items-center gap-1 sm:gap-1.5">
          {/* 狭幅 (< md)：太さ＋ブラシ詳細を1つのコンパクトボタンへ収納 */}
          <button
            ref={mobileBrushTriggerRef}
            type="button"
            disabled={!isActiveDrawingTool}
            onClick={() => {
              const next = !showBrushSettings;
              closeAllPopovers();
              setShowBrushSettings(next);
            }}
            title={
              isActiveDrawingTool
                ? `ブラシ設定（太さ ${brush.size}px${
                    isActivePaintTool ? ` / 濃さ ${brushOpacityPercent}%` : ''
                  }）`
                : '描画ツール・消しゴム選択時に太さや濃さを調整できます'
            }
            aria-label="ブラシサイズ・詳細設定"
            aria-expanded={showBrushSettings}
            className={`flex h-8 shrink-0 items-center gap-1 rounded-md border px-2 text-xs font-medium transition-colors sm:h-9 md:hidden whitespace-nowrap disabled:cursor-not-allowed disabled:opacity-35 ${
              showBrushSettings
                ? 'border-[#4f8ef7]/50 bg-[#4f8ef7]/20 text-[#7db2ff]'
                : 'border-white/10 bg-[#1b1b1d] text-[#c8c8cc] hover:bg-white/[0.08] hover:text-white'
            }`}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            <span className="font-mono-num text-[11px]">{brush.size}px</span>
          </button>

          {/* 中幅〜大画面 (md以上)：インライン太さスライダー＋数値＋詳細ボタン */}
          <input
            type="range"
            min={1}
            max={100}
            value={brush.size}
            onChange={(e) => onChangeBrush({ size: Number(e.target.value) })}
            aria-label="ブラシサイズ"
            className="studio-slider hidden w-16 md:block 2xl:w-22"
          />
          <div className="hidden items-center rounded-md border border-white/10 bg-[#1b1b1d] px-1.5 py-1 md:flex">
            <input
              type="number"
              min={1}
              max={100}
              value={brush.size}
              onChange={(e) => handleSizeInput(e.target.value)}
              aria-label="ブラシサイズ数値"
              className="font-mono-num w-7 bg-transparent text-right text-xs text-[#e5e5e5] outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
            />
            <span className="ml-0.5 text-[10px] text-[#8e8e93]">px</span>
          </div>

          <button
            ref={brushTriggerRef}
            type="button"
            disabled={!isActiveDrawingTool}
            onClick={() => {
              const next = !showBrushSettings;
              closeAllPopovers();
              setShowBrushSettings(next);
            }}
            title={
              isActiveDrawingTool
                ? brush.tool === 'oil'
                  ? `ブラシ詳細設定（濃さ ${brushOpacityPercent}% / 混色 ${brushMixPercent}% / 手ぶれ補正 ${brush.stabilizer}）`
                  : brush.tool === 'watercolor'
                    ? `ブラシ詳細設定（濃さ ${brushOpacityPercent}% / 水彩境界 ${
                        brush.watercolorEdge ? 'ON' : 'OFF'
                      } / 手ぶれ補正 ${brush.stabilizer}）`
                    : brush.tool === 'eraser'
                      ? `消しゴム詳細設定（手ぶれ補正 ${brush.stabilizer}）`
                      : `ペン詳細設定（濃さ ${brushOpacityPercent}% / 手ぶれ補正 ${brush.stabilizer}）`
                : '描画ツール・消しゴム選択時に濃さ・手ぶれ補正・質感を調整できます'
            }
            aria-label="ブラシ詳細設定"
            aria-expanded={showBrushSettings}
            className={`hidden h-9 shrink-0 items-center gap-1 rounded-md border px-2 text-xs font-medium transition-colors md:flex xl:h-8.5 whitespace-nowrap disabled:cursor-not-allowed disabled:opacity-35 ${
              showBrushSettings
                ? 'border-[#4f8ef7]/50 bg-[#4f8ef7]/20 text-[#7db2ff]'
                : 'border-white/10 bg-[#1b1b1d] text-[#c8c8cc] hover:bg-white/[0.08] hover:text-white'
            }`}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            <span className="font-mono-num text-[11px]">
              {isActivePaintTool
                ? `${brushOpacityPercent}%`
                : `補正${brush.stabilizer}`}
            </span>
          </button>

          {/* 筆圧トレイ（[筆圧 | ⚙]） */}
          <div
            className="hidden shrink-0 items-center gap-0.5 rounded-lg bg-[#1b1b1d] p-0.5 ring-1 ring-white/[0.06] sm:flex"
            role="group"
            aria-label="筆圧設定"
          >
            <button
              type="button"
              onClick={() =>
                onChangeBrush({ pressureEnabled: !brush.pressureEnabled })
              }
              title={formatTooltipWithShortcut(
                brush.pressureEnabled
                  ? '筆圧連動: ON（クリックでOFF）'
                  : '筆圧連動: OFF（クリックでON）',
                shortcuts.togglePressure
              )}
              aria-label="筆圧連動切替"
              aria-pressed={brush.pressureEnabled}
              className={`flex h-8 items-center gap-1 rounded-[5px] px-2 text-xs font-medium transition-colors xl:h-7.5 whitespace-nowrap ${
                brush.pressureEnabled
                  ? 'bg-[#4f8ef7]/20 text-[#7db2ff]'
                  : 'text-[#b4b4b8] hover:bg-white/[0.06] hover:text-white'
              }`}
            >
              <Gauge className="h-3.5 w-3.5" />
              <span className="hidden 2xl:inline">筆圧</span>
            </button>
            <button
              ref={pressureTriggerRef}
              type="button"
              onClick={() => {
                const next = !showPressureSettings;
                closeAllPopovers();
                setShowPressureSettings(next);
              }}
              title="筆圧カーブ・最小太さ・影響先を調整"
              aria-label="筆圧詳細設定"
              aria-expanded={showPressureSettings}
              className={`flex h-8 w-6 items-center justify-center rounded-[5px] transition-colors xl:h-7.5 ${
                showPressureSettings
                  ? 'bg-white/14 text-white'
                  : 'text-[#8e8e93] hover:bg-white/[0.06] hover:text-white'
              }`}
            >
              <SlidersHorizontal className="h-3 w-3" />
            </button>
          </div>
        </div>

        <div
          className="hidden h-5 w-px shrink-0 bg-white/10 sm:block"
          aria-hidden="true"
        />

        {/* 履歴（Undo / Redo / 上限設定） */}
        <div
          className="ml-auto flex shrink-0 items-center gap-0.5 rounded-lg bg-[#1b1b1d] p-0.5 ring-1 ring-white/[0.06] sm:ml-0"
          role="group"
          aria-label="履歴操作"
        >
          <button
            type="button"
            {...undoHoldProps}
            disabled={!canUndo}
            title={formatTooltipWithShortcut(
              '元に戻す（長押しで連続）',
              shortcuts.undo
            )}
            aria-label="元に戻す"
            className="flex h-7 w-7 items-center justify-center rounded-md text-[#d4d4d8] transition-colors hover:bg-white/[0.08] hover:text-white sm:h-8 sm:w-8 xl:h-7.5 xl:w-7.5 disabled:cursor-not-allowed disabled:opacity-30"
          >
            <Undo2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            {...redoHoldProps}
            disabled={!canRedo}
            title={formatTooltipWithShortcut(
              'やり直す（長押しで連続）',
              shortcuts.redo
            )}
            aria-label="やり直す"
            className="flex h-7 w-7 items-center justify-center rounded-md text-[#d4d4d8] transition-colors hover:bg-white/[0.08] hover:text-white sm:h-8 sm:w-8 xl:h-7.5 xl:w-7.5 disabled:cursor-not-allowed disabled:opacity-30"
          >
            <Redo2 className="h-3.5 w-3.5" />
          </button>
          <button
            ref={historyTriggerRef}
            type="button"
            onClick={() => {
              const next = !showHistorySettings;
              closeAllPopovers();
              setShowHistorySettings(next);
            }}
            title={`履歴上限設定（現在 ${undoCount} / 最大 ${historyLimit} 回）`}
            aria-label="履歴上限設定"
            aria-expanded={showHistorySettings}
            className={`flex h-7 w-6 items-center justify-center rounded-[5px] transition-colors sm:h-8 sm:w-6 xl:h-7.5 ${
              showHistorySettings
                ? 'bg-white/14 text-white'
                : 'text-[#8e8e93] hover:bg-white/[0.06] hover:text-white'
            }`}
          >
            <SlidersHorizontal className="h-3 w-3" />
          </button>
        </div>
      </div>

      <div
        className="hidden h-5 w-px shrink-0 bg-white/10 xl:block"
        aria-hidden="true"
      />

      {/* 2段目（xl以上は中央〜右側）：観察補助 → 画面表示 → タイマー ｜ レイヤー ｜ 管理・設定 ｜ PNG保存 */}
      <div className="flex flex-wrap items-center justify-between gap-1.5 border-t border-white/[0.06] pt-1.5 xl:min-w-0 xl:flex-1 xl:flex-nowrap xl:border-t-0 xl:pt-0">
        {/* 中央側：観察補助・画面表示・タイマー */}
        <div className="flex flex-wrap items-center gap-1.5 xl:flex-nowrap">
          {/* 観察補助グループ（グリッド / 全体左右反転 / グレースケール） */}
          <div
            className="flex shrink-0 items-center gap-0.5 rounded-lg bg-[#1b1b1d] p-0.5 ring-1 ring-white/[0.06]"
            role="group"
            aria-label="観察補助"
          >
            <button
              type="button"
              onClick={() => onChangeGrid({ visible: !grid.visible })}
              title={formatTooltipWithShortcut(
                '補助グリッド ON/OFF',
                shortcuts.toggleGrid
              )}
              aria-label="補助グリッド切替"
              aria-pressed={grid.visible}
              className={`flex h-7 items-center gap-1 rounded-[5px] px-1.5 text-xs font-medium transition-colors sm:h-8 sm:gap-1.5 sm:px-2 xl:h-7.5 whitespace-nowrap ${
                grid.visible
                  ? 'bg-[#4f8ef7]/20 text-[#7db2ff]'
                  : 'text-[#b4b4b8] hover:bg-white/[0.06] hover:text-white'
              }`}
            >
              <Grid3X3 className="h-3.5 w-3.5" />
              <span className="font-mono-num hidden text-[11px] sm:inline">
                {grid.rows}×{grid.cols}
              </span>
            </button>
            <button
              ref={gridTriggerRef}
              type="button"
              onClick={() => {
                const next = !showGridSettings;
                closeAllPopovers();
                setShowGridSettings(next);
              }}
              title="グリッド分割数・カラー設定"
              aria-label="グリッド分割数設定"
              aria-expanded={showGridSettings}
              className={`flex h-7 w-6 items-center justify-center rounded-[5px] transition-colors sm:h-8 sm:w-7 xl:h-7.5 ${
                showGridSettings
                  ? 'bg-white/14 text-white'
                  : 'text-[#8e8e93] hover:bg-white/[0.06] hover:text-white'
              }`}
            >
              <SlidersHorizontal className="h-3 w-3" />
            </button>

            <span
              className="mx-0.5 h-4 w-px shrink-0 bg-white/10"
              aria-hidden="true"
            />

            <button
              type="button"
              onClick={onToggleFlipH}
              title={formatTooltipWithShortcut(
                '全体左右反転（資料＋描画）',
                shortcuts.toggleFlipH
              )}
              aria-label="全体左右反転表示"
              aria-pressed={view.isFlippedH}
              className={`flex h-7 w-7 items-center justify-center gap-1.5 rounded-[5px] text-xs font-medium transition-colors sm:h-8 sm:w-auto sm:min-w-[32px] sm:px-2 xl:h-7.5 whitespace-nowrap ${
                view.isFlippedH
                  ? 'bg-[#4f8ef7]/20 text-[#7db2ff]'
                  : 'text-[#b4b4b8] hover:bg-white/[0.06] hover:text-white'
              }`}
            >
              <FlipHorizontal2 className="h-3.5 w-3.5" />
              <span className="hidden 2xl:inline">全体反転</span>
            </button>

            <button
              type="button"
              onClick={onToggleGrayscale}
              title={formatTooltipWithShortcut(
                'グレースケール表示',
                shortcuts.toggleGrayscale
              )}
              aria-label="グレースケール表示"
              aria-pressed={view.isGrayscale}
              className={`flex h-7 w-7 items-center justify-center gap-1.5 rounded-[5px] text-xs font-medium transition-colors sm:h-8 sm:w-auto sm:min-w-[32px] sm:px-2 xl:h-7.5 whitespace-nowrap ${
                view.isGrayscale
                  ? 'bg-[#4f8ef7]/20 text-[#7db2ff]'
                  : 'text-[#b4b4b8] hover:bg-white/[0.06] hover:text-white'
              }`}
            >
              <Contrast className="h-3.5 w-3.5" />
              <span className="hidden 2xl:inline">白黒</span>
            </button>
          </div>

          {/* 画面表示グループ（レイアウト / 資料表示 / 表示倍率 / UI非表示） */}
          <div
            className="flex shrink-0 items-center gap-0.5 rounded-lg bg-[#1b1b1d] p-0.5 ring-1 ring-white/[0.06]"
            role="group"
            aria-label="画面表示"
          >
            <button
              type="button"
              onClick={onToggleLayout}
              disabled={view.isReferenceHidden}
              title={
                view.isReferenceHidden
                  ? '資料キャンバス表示中に切替可能'
                  : formatTooltipWithShortcut(
                      view.layout === 'horizontal'
                        ? '縦並び（上下）へ切替'
                        : '横並び（左右）へ切替',
                      shortcuts.toggleLayout
                    )
              }
              aria-label="2画面レイアウト切替"
              className="flex h-7 w-7 shrink-0 items-center justify-center gap-1.5 rounded-[5px] text-xs font-medium text-[#c4c4c8] transition-colors hover:bg-white/[0.06] hover:text-white sm:h-8 sm:w-auto sm:px-2 xl:h-7.5 whitespace-nowrap disabled:cursor-not-allowed disabled:opacity-35"
            >
              {view.layout === 'horizontal' ? (
                <>
                  <Columns2 className="h-3.5 w-3.5" />
                  <span className="hidden md:inline xl:hidden 2xl:inline">
                    左右
                  </span>
                </>
              ) : (
                <>
                  <Rows2 className="h-3.5 w-3.5" />
                  <span className="hidden md:inline xl:hidden 2xl:inline">
                    上下
                  </span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={onToggleReferencePane}
              title={formatTooltipWithShortcut(
                view.isReferenceHidden
                  ? '資料キャンバスを表示する'
                  : '資料キャンバスを非表示（描画キャンバスを拡大）',
                shortcuts.toggleReferencePane
              )}
              aria-label={
                view.isReferenceHidden
                  ? '資料キャンバスを表示'
                  : '資料キャンバスを非表示'
              }
              aria-pressed={view.isReferenceHidden}
              className={`flex h-7 w-7 shrink-0 items-center justify-center gap-1.5 rounded-[5px] text-xs font-medium transition-colors sm:h-8 sm:w-auto sm:min-w-[32px] sm:px-2 xl:h-7.5 whitespace-nowrap ${
                view.isReferenceHidden
                  ? 'bg-[#4f8ef7]/20 text-[#7db2ff]'
                  : 'text-[#b4b4b8] hover:bg-white/[0.06] hover:text-white'
              }`}
            >
              {view.isReferenceHidden ? (
                <ImageOff className="h-3.5 w-3.5" />
              ) : (
                <ImageIcon className="h-3.5 w-3.5" />
              )}
              <span className="hidden 2xl:inline">資料</span>
            </button>

            <span
              className="mx-0.5 h-4 w-px shrink-0 bg-white/10"
              aria-hidden="true"
            />

            <button
              ref={zoomTriggerRef}
              type="button"
              onClick={() => {
                const next = !showZoomSettings;
                closeAllPopovers();
                setShowZoomSettings(next);
              }}
              title={`表示倍率 ${zoomPercent}%（25%〜200% / キー: ${formatShortcutBinding(
                shortcuts.zoomOut
              )} / ${formatShortcutBinding(
                shortcuts.zoomIn
              )} / ${formatShortcutBinding(shortcuts.zoomReset)}）`}
              aria-label="表示倍率設定"
              aria-expanded={showZoomSettings}
              className={`flex h-7 shrink-0 items-center gap-1 rounded-[5px] px-1.5 text-xs font-medium transition-colors sm:h-8 sm:px-2 xl:h-7.5 whitespace-nowrap ${
                showZoomSettings || zoomPercent !== ZOOM_DEFAULT_PERCENT
                  ? 'bg-[#4f8ef7]/20 text-[#7db2ff]'
                  : 'text-[#c8c8cc] hover:bg-white/[0.06] hover:text-white'
              }`}
            >
              <Search className="hidden h-3.5 w-3.5 sm:block" />
              <span className="font-mono-num text-[11px]">{zoomPercent}%</span>
            </button>

            <button
              type="button"
              onClick={onToggleFocusMode}
              title={formatTooltipWithShortcut(
                'UIを折りたたむ / 全画面表示',
                shortcuts.toggleFocusMode
              )}
              aria-label="UIを非表示"
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[5px] text-[#b4b4b8] transition-colors hover:bg-white/[0.06] hover:text-white sm:h-8 sm:w-8 xl:h-7.5 xl:w-7.5"
            >
              <EyeOff className="h-3.5 w-3.5" />
            </button>
          </div>

          <div
            className="hidden h-5 w-px shrink-0 bg-white/10 sm:block"
            aria-hidden="true"
          />

          {/* 練習タイマー（カウントダウン / ストップウォッチ・独立更新） */}
          <StudyTimerTrigger
            triggerRef={timerTriggerRef}
            isOpen={showTimerSettings}
            onToggle={() => {
              const next = !showTimerSettings;
              closeAllPopovers();
              setShowTimerSettings(next);
            }}
          />
        </div>

        {/* 右側：レイヤー ｜ キャンバス管理・設定 ｜ PNG保存（主アクション右端固定） */}
        <div className="ml-auto flex shrink-0 items-center gap-1.5">
          {/* レイヤーパネル開閉 */}
          <button
            type="button"
            onClick={onToggleLayerPanel}
            title={formatTooltipWithShortcut(
              'レイヤーパネル表示切替',
              shortcuts.toggleLayerPanel
            )}
            aria-label="レイヤーパネル"
            aria-pressed={isLayerPanelOpen}
            className={`flex h-8 shrink-0 items-center gap-1 rounded-md border px-2 text-xs font-medium transition-colors sm:h-9 sm:gap-1.5 xl:h-8.5 whitespace-nowrap ${
              isLayerPanelOpen
                ? 'border-white/20 bg-white/14 text-white'
                : 'border-white/10 bg-[#1b1b1d] text-[#b4b4b8] hover:bg-white/[0.08] hover:text-white'
            }`}
          >
            <Layers className="h-3.5 w-3.5" />
            <span className="hidden md:inline xl:hidden 2xl:inline">
              レイヤー
            </span>
            <span className="font-mono-num text-[11px] text-[#9e9e9e]">
              {layerCount}
            </span>
          </button>

          <div
            className="hidden h-5 w-px shrink-0 bg-white/10 sm:block"
            aria-hidden="true"
          />

          {/* キャンバス管理・設定グループ（サイズ変更 / 新規 / ショートカット / PWA） */}
          <div
            className="flex shrink-0 items-center gap-0.5 rounded-lg bg-[#1b1b1d] p-0.5 ring-1 ring-white/[0.06]"
            role="group"
            aria-label="キャンバス管理と設定"
          >
            <button
              type="button"
              onClick={() => {
                closeAllPopovers();
                onOpenCanvasSize();
              }}
              title={`キャンバスサイズを変更（現在 ${canvasSize.width} × ${canvasSize.height} px）`}
              aria-label="キャンバスサイズを変更"
              className="flex h-7 w-7 shrink-0 items-center justify-center gap-1.5 rounded-[5px] text-xs font-medium text-[#b4b4b8] transition-colors hover:bg-white/[0.06] hover:text-white sm:h-8 sm:w-auto sm:px-2 xl:h-7.5 whitespace-nowrap"
            >
              <Scaling className="h-3.5 w-3.5 shrink-0" />
              <span className="font-mono-num hidden text-[11px] 2xl:inline">
                {canvasSize.width}×{canvasSize.height}
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                closeAllPopovers();
                onRequestResetWorkspace();
              }}
              title="新規キャンバス（描画内容と資料を初期化）"
              aria-label="新規キャンバス"
              className="flex h-7 w-7 shrink-0 items-center justify-center gap-1.5 rounded-[5px] text-xs font-medium text-[#b4b4b8] transition-colors hover:bg-white/[0.06] hover:text-white sm:h-8 sm:w-auto sm:px-2 xl:h-7.5 whitespace-nowrap"
            >
              <FilePlus2 className="h-3.5 w-3.5" />
              <span className="hidden md:inline xl:hidden 2xl:inline">
                新規
              </span>
            </button>

            <span
              className="mx-0.5 h-4 w-px shrink-0 bg-white/10"
              aria-hidden="true"
            />

            <button
              type="button"
              onClick={() => {
                closeAllPopovers();
                onOpenShortcuts();
              }}
              title="キーボードショートカット設定"
              aria-label="キーボードショートカット設定"
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[5px] text-[#b4b4b8] transition-colors hover:bg-white/[0.06] hover:text-white sm:h-8 sm:w-8 xl:h-7.5 xl:w-7.5"
            >
              <Keyboard className="h-3.5 w-3.5" />
            </button>

            <PWAInstallButton />
          </div>

          {/* 主アクション：PNG保存（右端固定） */}
          <button
            ref={exportTriggerRef}
            type="button"
            onClick={() => {
              const next = !showExportMenu;
              closeAllPopovers();
              setShowExportMenu(next);
            }}
            title="PNG画像の保存形式を選択"
            aria-expanded={showExportMenu}
            aria-haspopup="menu"
            className="flex h-8 shrink-0 items-center gap-1 rounded-md bg-[#4f8ef7] px-2 text-xs font-medium text-white transition-colors hover:bg-[#3b7de8] sm:h-9 sm:gap-1.5 sm:px-2.5 xl:h-8.5 whitespace-nowrap"
          >
            <Download className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">PNG保存</span>
            <ChevronDown className="h-3.5 w-3.5 opacity-85" />
          </button>
        </div>
      </div>
      </div>

      {/* 狭幅用：カラーパレットポップオーバー（< md） */}
      {showColorPalette && (
        <div
          ref={colorPopoverRef}
          className="studio-scroll toolbar-popover-bounds absolute top-full left-1/2 z-50 mt-1.5 w-64 -translate-x-1/2 overflow-y-auto rounded-xl border border-white/12 bg-[#252527] p-4 shadow-2xl sm:left-32 sm:translate-x-0"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[#e5e5e5]">描画色</span>
            <span className="font-mono-num text-[11px] text-[#9e9e9e]">
              {brush.color.toUpperCase()}
            </span>
          </div>

          <div className="mt-3 flex items-center justify-between gap-2">
            {PRESET_COLORS.map((swatch) => {
              const isActive =
                isActivePaintTool &&
                brush.color.toLowerCase() === swatch.hex.toLowerCase();
              return (
                <button
                  key={swatch.hex}
                  type="button"
                  onClick={() => {
                    onSelectColor(swatch.hex);
                    setShowColorPalette(false);
                  }}
                  title={`描画色: ${swatch.label}`}
                  aria-label={`描画色 ${swatch.label}`}
                  className={`flex h-9 w-9 items-center justify-center rounded-full transition-transform ${
                    isActive
                      ? 'scale-105 ring-2 ring-[#4f8ef7] ring-offset-2 ring-offset-[#252527]'
                      : 'ring-1 ring-white/20 hover:scale-105'
                  }`}
                  style={{ backgroundColor: swatch.hex }}
                />
              );
            })}

            <label
              title="カスタムカラーを選択"
              className="relative flex h-9 w-9 cursor-pointer items-center justify-center overflow-hidden rounded-full ring-1 ring-white/25 transition-transform hover:scale-105"
              style={{
                background:
                  'conic-gradient(from 0deg, #ef4444, #f59e0b, #10b981, #3b82f6, #8b5cf6, #ef4444)',
              }}
            >
              <span
                className="h-4 w-4 rounded-full border border-black/30"
                style={{ backgroundColor: brush.color }}
              />
              <input
                type="color"
                value={brush.color}
                onChange={(e) => onSelectColor(e.target.value)}
                aria-label="カスタムカラーピッカー"
                className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
              />
            </label>
          </div>
        </div>
      )}

      {/* ブラシ詳細設定ポップオーバー（狭幅時は太さ・筆圧も含む） */}
      {showBrushSettings && isActiveDrawingTool && (
        <div
          ref={brushPopoverRef}
          className="studio-scroll toolbar-popover-bounds absolute top-full left-1/2 z-50 mt-1.5 w-72 -translate-x-1/2 overflow-y-auto rounded-xl border border-white/12 bg-[#252527] p-4 shadow-2xl sm:left-40 sm:translate-x-0"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[#e5e5e5]">
              {brush.tool === 'watercolor'
                ? '水彩ブラシ設定'
                : brush.tool === 'oil'
                  ? '油彩ブラシ設定'
                  : brush.tool === 'eraser'
                    ? '消しゴム設定'
                    : 'ペン設定'}
            </span>
            <button
              type="button"
              onClick={onResetBrushPreset}
              title="このツールの初期設定に戻す"
              className="flex items-center gap-1 rounded-md px-1.5 py-1 text-[11px] text-[#9e9e9e] transition-colors hover:bg-white/[0.08] hover:text-white"
            >
              <RotateCcw className="h-3 w-3" />
              <span>初期化</span>
            </button>
          </div>

          {/* 狭幅用（< md）または消しゴム用：太さ（サイズ）調整 */}
          <div
            className={
              brush.tool === 'eraser' ? 'mt-3.5' : 'mt-3.5 md:hidden'
            }
          >
            <div className="flex items-center justify-between">
              <span className="text-xs text-[#d4d4d8]">太さ（サイズ）</span>
              <div className="flex items-center rounded-md border border-white/10 bg-[#1b1b1d] px-1.5 py-0.5">
                <input
                  type="number"
                  min={1}
                  max={100}
                  value={brush.size}
                  onChange={(e) => handleSizeInput(e.target.value)}
                  aria-label="ブラシサイズ数値（ポップオーバー）"
                  className="font-mono-num w-8 bg-transparent text-right text-xs text-[#e5e5e5] outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                />
                <span className="ml-0.5 text-[10px] text-[#8e8e93]">px</span>
              </div>
            </div>
            <input
              type="range"
              min={1}
              max={100}
              value={brush.size}
              onChange={(e) => onChangeBrush({ size: Number(e.target.value) })}
              aria-label="ブラシサイズスライダー（ポップオーバー）"
              className="studio-slider mt-2 w-full"
            />
            <div className="mt-2 grid grid-cols-4 gap-1.5">
              {SIZE_PRESETS.map((sz) => {
                const active = brush.size === sz;
                return (
                  <button
                    key={sz}
                    type="button"
                    onClick={() => onChangeBrush({ size: sz })}
                    className={`font-mono-num rounded-md py-1 text-[11px] transition-colors ${
                      active
                        ? 'bg-[#4f8ef7] text-white'
                        : 'bg-[#1b1b1d] text-[#c4c4c8] hover:bg-white/10 hover:text-white'
                    }`}
                  >
                    {sz}px
                  </button>
                );
              })}
            </div>
          </div>

          {/* 濃さ（不透明度）：描画ツールのみ */}
          {isActivePaintTool && (
            <div className="mt-3.5 border-t border-white/[0.08] pt-3 md:border-t-0 md:pt-0">
              <div className="flex items-center justify-between">
                <span className="text-xs text-[#d4d4d8]">濃さ（不透明度）</span>
                <span className="font-mono-num text-[11px] text-[#c4c4c8]">
                  {brushOpacityPercent}%
                </span>
              </div>
              <input
                type="range"
                min={5}
                max={100}
                value={brushOpacityPercent}
                onChange={(e) =>
                  onChangeBrush({ opacity: Number(e.target.value) / 100 })
                }
                aria-label="ブラシの濃さ"
                className="studio-slider mt-2 w-full"
              />
              <div className="mt-2 grid grid-cols-4 gap-1.5">
                {OPACITY_PRESETS.map((pct) => {
                  const active = Math.abs(brushOpacityPercent - pct) <= 1;
                  return (
                    <button
                      key={pct}
                      type="button"
                      onClick={() => onChangeBrush({ opacity: pct / 100 })}
                      className={`font-mono-num rounded-md py-1 text-[11px] transition-colors ${
                        active
                          ? 'bg-[#4f8ef7] text-white'
                          : 'bg-[#1b1b1d] text-[#c4c4c8] hover:bg-white/10 hover:text-white'
                      }`}
                    >
                      {pct}%
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* 手ぶれ補正（0〜10）：全描画ツール＋消しゴム */}
          <div className="mt-3.5 border-t border-white/[0.08] pt-3">
            <div className="flex items-center justify-between">
              <span className="text-xs text-[#d4d4d8]">手ぶれ補正</span>
              <span className="font-mono-num text-[11px] text-[#c4c4c8]">
                {brush.stabilizer === 0 ? 'OFF (0)' : `レベル ${brush.stabilizer}`}
              </span>
            </div>
            <input
              type="range"
              min={MIN_STABILIZER}
              max={MAX_STABILIZER}
              step={1}
              value={brush.stabilizer}
              onChange={(e) =>
                onChangeBrush({ stabilizer: Number(e.target.value) })
              }
              aria-label="手ぶれ補正レベル"
              className="studio-slider mt-2 w-full"
            />
            <div className="mt-2 grid grid-cols-4 gap-1.5">
              {STABILIZER_PRESETS.map((level) => {
                const active = brush.stabilizer === level;
                return (
                  <button
                    key={level}
                    type="button"
                    onClick={() => onChangeBrush({ stabilizer: level })}
                    className={`font-mono-num rounded-md py-1 text-[11px] transition-colors ${
                      active
                        ? 'bg-[#4f8ef7] text-white'
                        : 'bg-[#1b1b1d] text-[#c4c4c8] hover:bg-white/10 hover:text-white'
                    }`}
                  >
                    {level === 0 ? 'OFF' : level}
                  </button>
                );
              })}
            </div>
          </div>

          {/* 狭幅用（< sm）：筆圧詳細設定（上部バー非表示時のフォールバック） */}
          <div className="mt-3.5 border-t border-white/[0.08] pt-3 sm:hidden">
            <PressurePopoverContent
              brush={brush}
              onChangeBrush={onChangeBrush}
              onResetPressure={onResetPressureSettings}
              compact
            />
          </div>

          {/* 水彩専用：水彩境界（エッジのにじみ） */}
          {brush.tool === 'watercolor' && (
            <div className="mt-3.5 border-t border-white/[0.08] pt-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-medium text-[#d4d4d8]">
                    水彩境界（エッジ）
                  </div>
                  <div className="mt-0.5 text-[11px] text-[#8e8e93]">
                    輪郭に絵の具の溜まりを表現
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={brush.watercolorEdge}
                  onClick={() =>
                    onChangeBrush({ watercolorEdge: !brush.watercolorEdge })
                  }
                  className={`flex h-7 w-12 shrink-0 items-center rounded-md border px-1 transition-colors ${
                    brush.watercolorEdge
                      ? 'justify-end border-[#4f8ef7]/60 bg-[#4f8ef7]/25'
                      : 'justify-start border-white/12 bg-[#1b1b1d]'
                  }`}
                >
                  <span
                    className={`h-5 w-5 rounded-[4px] transition-colors ${
                      brush.watercolorEdge ? 'bg-[#4f8ef7]' : 'bg-[#6e6e73]'
                    }`}
                  />
                </button>
              </div>
            </div>
          )}

          {/* 油彩専用：混色率（アクティブレイヤー内） */}
          {brush.tool === 'oil' && (
            <div className="mt-3.5 border-t border-white/[0.08] pt-3">
              <div className="flex items-center justify-between">
                <span className="text-xs text-[#d4d4d8]">混色（色の伸び）</span>
                <span className="font-mono-num text-[11px] text-[#c4c4c8]">
                  {brushMixPercent}%
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                value={brushMixPercent}
                onChange={(e) =>
                  onChangeBrush({ mix: Number(e.target.value) / 100 })
                }
                aria-label="油彩の混色率"
                className="studio-slider mt-2 w-full"
              />
              <div className="mt-2 grid grid-cols-4 gap-1.5">
                {OIL_MIX_PRESETS.map((pct) => {
                  const active = Math.abs(brushMixPercent - pct) <= 1;
                  return (
                    <button
                      key={pct}
                      type="button"
                      onClick={() => onChangeBrush({ mix: pct / 100 })}
                      className={`font-mono-num rounded-md py-1 text-[11px] transition-colors ${
                        active
                          ? 'bg-[#4f8ef7] text-white'
                          : 'bg-[#1b1b1d] text-[#c4c4c8] hover:bg-white/10 hover:text-white'
                      }`}
                    >
                      {pct}%
                    </button>
                  );
                })}
              </div>
              <p className="mt-2 text-[11px] leading-relaxed text-[#8e8e93]">
                現在のアクティブレイヤー内の色と滑らかに混色します
              </p>

              {/* かすれ（絵の具の消費） */}
              <div className="mt-3.5 border-t border-white/[0.08] pt-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-medium text-[#d4d4d8]">
                      かすれ（絵の具の消費）
                    </div>
                    <div className="mt-0.5 text-[11px] text-[#8e8e93]">
                      ストローク終盤の自然な毛先のかすれ
                    </div>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={brush.oilDryBrush}
                    onClick={() =>
                      onChangeBrush({ oilDryBrush: !brush.oilDryBrush })
                    }
                    className={`flex h-7 w-12 shrink-0 items-center rounded-md border px-1 transition-colors ${
                      brush.oilDryBrush
                        ? 'justify-end border-[#4f8ef7]/60 bg-[#4f8ef7]/25'
                        : 'justify-start border-white/12 bg-[#1b1b1d]'
                    }`}
                  >
                    <span
                      className={`h-5 w-5 rounded-[4px] transition-colors ${
                        brush.oilDryBrush ? 'bg-[#4f8ef7]' : 'bg-[#6e6e73]'
                      }`}
                    />
                  </button>
                </div>
              </div>

              {/* キャンバス布目 */}
              <div className="mt-3 border-t border-white/[0.08] pt-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-medium text-[#d4d4d8]">
                      キャンバス布目
                    </div>
                    <div className="mt-0.5 text-[11px] text-[#8e8e93]">
                      画布の細かな織目テクスチャを反映
                    </div>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={brush.oilCanvasTexture}
                    onClick={() =>
                      onChangeBrush({
                        oilCanvasTexture: !brush.oilCanvasTexture,
                      })
                    }
                    className={`flex h-7 w-12 shrink-0 items-center rounded-md border px-1 transition-colors ${
                      brush.oilCanvasTexture
                        ? 'justify-end border-[#4f8ef7]/60 bg-[#4f8ef7]/25'
                        : 'justify-start border-white/12 bg-[#1b1b1d]'
                    }`}
                  >
                    <span
                      className={`h-5 w-5 rounded-[4px] transition-colors ${
                        brush.oilCanvasTexture ? 'bg-[#4f8ef7]' : 'bg-[#6e6e73]'
                      }`}
                    />
                  </button>
                </div>
              </div>
            </div>
          )}

          <div className="mt-3 border-t border-white/[0.08] pt-2.5 text-[11px] text-[#8e8e93]">
            太さ・濃さ・手ぶれ補正はツールごとに自動記憶されます
          </div>
        </div>
      )}

      {/* 筆圧詳細設定ポップオーバー */}
      {showPressureSettings && (
        <div
          ref={pressurePopoverRef}
          role="dialog"
          aria-label="筆圧詳細設定"
          className="studio-scroll toolbar-popover-bounds absolute top-full left-1/2 z-50 mt-1.5 w-76 -translate-x-1/2 overflow-y-auto rounded-xl border border-white/12 bg-[#252527] p-4 shadow-2xl sm:left-44 sm:translate-x-0"
        >
          <PressurePopoverContent
            brush={brush}
            onChangeBrush={onChangeBrush}
            onResetPressure={onResetPressureSettings}
          />
        </div>
      )}

      {/* PNG保存形式選択ポップオーバー */}
      {showExportMenu && (
        <div
          ref={exportMenuRef}
          role="menu"
          aria-label="PNG保存形式"
          className="studio-scroll toolbar-popover-bounds absolute top-full right-2 z-50 mt-1.5 w-72 overflow-y-auto rounded-xl border border-white/12 bg-[#252527] p-2.5 shadow-2xl sm:right-3"
        >
          <div className="px-2 py-1 text-[11px] font-medium text-[#9e9e9e]">
            PNG保存形式を選択
          </div>

          <div className="mt-1 space-y-1">
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setShowExportMenu(false);
                onExportPng('drawing-only');
              }}
              className="flex w-full items-start gap-2.5 rounded-lg px-2.5 py-2.5 text-left transition-colors hover:bg-white/[0.08]"
            >
              <Square className="mt-0.5 h-4 w-4 shrink-0 text-[#4f8ef7]" />
              <div className="min-w-0 flex-1">
                <div className="text-xs font-medium text-[#f0f0f2]">
                  描画キャンバスのみ保存
                </div>
                <div className="font-mono-num mt-0.5 text-[11px] text-[#9e9e9e]">
                  {drawingExportDims.width} × {drawingExportDims.height} px
                </div>
              </div>
            </button>

            <button
              type="button"
              role="menuitem"
              disabled={!hasReference}
              onClick={() => {
                setShowExportMenu(false);
                onExportPng('side-by-side');
              }}
              className="flex w-full items-start gap-2.5 rounded-lg px-2.5 py-2.5 text-left transition-colors hover:bg-white/[0.08] disabled:cursor-not-allowed disabled:opacity-45 disabled:hover:bg-transparent"
            >
              <Columns2 className="mt-0.5 h-4 w-4 shrink-0 text-[#4f8ef7]" />
              <div className="min-w-0 flex-1">
                <div className="text-xs font-medium text-[#f0f0f2]">
                  資料＋描画を横並びで保存
                </div>
                <div className="mt-0.5 text-[11px] text-[#9e9e9e]">
                  {hasReference ? (
                    <span className="font-mono-num">
                      {sideBySideExportDims.width} × {sideBySideExportDims.height}{' '}
                      px
                    </span>
                  ) : (
                    <span>資料画像を読み込むと選択できます</span>
                  )}
                </div>
              </div>
            </button>
          </div>

          {activeAids.length > 0 && (
            <div className="mt-2 border-t border-white/[0.08] px-2 pt-2 text-[11px] leading-relaxed text-[#8e8e93]">
              反映中: {activeAids.join(' · ')}
            </div>
          )}
        </div>
      )}

      {/* 表示倍率設定ポップオーバー（資料・描画同時：25%〜200%） */}
      {showZoomSettings && (
        <div
          ref={zoomPopoverRef}
          className="studio-scroll toolbar-popover-bounds absolute top-full left-1/2 z-50 mt-1.5 w-72 -translate-x-1/2 overflow-y-auto rounded-xl border border-white/12 bg-[#252527] p-4 shadow-2xl sm:left-40 sm:translate-x-0 xl:left-auto xl:right-[300px]"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[#e5e5e5]">
              表示倍率
            </span>
            <button
              type="button"
              disabled={zoomPercent === ZOOM_DEFAULT_PERCENT}
              onClick={() => setZoomByPercent(ZOOM_DEFAULT_PERCENT)}
              title="全体表示（100%）に戻す (0)"
              className="flex items-center gap-1 rounded-md px-1.5 py-1 text-[11px] text-[#9e9e9e] transition-colors hover:bg-white/[0.08] hover:text-white disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:text-[#9e9e9e]"
            >
              <RotateCcw className="h-3 w-3" />
              <span>100%に戻す</span>
            </button>
          </div>

          <div className="mt-3.5">
            <div className="flex items-center justify-between">
              <span className="text-xs text-[#d4d4d8]">キャンバス倍率</span>
              <span className="font-mono-num text-xs font-medium text-[#f0f0f2]">
                {zoomPercent}%
              </span>
            </div>

            <div className="mt-2.5 flex items-center gap-2">
              <button
                type="button"
                disabled={zoomPercent <= ZOOM_MIN_PERCENT}
                onClick={() => setZoomByPercent(zoomPercent - ZOOM_STEP_PERCENT)}
                title="縮小 (-)"
                aria-label="表示倍率を縮小"
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-white/10 bg-[#1b1b1d] text-[#e5e5e5] transition-colors hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-35"
              >
                <Minus className="h-3.5 w-3.5" />
              </button>
              <input
                type="range"
                min={ZOOM_MIN_PERCENT}
                max={ZOOM_MAX_PERCENT}
                step={1}
                value={zoomPercent}
                onChange={(e) => setZoomByPercent(Number(e.target.value))}
                aria-label="表示倍率スライダー"
                className="studio-slider w-full"
              />
              <button
                type="button"
                disabled={zoomPercent >= ZOOM_MAX_PERCENT}
                onClick={() => setZoomByPercent(zoomPercent + ZOOM_STEP_PERCENT)}
                title="拡大 (+)"
                aria-label="表示倍率を拡大"
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-white/10 bg-[#1b1b1d] text-[#e5e5e5] transition-colors hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-35"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="mt-2.5 grid grid-cols-5 gap-1">
              {ZOOM_PRESETS.map((pct) => {
                const active = zoomPercent === pct;
                return (
                  <button
                    key={pct}
                    type="button"
                    onClick={() => setZoomByPercent(pct)}
                    className={`font-mono-num rounded-md py-1 text-[11px] transition-colors ${
                      active
                        ? 'bg-[#4f8ef7] text-white'
                        : 'bg-[#1b1b1d] text-[#c4c4c8] hover:bg-white/10 hover:text-white'
                    }`}
                  >
                    {pct}%
                  </button>
                );
              })}
            </div>
          </div>

          <div className="mt-3 border-t border-white/[0.08] pt-2.5 text-[11px] leading-relaxed text-[#8e8e93]">
            資料・描画キャンバスを同時に調整します（全体表示＝100%）。100%超の拡大中は
            <span className="text-[#c8c8cc]">
              {' '}
              Space＋ドラッグ / 中ドラッグ / 移動ボタン
            </span>
            で位置移動できます。
            <div className="font-mono-num mt-1 text-[10px] text-[#7c7c82]">
              ショートカット: {formatShortcutBinding(shortcuts.zoomOut)} 縮小 /{' '}
              {formatShortcutBinding(shortcuts.zoomIn)} 拡大 /{' '}
              {formatShortcutBinding(shortcuts.zoomReset)} 全体表示
            </div>
          </div>
        </div>
      )}

      {/* グリッド分割・カラー・透明度設定ポップオーバー */}
      {showGridSettings && (
        <div
          ref={gridPopoverRef}
          className="studio-scroll toolbar-popover-bounds absolute top-full left-1/2 z-50 mt-1.5 w-72 -translate-x-1/2 overflow-y-auto rounded-xl border border-white/12 bg-[#252527] p-4 shadow-2xl sm:left-3 sm:translate-x-0 xl:left-auto xl:right-[440px]"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[#e5e5e5]">
              補助グリッド設定
            </span>
            <button
              type="button"
              onClick={() => onChangeGrid({ visible: !grid.visible })}
              className={`text-xs font-medium transition-colors ${
                grid.visible ? 'text-[#4f8ef7]' : 'text-[#8e8e93]'
              }`}
            >
              {grid.visible ? '表示中' : '非表示'}
            </button>
          </div>

          <div className="mt-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="grid-rows-input"
                className="text-xs text-[#b4b4b8]"
              >
                縦分割 (Rows)
              </label>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => handleGridCount('rows', grid.rows - 1)}
                  className="flex h-7 w-7 items-center justify-center rounded-md border border-white/10 bg-[#1b1b1d] text-xs text-[#e5e5e5] hover:bg-white/10"
                >
                  -
                </button>
                <input
                  id="grid-rows-input"
                  type="number"
                  min={1}
                  max={20}
                  value={grid.rows}
                  onChange={(e) =>
                    handleGridCount('rows', Number.parseInt(e.target.value, 10))
                  }
                  className="font-mono-num h-7 w-11 rounded-md border border-white/10 bg-[#1b1b1d] text-center text-xs text-[#e5e5e5] outline-none focus:border-[#4f8ef7]"
                />
                <button
                  type="button"
                  onClick={() => handleGridCount('rows', grid.rows + 1)}
                  className="flex h-7 w-7 items-center justify-center rounded-md border border-white/10 bg-[#1b1b1d] text-xs text-[#e5e5e5] hover:bg-white/10"
                >
                  +
                </button>
              </div>
            </div>

            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="grid-cols-input"
                className="text-xs text-[#b4b4b8]"
              >
                横分割 (Cols)
              </label>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => handleGridCount('cols', grid.cols - 1)}
                  className="flex h-7 w-7 items-center justify-center rounded-md border border-white/10 bg-[#1b1b1d] text-xs text-[#e5e5e5] hover:bg-white/10"
                >
                  -
                </button>
                <input
                  id="grid-cols-input"
                  type="number"
                  min={1}
                  max={20}
                  value={grid.cols}
                  onChange={(e) =>
                    handleGridCount('cols', Number.parseInt(e.target.value, 10))
                  }
                  className="font-mono-num h-7 w-11 rounded-md border border-white/10 bg-[#1b1b1d] text-center text-xs text-[#e5e5e5] outline-none focus:border-[#4f8ef7]"
                />
                <button
                  type="button"
                  onClick={() => handleGridCount('cols', grid.cols + 1)}
                  className="flex h-7 w-7 items-center justify-center rounded-md border border-white/10 bg-[#1b1b1d] text-xs text-[#e5e5e5] hover:bg-white/10"
                >
                  +
                </button>
              </div>
            </div>
          </div>

          <div className="mt-3 border-t border-white/[0.08] pt-3">
            <div className="grid grid-cols-4 gap-1.5">
              {GRID_PRESETS.map((preset) => {
                const active =
                  grid.rows === preset.rows && grid.cols === preset.cols;
                return (
                  <button
                    key={`${preset.rows}x${preset.cols}`}
                    type="button"
                    onClick={() =>
                      onChangeGrid({
                        rows: preset.rows,
                        cols: preset.cols,
                        visible: true,
                      })
                    }
                    className={`font-mono-num rounded-md py-1.5 text-xs transition-colors ${
                      active
                        ? 'bg-[#4f8ef7] text-white'
                        : 'bg-[#1b1b1d] text-[#c4c4c8] hover:bg-white/10 hover:text-white'
                    }`}
                  >
                    {preset.rows}×{preset.cols}
                  </button>
                );
              })}
            </div>
          </div>

          {/* 資料側・描画側グリッドの個別カラー＆透明度設定（縦一覧） */}
          {(
            [
              {
                key: 'referenceStyle',
                title: '資料側グリッド',
                style: grid.referenceStyle,
              },
              {
                key: 'drawingStyle',
                title: '描画側グリッド',
                style: grid.drawingStyle,
              },
            ] as const
          ).map(({ key, title, style }) => {
            const opacityPercent = Math.round(style.opacity * 100);
            return (
              <div
                key={key}
                className="mt-3.5 border-t border-white/[0.08] pt-3"
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-[#d4d4d8]">
                    {title}
                  </span>
                  <span className="font-mono-num text-[11px] text-[#8e8e93]">
                    {style.color.toUpperCase()}
                  </span>
                </div>

                {/* カラープリセット＆ピッカー */}
                <div className="mt-2 flex items-center justify-between gap-1.5">
                  <div className="flex items-center gap-1.5">
                    {GRID_COLOR_PRESETS.map((swatch) => {
                      const isSelected =
                        style.color.toLowerCase() === swatch.hex.toLowerCase();
                      return (
                        <button
                          key={swatch.hex}
                          type="button"
                          onClick={() =>
                            onChangeGridStyle(key, { color: swatch.hex })
                          }
                          title={`${title}の色: ${swatch.label}`}
                          aria-label={`${title}の色 ${swatch.label}`}
                          className={`h-6 w-6 rounded-full transition-transform ${
                            isSelected
                              ? 'scale-105 ring-2 ring-[#4f8ef7] ring-offset-2 ring-offset-[#252527]'
                              : 'ring-1 ring-white/25 hover:scale-105'
                          }`}
                          style={{ backgroundColor: swatch.hex }}
                        />
                      );
                    })}
                  </div>

                  <label
                    title={`${title}のカスタムカラー`}
                    className="relative flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center overflow-hidden rounded-full ring-1 ring-white/25 transition-transform hover:scale-105"
                    style={{
                      background:
                        'conic-gradient(from 0deg, #ef4444, #f59e0b, #10b981, #3b82f6, #8b5cf6, #ef4444)',
                    }}
                  >
                    <span
                      className="h-3 w-3 rounded-full border border-black/30"
                      style={{ backgroundColor: style.color }}
                    />
                    <input
                      type="color"
                      value={style.color}
                      onChange={(e) =>
                        onChangeGridStyle(key, { color: e.target.value })
                      }
                      aria-label={`${title}のカラーピッカー`}
                      className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                    />
                  </label>
                </div>

                {/* 不透明度スライダー */}
                <div className="mt-2.5 flex items-center gap-2">
                  <span className="shrink-0 text-[11px] text-[#9e9e9e]">
                    不透明度
                  </span>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={opacityPercent}
                    onChange={(e) =>
                      onChangeGridStyle(key, {
                        opacity: Number(e.target.value) / 100,
                      })
                    }
                    aria-label={`${title}の不透明度`}
                    className="studio-slider flex-1"
                  />
                  <span className="font-mono-num w-9 shrink-0 text-right text-[11px] text-[#c4c4c8]">
                    {opacityPercent}%
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* 履歴上限設定ポップオーバー */}
      {showHistorySettings && (
        <div
          ref={historyPopoverRef}
          className="studio-scroll toolbar-popover-bounds absolute top-full left-1/2 z-50 mt-1.5 w-64 -translate-x-1/2 overflow-y-auto rounded-xl border border-white/12 bg-[#252527] p-3.5 shadow-2xl sm:left-[260px] sm:translate-x-0 xl:left-[350px]"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-[#e5e5e5]">
              履歴上限（元に戻す）
            </span>
            <span className="font-mono-num text-xs font-medium text-[#8ec0ff]">
              {undoCount} / {historyLimit}
            </span>
          </div>

          {redoCount > 0 && (
            <div className="mt-1 flex items-center justify-between text-[11px] text-[#8e8e93]">
              <span>やり直し待機</span>
              <span className="font-mono-num text-[#b4b4b8]">{redoCount} 回</span>
            </div>
          )}

          {/* プリセット */}
          <div className="mt-3 grid grid-cols-4 gap-1.5">
            {HISTORY_STEP_PRESETS.map((preset) => {
              const active = historyLimit === preset;
              return (
                <button
                  key={preset}
                  type="button"
                  onClick={() => onChangeHistoryLimit(preset)}
                  className={`font-mono-num rounded-md py-1.5 text-[11px] transition-colors ${
                    active
                      ? 'bg-[#4f8ef7] text-white'
                      : 'bg-[#1b1b1d] text-[#c4c4c8] hover:bg-white/10 hover:text-white'
                  }`}
                >
                  {preset}回
                </button>
              );
            })}
          </div>

          {/* 任意数値入力（5〜100回） */}
          <div className="mt-3 flex items-center justify-between gap-2">
            <span className="text-xs text-[#b4b4b8]">任意回数</span>
            <div className="flex items-center gap-1.5">
              <input
                type="number"
                min={MIN_HISTORY_STEPS}
                max={MAX_HISTORY_STEPS_LIMIT}
                step={1}
                value={historyLimitDraft}
                onChange={(e) => {
                  const raw = e.target.value;
                  setHistoryLimitDraft(raw);
                  const parsed = Number.parseInt(raw, 10);
                  if (
                    !Number.isNaN(parsed) &&
                    parsed >= MIN_HISTORY_STEPS &&
                    parsed <= MAX_HISTORY_STEPS_LIMIT
                  ) {
                    onChangeHistoryLimit(parsed);
                  }
                }}
                onBlur={() => {
                  const parsed = Number.parseInt(historyLimitDraft, 10);
                  const next = Number.isNaN(parsed)
                    ? historyLimit
                    : clampHistoryLimit(parsed);
                  onChangeHistoryLimit(next);
                  setHistoryLimitDraft(String(next));
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    const parsed = Number.parseInt(historyLimitDraft, 10);
                    const next = Number.isNaN(parsed)
                      ? historyLimit
                      : clampHistoryLimit(parsed);
                    onChangeHistoryLimit(next);
                    setHistoryLimitDraft(String(next));
                    e.currentTarget.blur();
                  }
                }}
                aria-label="履歴上限回数（5から100回）"
                className="font-mono-num h-7 w-16 rounded-md border border-white/10 bg-[#1b1b1d] px-2 text-center text-xs text-[#e5e5e5] outline-none focus:border-[#4f8ef7]"
              />
              <span className="text-[11px] text-[#8e8e93]">
                回（{MIN_HISTORY_STEPS}〜{MAX_HISTORY_STEPS_LIMIT}）
              </span>
            </div>
          </div>

          <div
            className={`mt-3 border-t border-white/[0.08] pt-2.5 text-[11px] leading-relaxed ${
              historyLimit > 50 ? 'text-amber-300/90' : 'text-[#8e8e93]'
            }`}
          >
            {historyLimit > 50
              ? '上限を高くするとメモリ消費が増えます（iPad等の端末では動作が重くなる場合があります）。'
              : '回数が多いほどメモリ消費が増えます。上限を下げると古い履歴から解放されます。'}
          </div>
        </div>
      )}

      {/* タイマー詳細操作ポップオーバー */}
      {showTimerSettings && <StudyTimerPopover popoverRef={timerPopoverRef} />}
    </header>
  );
};
