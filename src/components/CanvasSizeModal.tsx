import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  Image as ImageIcon,
  Link2,
  Scaling,
  Unlink2,
  X,
} from 'lucide-react';
import { CanvasResizeMode, CanvasSize, ReferenceImage } from '../types/app';
import {
  clampCanvasDimension,
  MAX_CANVAS_SIDE,
  MIN_CANVAS_SIDE,
  normalizeCanvasSize,
} from '../utils/canvasUtils';

interface CanvasSizeModalProps {
  open: boolean;
  currentSize: CanvasSize;
  reference: ReferenceImage;
  hasDrawing: boolean;
  onApply: (
    nextWidth: number,
    nextHeight: number,
    mode: CanvasResizeMode
  ) => void;
  onClose: () => void;
}

interface SizePreset {
  label: string;
  width: number;
  height: number;
}

const SIZE_PRESETS: SizePreset[] = [
  { label: '正方形', width: 1200, height: 1200 },
  { label: '4:3', width: 1200, height: 900 },
  { label: '16:9', width: 1600, height: 900 },
  { label: 'A4 縦', width: 1414, height: 2000 },
  { label: 'A4 横', width: 2000, height: 1414 },
];

const RESIZE_MODE_OPTIONS: {
  id: CanvasResizeMode;
  title: string;
  description: string;
  danger?: boolean;
}[] = [
  {
    id: 'crop',
    title: '描画サイズを維持（余白を増減）',
    description: '線の大きさを変えず、中央基準でキャンバスを拡張・切り抜きします',
  },
  {
    id: 'fit',
    title: '描画全体をフィット（拡大縮小）',
    description: '描いた絵全体を新しいサイズへ縦横比維持で収めます',
  },
  {
    id: 'clear',
    title: '白紙にしてサイズ変更',
    description: 'すべての描画レイヤーを消去して新しいサイズにします',
    danger: true,
  },
];

function parseStrictInt(raw: string): number | null {
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const num = Number.parseInt(trimmed, 10);
  return Number.isFinite(num) ? num : null;
}

