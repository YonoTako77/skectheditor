import React, { useEffect, useRef, useState } from 'react';
import {
  Droplets,
  Eraser,
  Eye,
  Gauge,
  Image as ImageIcon,
  ImageOff,
  Layers,
  Paintbrush,
  Pen,
  Pipette,
  Redo2,
  RotateCcw,
  SlidersHorizontal,
  Undo2,
} from 'lucide-react';
import { BrushConfig } from '../types/app';
import {
  isDrawingTool,
  isPaintTool,
  MAX_STABILIZER,
  MIN_STABILIZER,
  STABILIZER_PRESETS,
} from '../utils/brushEngine';
import { PressurePopoverContent } from './PressurePopoverContent';
import { useHoldRepeat } from '../hooks/useHoldRepeat';
import { useShortcutConfig } from '../hooks/useShortcutConfig';
import { formatTooltipWithShortcut } from '../utils/shortcuts';

const PRESET_COLORS = [
  { hex: '#141414', label: '黒' },
  { hex: '#737373', label: 'グレー' },
  { hex: '#dc2626', label: '赤' },
  { hex: '#2563eb', label: '青' },
];

const SIZE_PRESETS = [4, 12, 28, 56];
const OPACITY_PRESETS = [25, 50, 75, 100];
const OIL_MIX_PRESETS = [0, 35, 60, 85];

interface FocusQuickControlsProps {
  brush: BrushConfig;
  canUndo: boolean;
  canRedo: boolean;
  layerCount: number;
  isLayerPanelOpen: boolean;
  isReferenceHidden: boolean;
  layerTriggerRef: React.RefObject<HTMLButtonElement | null>;
  onChangeBrush: (patch: Partial<BrushConfig>) => void;
  onSelectColor: (hex: string) => void;
  onResetBrushPreset: () => void;
  onResetPressureSettings: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onToggleLayerPanel: () => void;
  onCloseLayerPanel: () => void;
  onToggleReferencePane: () => void;
  onRestoreUi: () => void;
}

export const FocusQuickControls: React.FC<FocusQuickControlsProps> = ({
  brush,
  canUndo,
  canRedo,
  layerCount,
  isLayerPanelOpen,
  isReferenceHidden,
  layerTriggerRef,
  onChangeBrush,
  onSelectColor,
  onResetBrushPreset,
  onResetPressureSettings,
  onUndo,
  onRedo,
  onToggleLayerPanel,
  onCloseLayerPanel,
  onToggleReferencePane,
  onRestoreUi,
}) => {
  const shortcuts = useShortcutConfig();
  const [showBrushPopover, setShowBrushPopover] = useState(false);
  const [showPressureDetails, setShowPressureDetails] = useState(false);
  const brushPopoverRef = useRef<HTMLDivElement | null>(null);
  const brushTriggerRef = useRef<HTMLButtonElement | null>(null);

  const undoHoldProps = useHoldRepeat({ action: onUndo, disabled: !canUndo });
  const redoHoldProps = useHoldRepeat({ action: onRedo, disabled: !canRedo });

  const isActivePaintTool = isPaintTool(brush.tool);
  const isActiveDrawingTool = isDrawingTool(brush.tool);
  const brushOpacityPercent = Math.round(brush.opacity * 100);
  const brushMixPercent = Math.round(brush.mix * 100);

  // レイヤーパネルを開いたらブラシポップオーバーは閉じる
  useEffect(() => {
    if (isLayerPanelOpen && showBrushPopover) {
      setShowBrushPopover(false);
    }
  }, [isLayerPanelOpen, showBrushPopover]);

  // 枠外タップ・Escでブラシポップオーバーを閉じる
  useEffect(() => {
    if (!showBrushPopover) return;
    const handleOutsidePointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (
        brushPopoverRef.current &&
        !brushPopoverRef.current.contains(target) &&
        brushTriggerRef.current &&
        !brushTriggerRef.current.contains(target)
      ) {
        setShowBrushPopover(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setShowBrushPopover(false);
      }
    };
    window.addEventListener('pointerdown', handleOutsidePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('pointerdown', handleOutsidePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [showBrushPopover]);

  const handleSizeInput = (raw: string) => {
    const parsed = Number.parseInt(raw, 10);
    if (Number.isNaN(parsed)) return;
    onChangeBrush({ size: Math.max(1, Math.min(100, parsed)) });
  };

  const renderActiveToolIcon = () => {
    switch (brush.tool) {
      case 'watercolor':
        return <Droplets className="h-3.5 w-3.5" />;
      case 'oil':
        return <Paintbrush className="h-3.5 w-3.5" />;
      case 'eraser':
        return <Eraser className="h-3.5 w-3.5" />;
      case 'eyedropper':
        return <Pipette className="h-3.5 w-3.5" />;
      default:
        return <Pen className="h-3.5 w-3.5" />;
    }
  };

  const activeToolName =
    brush.tool === 'watercolor'
      ? '水彩'
      : brush.tool === 'oil'
        ? '油彩'
        : brush.tool === 'eraser'
          ? '消しゴム'
          : brush.tool === 'eyedropper'
            ? 'スポイト'
            : 'ペン';

  const isAnyControlOpen = showBrushPopover || isLayerPanelOpen;

  return (
    <div className="focus-corner-tr fixed z-40">
      {/* 右上端の極小クイックアイコン列（非操作時は半透明待機で作業を阻害しない） */}
      <div
        role="toolbar"
        aria-label="全画面クイック操作"
        className={`flex items-center gap-1 transition-opacity duration-150 ${
          isAnyControlOpen
            ? 'opacity-100'
            : 'opacity-45 hover:opacity-100 focus-within:opacity-100'
        }`}
      >
        {/* Undo / Redo */}
        <div className="flex items-center overflow-hidden rounded-md border border-white/14 bg-[#252527]/85 shadow-md backdrop-blur-md">
          <button
            type="button"
            {...undoHoldProps}
            disabled={!canUndo}
            title={formatTooltipWithShortcut(
              '元に戻す（長押しで連続）',
              shortcuts.undo
            )}
            aria-label="元に戻す"
            className="flex h-8 w-8 items-center justify-center text-[#d4d4d8] transition-colors hover:bg-white/[0.1] hover:text-white disabled:cursor-not-allowed disabled:opacity-30"
          >
            <Undo2 className="h-3.5 w-3.5" />
          </button>
          <span aria-hidden="true" className="h-4 w-px bg-white/10" />
          <button
            type="button"
            {...redoHoldProps}
            disabled={!canRedo}
            title={formatTooltipWithShortcut(
              'やり直す（長押しで連続）',
              shortcuts.redo
            )}
            aria-label="やり直す"
            className="flex h-8 w-8 items-center justify-center text-[#d4d4d8] transition-colors hover:bg-white/[0.1] hover:text-white disabled:cursor-not-allowed disabled:opacity-30"
          >
            <Redo2 className="h-3.5 w-3.5" />
          </button>
        </div>

        {/* ブラシツール・色・太さ・不透明度ポップオーバー開閉 */}
        <button
          ref={brushTriggerRef}
          type="button"
          onClick={() => {
            const next = !showBrushPopover;
            if (next) {
              onCloseLayerPanel();
            }
            setShowBrushPopover(next);
          }}
          aria-expanded={showBrushPopover}
          aria-label={`ブラシツール・設定（現在: ${activeToolName}）`}
          title={`ブラシ・色・設定（現在: ${activeToolName}）`}
          className={`relative flex h-8 w-8 items-center justify-center rounded-md border shadow-md backdrop-blur-md transition-colors ${
            showBrushPopover
              ? 'border-[#4f8ef7]/65 bg-[#4f8ef7]/25 text-[#8ec0ff]'
              : 'border-white/14 bg-[#252527]/85 text-[#e5e5e5] hover:bg-[#323236] hover:text-white'
          }`}
        >
          {renderActiveToolIcon()}
          {isActivePaintTool && (
            <span
              aria-hidden="true"
              className="absolute right-1 bottom-1 h-2 w-2 rounded-full border border-black/50 ring-1 ring-white/40"
              style={{ backgroundColor: brush.color }}
            />
          )}
        </button>

        {/* レイヤーパネル（オーバーレイ表示）切替 */}
        <button
          ref={layerTriggerRef}
          type="button"
          onClick={() => {
            setShowBrushPopover(false);
            onToggleLayerPanel();
          }}
          aria-pressed={isLayerPanelOpen}
          aria-label={`レイヤーパネルを表示（${layerCount}枚）`}
          title={formatTooltipWithShortcut(
            `レイヤーパネル（${layerCount}枚）`,
            shortcuts.toggleLayerPanel
          )}
          className={`relative flex h-8 w-8 items-center justify-center rounded-md border shadow-md backdrop-blur-md transition-colors ${
            isLayerPanelOpen
              ? 'border-[#4f8ef7]/65 bg-[#4f8ef7]/25 text-[#8ec0ff]'
              : 'border-white/14 bg-[#252527]/85 text-[#e5e5e5] hover:bg-[#323236] hover:text-white'
          }`}
        >
          <Layers className="h-3.5 w-3.5" />
        </button>

        {/* 資料キャンバスの表示／非表示切替（常時利用可能） */}
        <button
          type="button"
          onClick={onToggleReferencePane}
          aria-pressed={isReferenceHidden}
          aria-label={
            isReferenceHidden ? '資料キャンバスを表示' : '資料キャンバスを非表示'
          }
          title={formatTooltipWithShortcut(
            isReferenceHidden
              ? '資料キャンバスを表示する'
              : '資料キャンバスを非表示（描画キャンバスを拡大）',
            shortcuts.toggleReferencePane
          )}
          className={`flex h-8 w-8 items-center justify-center rounded-md border shadow-md backdrop-blur-md transition-colors ${
            isReferenceHidden
              ? 'border-[#4f8ef7]/65 bg-[#4f8ef7]/25 text-[#8ec0ff]'
              : 'border-white/14 bg-[#252527]/85 text-[#e5e5e5] hover:bg-[#323236] hover:text-white'
          }`}
        >
          {isReferenceHidden ? (
            <ImageOff className="h-3.5 w-3.5" />
          ) : (
            <ImageIcon className="h-3.5 w-3.5" />
          )}
        </button>

        {/* UI表示復帰ボタン */}
        <button
          type="button"
          onClick={onRestoreUi}
          title={formatTooltipWithShortcut(
            'UIを表示する',
            shortcuts.toggleFocusMode
          )}
          aria-label="UIを表示する"
          className="flex h-8 w-8 items-center justify-center rounded-md border border-white/14 bg-[#252527]/85 text-[#4f8ef7] shadow-md backdrop-blur-md transition-colors hover:bg-[#323236] hover:text-[#7db2ff]"
        >
          <Eye className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* ブラシツール・色・詳細設定クイックポップオーバー */}
      {showBrushPopover && (
        <div
          ref={brushPopoverRef}
          role="dialog"
          aria-label="ブラシツール・設定"
          className="studio-scroll focus-popover-bounds absolute top-full right-0 z-50 mt-1.5 w-72 overflow-y-auto rounded-xl border border-white/12 bg-[#252527]/96 p-3.5 shadow-2xl backdrop-blur-md"
        >
          {/* 描画ツール選択（ペン / 水彩 / 油彩 / 消しゴム / スポイト） */}
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[#e5e5e5]">
              ツール・ブラシ
            </span>
            {isActiveDrawingTool && (
              <button
                type="button"
                onClick={onResetBrushPreset}
                title="このツールの初期設定に戻す"
                className="flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] text-[#9e9e9e] transition-colors hover:bg-white/[0.08] hover:text-white"
              >
                <RotateCcw className="h-3 w-3" />
                <span>初期化</span>
              </button>
            )}
          </div>

          <div
            className="mt-2.5 grid grid-cols-5 gap-1 rounded-lg bg-[#1b1b1d] p-1"
            role="group"
            aria-label="描画ツール"
          >
            {(
              [
                {
                  id: 'pen',
                  label: 'ペン',
                  icon: <Pen className="h-3.5 w-3.5" />,
                  shortcut: shortcuts.selectPen,
                },
                {
                  id: 'watercolor',
                  label: '水彩',
                  icon: <Droplets className="h-3.5 w-3.5" />,
                  shortcut: shortcuts.selectWatercolor,
                },
                {
                  id: 'oil',
                  label: '油彩',
                  icon: <Paintbrush className="h-3.5 w-3.5" />,
                  shortcut: shortcuts.selectOil,
                },
                {
                  id: 'eraser',
                  label: '消す',
                  icon: <Eraser className="h-3.5 w-3.5" />,
                  shortcut: shortcuts.selectEraser,
                },
                {
                  id: 'eyedropper',
                  label: '抽出',
                  icon: <Pipette className="h-3.5 w-3.5" />,
                  shortcut: shortcuts.selectEyedropper,
                },
              ] as const
            ).map((item) => {
              const active = brush.tool === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onChangeBrush({ tool: item.id })}
                  title={formatTooltipWithShortcut(item.label, item.shortcut)}
                  aria-label={item.label}
                  aria-pressed={active}
                  className={`flex flex-col items-center justify-center gap-0.5 rounded-md py-1.5 text-[10px] font-medium transition-colors ${
                    active
                      ? 'bg-[#4f8ef7] text-white shadow-xs'
                      : 'text-[#b4b4b8] hover:bg-white/[0.06] hover:text-white'
                  }`}
                >
                  {item.icon}
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>

          {/* 描画色 */}
          <div className="mt-3 border-t border-white/[0.08] pt-3">
            <div className="flex items-center justify-between">
              <span className="text-xs text-[#d4d4d8]">描画色</span>
              <span className="font-mono-num text-[11px] text-[#9e9e9e]">
                {brush.color.toUpperCase()}
              </span>
            </div>
            <div className="mt-2 flex items-center justify-between gap-2">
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
                    className={`h-8 w-8 rounded-full transition-transform ${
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
                className="relative flex h-8 w-8 cursor-pointer items-center justify-center overflow-hidden rounded-full ring-1 ring-white/25 transition-transform hover:scale-105"
                style={{
                  background:
                    'conic-gradient(from 0deg, #ef4444, #f59e0b, #10b981, #3b82f6, #8b5cf6, #ef4444)',
                }}
              >
                <span
                  className="h-3.5 w-3.5 rounded-full border border-black/30"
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

          {isActiveDrawingTool ? (
            <>
              {/* ブラシサイズ */}
              <div className="mt-3 border-t border-white/[0.08] pt-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs text-[#d4d4d8]">太さ</span>
                  <div className="flex items-center gap-1">
                    <input
                      type="number"
                      min={1}
                      max={100}
                      value={brush.size}
                      onChange={(e) => handleSizeInput(e.target.value)}
                      aria-label="ブラシの太さ数値入力"
                      className="font-mono-num h-6 w-11 rounded border border-white/10 bg-[#1b1b1d] px-1 text-center text-[11px] text-[#e5e5e5] outline-none focus:border-[#4f8ef7]"
                    />
                    <span className="font-mono-num text-[11px] text-[#8e8e93]">
                      px
                    </span>
                  </div>
                </div>
                <input
                  type="range"
                  min={1}
                  max={100}
                  step={1}
                  value={brush.size}
                  onChange={(e) =>
                    onChangeBrush({ size: Number(e.target.value) })
                  }
                  aria-label="ブラシの太さスライダー"
                  className="studio-slider mt-2 w-full"
                />
                <div className="mt-2 grid grid-cols-4 gap-1">
                  {SIZE_PRESETS.map((size) => {
                    const active = brush.size === size;
                    return (
                      <button
                        key={size}
                        type="button"
                        onClick={() => onChangeBrush({ size })}
                        className={`font-mono-num rounded-md py-1 text-[11px] transition-colors ${
                          active
                            ? 'bg-[#4f8ef7] text-white'
                            : 'bg-[#1b1b1d] text-[#c4c4c8] hover:bg-white/10 hover:text-white'
                        }`}
                      >
                        {size}px
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* 不透明度 */}
              <div className="mt-3 border-t border-white/[0.08] pt-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs text-[#d4d4d8]">不透明度</span>
                  <span className="font-mono-num text-[11px] font-medium text-[#f0f0f2]">
                    {brushOpacityPercent}%
                  </span>
                </div>
                <input
                  type="range"
                  min={5}
                  max={100}
                  step={1}
                  value={brushOpacityPercent}
                  onChange={(e) =>
                    onChangeBrush({ opacity: Number(e.target.value) / 100 })
                  }
                  aria-label="ブラシの不透明度スライダー"
                  className="studio-slider mt-2 w-full"
                />
                <div className="mt-2 grid grid-cols-4 gap-1">
                  {OPACITY_PRESETS.map((pct) => {
                    const active = brushOpacityPercent === pct;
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

              {/* 手ぶれ補正 */}
              <div className="mt-3 border-t border-white/[0.08] pt-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs text-[#d4d4d8]">手ぶれ補正</span>
                  <span className="font-mono-num text-[11px] font-medium text-[#f0f0f2]">
                    {brush.stabilizer === 0
                      ? 'OFF (0)'
                      : `レベル ${brush.stabilizer}`}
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
                <div className="mt-2 grid grid-cols-4 gap-1">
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

              {/* 水彩オプション */}
              {brush.tool === 'watercolor' && (
                <div className="mt-3 border-t border-white/[0.08] pt-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs text-[#d4d4d8]">水彩の縁にじみ</span>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={brush.watercolorEdge}
                      onClick={() =>
                        onChangeBrush({ watercolorEdge: !brush.watercolorEdge })
                      }
                      className={`flex h-6 w-11 shrink-0 items-center rounded-md border px-0.5 transition-colors ${
                        brush.watercolorEdge
                          ? 'justify-end border-[#4f8ef7]/60 bg-[#4f8ef7]/25'
                          : 'justify-start border-white/12 bg-[#1b1b1d]'
                      }`}
                    >
                      <span
                        className={`h-4 w-4 rounded-[3px] transition-colors ${
                          brush.watercolorEdge ? 'bg-[#4f8ef7]' : 'bg-[#6e6e73]'
                        }`}
                      />
                    </button>
                  </div>
                </div>
              )}

              {/* 油彩オプション */}
              {brush.tool === 'oil' && (
                <div className="mt-3 space-y-2.5 border-t border-white/[0.08] pt-3">
                  <div>
                    <div className="flex items-center justify-between">
                      <span className="text-xs text-[#d4d4d8]">混色量</span>
                      <span className="font-mono-num text-[11px] font-medium text-[#f0f0f2]">
                        {brushMixPercent}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={90}
                      step={1}
                      value={brushMixPercent}
                      onChange={(e) =>
                        onChangeBrush({ mix: Number(e.target.value) / 100 })
                      }
                      aria-label="油彩の混色量スライダー"
                      className="studio-slider mt-2 w-full"
                    />
                    <div className="mt-2 grid grid-cols-4 gap-1">
                      {OIL_MIX_PRESETS.map((pct) => {
                        const active = brushMixPercent === pct;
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
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs text-[#d4d4d8]">かすれ（ドライブラシ）</span>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={brush.oilDryBrush}
                      onClick={() =>
                        onChangeBrush({ oilDryBrush: !brush.oilDryBrush })
                      }
                      className={`flex h-6 w-11 shrink-0 items-center rounded-md border px-0.5 transition-colors ${
                        brush.oilDryBrush
                          ? 'justify-end border-[#4f8ef7]/60 bg-[#4f8ef7]/25'
                          : 'justify-start border-white/12 bg-[#1b1b1d]'
                      }`}
                    >
                      <span
                        className={`h-4 w-4 rounded-[3px] transition-colors ${
                          brush.oilDryBrush ? 'bg-[#4f8ef7]' : 'bg-[#6e6e73]'
                        }`}
                      />
                    </button>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs text-[#d4d4d8]">キャンバス地テクスチャ</span>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={brush.oilCanvasTexture}
                      onClick={() =>
                        onChangeBrush({
                          oilCanvasTexture: !brush.oilCanvasTexture,
                        })
                      }
                      className={`flex h-6 w-11 shrink-0 items-center rounded-md border px-0.5 transition-colors ${
                        brush.oilCanvasTexture
                          ? 'justify-end border-[#4f8ef7]/60 bg-[#4f8ef7]/25'
                          : 'justify-start border-white/12 bg-[#1b1b1d]'
                      }`}
                    >
                      <span
                        className={`h-4 w-4 rounded-[3px] transition-colors ${
                          brush.oilCanvasTexture
                            ? 'bg-[#4f8ef7]'
                            : 'bg-[#6e6e73]'
                        }`}
                      />
                    </button>
                  </div>
                </div>
              )}

              {/* 筆圧連動＋詳細展開 */}
              <div className="mt-3 border-t border-white/[0.08] pt-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-xs text-[#d4d4d8]">
                    <Gauge className="h-3.5 w-3.5 text-[#9e9e9e]" />
                    <span>筆圧連動</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setShowPressureDetails((prev) => !prev)}
                      aria-expanded={showPressureDetails}
                      title="筆圧カーブ・最小太さ・影響先を開く"
                      className={`flex h-6 items-center gap-1 rounded-md border px-1.5 text-[11px] transition-colors ${
                        showPressureDetails
                          ? 'border-[#4f8ef7]/60 bg-[#4f8ef7]/20 text-[#7db2ff]'
                          : 'border-white/12 bg-[#1b1b1d] text-[#a0a0a6] hover:bg-white/[0.08] hover:text-white'
                      }`}
                    >
                      <SlidersHorizontal className="h-3 w-3" />
                      <span>調整</span>
                    </button>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={brush.pressureEnabled}
                      onClick={() =>
                        onChangeBrush({
                          pressureEnabled: !brush.pressureEnabled,
                        })
                      }
                      className={`flex h-6 w-11 shrink-0 items-center rounded-md border px-0.5 transition-colors ${
                        brush.pressureEnabled
                          ? 'justify-end border-[#4f8ef7]/60 bg-[#4f8ef7]/25'
                          : 'justify-start border-white/12 bg-[#1b1b1d]'
                      }`}
                    >
                      <span
                        className={`h-4 w-4 rounded-[3px] transition-colors ${
                          brush.pressureEnabled ? 'bg-[#4f8ef7]' : 'bg-[#6e6e73]'
                        }`}
                      />
                    </button>
                  </div>
                </div>

                {showPressureDetails && (
                  <div className="mt-3 rounded-lg border border-white/[0.08] bg-[#1e1e21] p-2.5">
                    <PressurePopoverContent
                      brush={brush}
                      onChangeBrush={onChangeBrush}
                      onResetPressure={onResetPressureSettings}
                      compact
                      hideMasterToggle
                    />
                  </div>
                )}
              </div>
            </>
          ) : (
            <div className="mt-3 border-t border-white/[0.08] pt-2.5 text-[11px] leading-relaxed text-[#9e9e9e]">
              資料または描画キャンバスをタップ・ドラッグして色を抽出できます。
            </div>
          )}
        </div>
      )}
    </div>
  );
};