export const CanvasSizeModal: React.FC<CanvasSizeModalProps> = ({
  open,
  currentSize,
  reference,
  hasDrawing,
  onApply,
  onClose,
}) => {
  const [widthInput, setWidthInput] = useState(String(currentSize.width));
  const [heightInput, setHeightInput] = useState(String(currentSize.height));
  const [lockAspect, setLockAspect] = useState(false);
  const [lockedRatio, setLockedRatio] = useState(
    currentSize.width / Math.max(1, currentSize.height)
  );
  const [resizeMode, setResizeMode] = useState<CanvasResizeMode>('crop');

  useEffect(() => {
    if (!open) return;
    setWidthInput(String(currentSize.width));
    setHeightInput(String(currentSize.height));
    setLockAspect(false);
    setLockedRatio(currentSize.width / Math.max(1, currentSize.height));
    setResizeMode('crop');
  }, [open, currentSize.width, currentSize.height]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const parsedWidth = parseStrictInt(widthInput);
  const parsedHeight = parseStrictInt(heightInput);

  const isWidthValid =
    parsedWidth !== null &&
    parsedWidth >= MIN_CANVAS_SIDE &&
    parsedWidth <= MAX_CANVAS_SIDE;
  const isHeightValid =
    parsedHeight !== null &&
    parsedHeight >= MIN_CANVAS_SIDE &&
    parsedHeight <= MAX_CANVAS_SIDE;
  const isValid = isWidthValid && isHeightValid;

  const isUnchanged =
    isValid &&
    parsedWidth === currentSize.width &&
    parsedHeight === currentSize.height;

  const previewWidth = isWidthValid ? parsedWidth : currentSize.width;
  const previewHeight = isHeightValid ? parsedHeight : currentSize.height;
  const previewScale = Math.min(44 / previewWidth, 36 / previewHeight);
  const previewBoxW = Math.max(10, Math.round(previewWidth * previewScale));
  const previewBoxH = Math.max(10, Math.round(previewHeight * previewScale));

  const referencePresetSize =
    reference.url && reference.naturalWidth > 0 && reference.naturalHeight > 0
      ? normalizeCanvasSize(reference.naturalWidth, reference.naturalHeight)
      : null;

  const handleWidthChange = (raw: string) => {
    setWidthInput(raw);
    if (!lockAspect) return;
    const nextW = parseStrictInt(raw);
    if (nextW !== null && nextW > 0) {
      const nextH = clampCanvasDimension(nextW / lockedRatio);
      setHeightInput(String(nextH));
    }
  };

  const handleHeightChange = (raw: string) => {
    setHeightInput(raw);
    if (!lockAspect) return;
    const nextH = parseStrictInt(raw);
    if (nextH !== null && nextH > 0) {
      const nextW = clampCanvasDimension(nextH * lockedRatio);
      setWidthInput(String(nextW));
    }
  };

  const handleToggleLockAspect = () => {
    setLockAspect((prev) => {
      if (!prev) {
        const w = parsedWidth && parsedWidth > 0 ? parsedWidth : currentSize.width;
        const h =
          parsedHeight && parsedHeight > 0 ? parsedHeight : currentSize.height;
        setLockedRatio(w / h);
      }
      return !prev;
    });
  };

  const handleSwapDimensions = () => {
    setWidthInput(heightInput);
    setHeightInput(widthInput);
    setLockedRatio((prev) => (prev > 0 ? 1 / prev : 1));
  };

  const handleSelectPreset = (width: number, height: number) => {
    const safeW = clampCanvasDimension(width);
    const safeH = clampCanvasDimension(height);
    setWidthInput(String(safeW));
    setHeightInput(String(safeH));
    setLockedRatio(safeW / safeH);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!isValid || isUnchanged) return;
    onApply(parsedWidth, parsedHeight, hasDrawing ? resizeMode : 'clear');
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="canvas-size-dialog-title"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <form
        onSubmit={handleSubmit}
        className="studio-scroll max-h-[calc(100dvh-32px)] w-full max-w-md overflow-y-auto rounded-xl border border-white/12 bg-[#252527] p-6 text-[#e5e5e5] shadow-2xl"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <Scaling className="h-4 w-4 shrink-0 text-[#4f8ef7]" />
              <h2
                id="canvas-size-dialog-title"
                className="text-sm font-semibold text-[#f0f0f2]"
              >
                キャンバスサイズの変更
              </h2>
            </div>
            <p className="mt-1 text-xs text-[#9e9e9e]">
              現在{' '}
              <span className="font-mono-num text-[#c8c8cc]">
                {currentSize.width} × {currentSize.height} px
              </span>
              <span aria-hidden="true" className="mx-1.5">
                ·
              </span>
              指定範囲{' '}
              <span className="font-mono-num">
                {MIN_CANVAS_SIDE}〜{MAX_CANVAS_SIDE} px
              </span>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="閉じる"
            className="flex h-8 w-8 items-center justify-center rounded-md text-[#9e9e9e] transition-colors hover:bg-white/10 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* 幅・高さ入力 ＋ 比率ロック・縦横入替 */}
        <div className="mt-5 grid grid-cols-[1fr_auto_1fr] items-end gap-2">
          <div>
            <label
              htmlFor="canvas-width-input"
              className="block text-[11px] font-medium text-[#b4b4b8]"
            >
              幅 (px)
            </label>
            <input
              id="canvas-width-input"
              type="number"
              inputMode="numeric"
              min={MIN_CANVAS_SIDE}
              max={MAX_CANVAS_SIDE}
              step={1}
              value={widthInput}
              onChange={(e) => handleWidthChange(e.target.value)}
              className={`font-mono-num mt-1.5 h-10 w-full rounded-lg border bg-[#1b1b1d] px-3 text-sm text-[#f0f0f2] outline-none transition-colors ${
                isWidthValid
                  ? 'border-white/12 focus:border-[#4f8ef7]'
                  : 'border-red-400/70 focus:border-red-400'
              }`}
            />
          </div>

          <div className="flex items-center gap-1 pb-0.5">
            <button
              type="button"
              onClick={handleToggleLockAspect}
              aria-pressed={lockAspect}
              title={
                lockAspect
                  ? '縦横比固定: ON（クリックで解除）'
                  : '縦横比を固定する'
              }
              aria-label="縦横比の固定切替"
              className={`flex h-9 w-9 items-center justify-center rounded-lg border transition-colors ${
                lockAspect
                  ? 'border-[#4f8ef7]/60 bg-[#4f8ef7]/20 text-[#7db2ff]'
                  : 'border-white/10 bg-[#1b1b1d] text-[#9e9e9e] hover:bg-white/[0.08] hover:text-white'
              }`}
            >
              {lockAspect ? (
                <Link2 className="h-4 w-4" />
              ) : (
                <Unlink2 className="h-4 w-4" />
              )}
            </button>
            <button
              type="button"
              onClick={handleSwapDimensions}
              title="幅と高さを入れ替える"
              aria-label="幅と高さを入れ替える"
              className="flex h-9 w-9 items-center justify-center rounded-lg border border-white/10 bg-[#1b1b1d] text-[#9e9e9e] transition-colors hover:bg-white/[0.08] hover:text-white"
            >
              <ArrowLeftRight className="h-4 w-4" />
            </button>
          </div>

          <div>
            <label
              htmlFor="canvas-height-input"
              className="block text-[11px] font-medium text-[#b4b4b8]"
            >
              高さ (px)
            </label>
            <input
              id="canvas-height-input"
              type="number"
              inputMode="numeric"
              min={MIN_CANVAS_SIDE}
              max={MAX_CANVAS_SIDE}
              step={1}
              value={heightInput}
              onChange={(e) => handleHeightChange(e.target.value)}
              className={`font-mono-num mt-1.5 h-10 w-full rounded-lg border bg-[#1b1b1d] px-3 text-sm text-[#f0f0f2] outline-none transition-colors ${
                isHeightValid
                  ? 'border-white/12 focus:border-[#4f8ef7]'
                  : 'border-red-400/70 focus:border-red-400'
              }`}
            />
          </div>
        </div>

        {!isValid && (
          <p className="mt-2 text-[11px] text-red-300">
            幅・高さはそれぞれ {MIN_CANVAS_SIDE} 〜 {MAX_CANVAS_SIDE} px
            の整数で指定してください。
          </p>
        )}

        {/* 変更前後プレビュー */}
        <div className="mt-3.5 flex items-center justify-between gap-3 rounded-lg border border-white/[0.08] bg-[#1e1e1e] px-3.5 py-2.5">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-12 shrink-0 items-center justify-center rounded bg-[#141416]">
              <div
                style={{ width: `${previewBoxW}px`, height: `${previewBoxH}px` }}
                className="rounded-[2px] border border-[#4f8ef7]/80 bg-white/90 transition-all duration-150"
              />
            </div>
            <div className="text-xs">
              <div className="text-[#9e9e9e]">変更後の解像度</div>
              <div className="font-mono-num mt-0.5 text-[#f0f0f2]">
                {isValid
                  ? `${parsedWidth} × ${parsedHeight} px`
                  : '—'}
              </div>
            </div>
          </div>
          <div className="font-mono-num text-right text-[11px] text-[#9e9e9e]">
            {previewWidth > previewHeight
              ? '横長'
              : previewWidth < previewHeight
                ? '縦長'
                : '正方形'}
          </div>
        </div>

        {/* プリセット */}
        <div className="mt-4">
          <div className="text-[11px] font-medium text-[#b4b4b8]">プリセット</div>
          <div className="mt-2 grid grid-cols-3 gap-1.5">
            {SIZE_PRESETS.map((preset) => {
              const active =
                isValid &&
                parsedWidth === preset.width &&
                parsedHeight === preset.height;
              return (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => handleSelectPreset(preset.width, preset.height)}
                  className={`flex flex-col items-start rounded-lg border px-2.5 py-2 text-left transition-colors ${
                    active
                      ? 'border-[#4f8ef7]/60 bg-[#4f8ef7]/18 text-[#e5e5e5]'
                      : 'border-white/[0.08] bg-[#1b1b1d] text-[#c8c8cc] hover:bg-white/[0.08] hover:text-white'
                  }`}
                >
                  <span className="text-xs font-medium whitespace-nowrap">
                    {preset.label}
                  </span>
                  <span className="font-mono-num mt-0.5 text-[10px] text-[#9e9e9e]">
                    {preset.width}×{preset.height}
                  </span>
                </button>
              );
            })}

            {referencePresetSize && (
              <button
                type="button"
                onClick={() =>
                  handleSelectPreset(
                    referencePresetSize.width,
                    referencePresetSize.height
                  )
                }
                className={`flex flex-col items-start rounded-lg border px-2.5 py-2 text-left transition-colors ${
                  isValid &&
                  parsedWidth === referencePresetSize.width &&
                  parsedHeight === referencePresetSize.height
                    ? 'border-[#4f8ef7]/60 bg-[#4f8ef7]/18 text-[#e5e5e5]'
                    : 'border-white/[0.08] bg-[#1b1b1d] text-[#c8c8cc] hover:bg-white/[0.08] hover:text-white'
                }`}
              >
                <span className="flex items-center gap-1 text-xs font-medium whitespace-nowrap">
                  <ImageIcon className="h-3 w-3 shrink-0 text-[#4f8ef7]" />
                  <span>資料に合わせる</span>
                </span>
                <span className="font-mono-num mt-0.5 text-[10px] text-[#9e9e9e]">
                  {referencePresetSize.width}×{referencePresetSize.height}
                </span>
              </button>
            )}
          </div>
        </div>

        {/* 既存描画があるときの処理方法（3択） */}
        {hasDrawing && (
          <div className="mt-5 border-t border-white/[0.08] pt-4">
            <div className="text-[11px] font-medium text-[#b4b4b8]">
              描画中のデータの扱い
            </div>
            <div
              role="radiogroup"
              aria-label="描画中のデータの扱い"
              className="mt-2 flex flex-col gap-1.5"
            >
              {RESIZE_MODE_OPTIONS.map((option) => {
                const selected = resizeMode === option.id;
                return (
                  <button
                    key={option.id}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    onClick={() => setResizeMode(option.id)}
                    className={`flex items-start gap-2.5 rounded-lg border px-3 py-2.5 text-left transition-colors ${
                      selected
                        ? option.danger
                          ? 'border-red-400/50 bg-red-500/14 text-red-100'
                          : 'border-[#4f8ef7]/60 bg-[#4f8ef7]/15 text-[#f0f0f2]'
                        : 'border-white/[0.08] bg-[#1b1b1d] text-[#c8c8cc] hover:bg-white/[0.06]'
                    }`}
                  >
                    <span
                      aria-hidden="true"
                      className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border ${
                        selected
                          ? option.danger
                            ? 'border-red-400 bg-red-400/20'
                            : 'border-[#4f8ef7] bg-[#4f8ef7]/20'
                          : 'border-white/25'
                      }`}
                    >
                      {selected && (
                        <span
                          className={`h-2 w-2 rounded-full ${
                            option.danger ? 'bg-red-300' : 'bg-[#4f8ef7]'
                          }`}
                        />
                      )}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-xs font-medium">
                        {option.title}
                      </span>
                      <span className="mt-0.5 block text-[11px] leading-relaxed text-[#9e9e9e]">
                        {option.description}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="mt-2.5 flex items-start gap-2 text-[11px] leading-relaxed text-amber-300/90">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>
                サイズを変更すると「元に戻す / やり直す」の履歴はリセットされます。
              </span>
            </div>
          </div>
        )}

        {/* アクションボタン */}
        <div className="mt-5 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="h-9 rounded-lg border border-white/10 bg-transparent px-4 text-xs font-medium text-[#b4b4b8] transition-colors hover:bg-white/[0.06] hover:text-white whitespace-nowrap"
          >
            キャンセル
          </button>
          <button
            type="submit"
            disabled={!isValid || isUnchanged}
            className={`h-9 rounded-lg px-4 text-xs font-medium text-white transition-colors whitespace-nowrap disabled:cursor-not-allowed disabled:opacity-40 ${
              hasDrawing && resizeMode === 'clear'
                ? 'bg-red-500/85 hover:bg-red-500'
                : 'bg-[#4f8ef7] hover:bg-[#3b7de8]'
            }`}
          >
            サイズを適用
          </button>
        </div>
      </form>
    </div>
  );
};
