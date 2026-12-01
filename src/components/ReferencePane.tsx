import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ImagePlus, Replace, Trash2, Upload } from 'lucide-react';
import { CanvasSize, GridConfig, ReferenceImage, ViewConfig } from '../types/app';
import {
  createReferencePixelCanvas,
  sampleReferenceColor,
} from '../utils/canvasUtils';
import { GridOverlay } from './GridOverlay';

interface ReferencePaneProps {
  reference: ReferenceImage;
  canvasSize: CanvasSize;
  grid: GridConfig;
  view: ViewConfig;
  isEyedropperActive: boolean;
  onSelectFile: (file: File) => void;
  onClearReference: () => void;
  onPickColor: (hex: string, commit: boolean) => void;
}

export const ReferencePane: React.FC<ReferencePaneProps> = ({
  reference,
  canvasSize,
  grid,
  view,
  isEyedropperActive,
  onSelectFile,
  onClearReference,
  onPickColor,
}) => {
  const [isDragging, setIsDragging] = useState(false);
  const dragDepthRef = useRef(0);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const refStageRef = useRef<HTMLDivElement | null>(null);
  const refPixelCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const eyedropperLoupeRef = useRef<HTMLDivElement | null>(null);
  const isSamplingRef = useRef(false);
  const activePointerIdRef = useRef<number | null>(null);
  const activePointerTypeRef = useRef<string | null>(null);
  const lastSampledHexRef = useRef<string | null>(null);

  // 資料画像読み込み時にピクセル参照用オフスクリーンCanvasを1回だけ生成
  useEffect(() => {
    let cancelled = false;

    if (!reference.url) {
      refPixelCanvasRef.current = null;
      return;
    }

    createReferencePixelCanvas(reference.url)
      .then((canvas) => {
        if (!cancelled) {
          refPixelCanvasRef.current = canvas;
        }
      })
      .catch(() => {
        if (!cancelled) {
          refPixelCanvasRef.current = null;
        }
      });

    return () => {
      cancelled = true;
    };
  }, [reference.url]);

  const updateEyedropperLoupe = useCallback(
    (clientX: number, clientY: number, hex: string | null, visible: boolean) => {
      const loupe = eyedropperLoupeRef.current;
      const stage = refStageRef.current;
      if (!loupe || !stage) return;

      if (!visible || !hex) {
        loupe.style.opacity = '0';
        return;
      }

      const rect = stage.getBoundingClientRect();
      const relX = Math.max(48, Math.min(rect.width - 48, clientX - rect.left));
      const rawRelY = clientY - rect.top;
      const offsetY = rawRelY > 56 ? rawRelY - 46 : rawRelY + 26;

      loupe.style.opacity = '1';
      loupe.style.transform = `translate3d(${relX}px, ${offsetY}px, 0) translate(-50%, -50%)`;

      const swatch = loupe.querySelector<HTMLElement>('[data-loupe-swatch]');
      const label = loupe.querySelector<HTMLElement>('[data-loupe-hex]');
      if (swatch) swatch.style.backgroundColor = hex;
      if (label) label.textContent = hex.toUpperCase();
    },
    []
  );

  const sampleAtClientPoint = useCallback(
    (clientX: number, clientY: number, commit: boolean) => {
      const stage = refStageRef.current;
      const refCanvas = refPixelCanvasRef.current;
      if (!stage || !refCanvas) return null;

      const rect = stage.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return null;

      const rawX = ((clientX - rect.left) / rect.width) * refCanvas.width;
      const y = ((clientY - rect.top) / rect.height) * refCanvas.height;
      const x = view.isFlippedH ? refCanvas.width - rawX : rawX;

      const hex = sampleReferenceColor(refCanvas, x, y, view.isGrayscale);
      if (!hex) return null;

      lastSampledHexRef.current = hex;
      updateEyedropperLoupe(clientX, clientY, hex, !commit);
      onPickColor(hex, commit);
      return hex;
    },
    [onPickColor, updateEyedropperLoupe, view.isFlippedH, view.isGrayscale]
  );

  const finalizeReferenceSampling = useCallback(
    (commitPoint?: { clientX: number; clientY: number }) => {
      if (!isSamplingRef.current) return;

      const pointerId = activePointerIdRef.current;
      const fallbackHex = lastSampledHexRef.current;

      isSamplingRef.current = false;
      activePointerIdRef.current = null;
      activePointerTypeRef.current = null;
      lastSampledHexRef.current = null;

      const committed = commitPoint
        ? sampleAtClientPoint(commitPoint.clientX, commitPoint.clientY, true)
        : null;
      if (!committed && fallbackHex) {
        onPickColor(fallbackHex, true);
      }
      updateEyedropperLoupe(0, 0, null, false);

      const stage = refStageRef.current;
      if (stage && pointerId !== null) {
        try {
          if (stage.hasPointerCapture(pointerId)) {
            stage.releasePointerCapture(pointerId);
          }
        } catch {
          // ignore
        }
      }
    },
    [onPickColor, sampleAtClientPoint, updateEyedropperLoupe]
  );

  const finalizeReferenceSamplingRef = useRef(finalizeReferenceSampling);
  finalizeReferenceSamplingRef.current = finalizeReferenceSampling;

  useEffect(() => {
    const handleWindowPointerEnd = (e: PointerEvent) => {
      if (!isSamplingRef.current) return;
      if (
        activePointerIdRef.current !== null &&
        e.pointerId !== activePointerIdRef.current &&
        activePointerTypeRef.current !== e.pointerType
      ) {
        return;
      }
      finalizeReferenceSamplingRef.current({
        clientX: e.clientX,
        clientY: e.clientY,
      });
    };

    const handleWindowBlur = () => {
      if (!isSamplingRef.current) return;
      finalizeReferenceSamplingRef.current();
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden' && isSamplingRef.current) {
        finalizeReferenceSamplingRef.current();
      }
    };

    window.addEventListener('pointerup', handleWindowPointerEnd);
    window.addEventListener('pointercancel', handleWindowPointerEnd);
    window.addEventListener('blur', handleWindowBlur);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      window.removeEventListener('pointerup', handleWindowPointerEnd);
      window.removeEventListener('pointercancel', handleWindowPointerEnd);
      window.removeEventListener('blur', handleWindowBlur);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      if (isSamplingRef.current) {
        finalizeReferenceSamplingRef.current();
      }
    };
  }, []);

  const handleStagePointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (!isEyedropperActive || !reference.url) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      if (e.pointerType === 'pen' && e.button === 2) return;
      if (isSamplingRef.current) {
        if (activePointerTypeRef.current === 'pen' && e.pointerType === 'touch') {
          return;
        }
        finalizeReferenceSampling();
      }

      e.preventDefault();
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // ignore
      }

      isSamplingRef.current = true;
      activePointerIdRef.current = e.pointerId;
      activePointerTypeRef.current = e.pointerType;
      lastSampledHexRef.current = null;
      sampleAtClientPoint(e.clientX, e.clientY, false);
    },
    [
      finalizeReferenceSampling,
      isEyedropperActive,
      reference.url,
      sampleAtClientPoint,
    ]
  );

  const handleStagePointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (
        isSamplingRef.current &&
        e.pointerType !== 'touch' &&
        e.buttons === 0 &&
        (activePointerIdRef.current === e.pointerId ||
          activePointerTypeRef.current === e.pointerType)
      ) {
        finalizeReferenceSampling();
        return;
      }
      if (!isSamplingRef.current || activePointerIdRef.current !== e.pointerId) {
        return;
      }
      e.preventDefault();
      sampleAtClientPoint(e.clientX, e.clientY, false);
    },
    [finalizeReferenceSampling, sampleAtClientPoint]
  );

  const handleStagePointerUp = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (!isSamplingRef.current || activePointerIdRef.current !== e.pointerId) {
        return;
      }
      finalizeReferenceSampling({ clientX: e.clientX, clientY: e.clientY });
    },
    [finalizeReferenceSampling]
  );

  const handleStageLostPointerCapture = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (!isSamplingRef.current) return;
      if (
        activePointerIdRef.current !== null &&
        activePointerIdRef.current !== e.pointerId
      ) {
        return;
      }
      finalizeReferenceSampling();
    },
    [finalizeReferenceSampling]
  );

  const openFilePicker = useCallback(() => {
    fileInputRef.current?.click();
  }, []);

  const handleFileChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      if (file && file.type.startsWith('image/')) {
        onSelectFile(file);
      }
      e.target.value = '';
    },
    [onSelectFile]
  );

  const handleDragEnter = useCallback((e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    dragDepthRef.current += 1;
    setIsDragging(true);
  }, []);

  const handleDragOver = useCallback((e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = 'copy';
  }, []);

  const handleDragLeave = useCallback((e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) {
      setIsDragging(false);
    }
  }, []);

  const handleDrop = useCallback(
    (e: React.DragEvent<HTMLDivElement>) => {
      e.preventDefault();
      e.stopPropagation();
      dragDepthRef.current = 0;
      setIsDragging(false);

      const file = Array.from(e.dataTransfer.files).find((f) =>
        f.type.startsWith('image/')
      );
      if (file) {
        onSelectFile(file);
      }
    },
    [onSelectFile]
  );

  const canSampleReference = Boolean(isEyedropperActive && reference.url);
  const isCompactStage = view.zoom < 0.6;

  const stageStyle = {
    '--canvas-ratio': String(canvasSize.aspectRatio),
    '--canvas-zoom': String(view.zoom),
    aspectRatio: `${canvasSize.width} / ${canvasSize.height}`,
    touchAction: canSampleReference ? 'none' : undefined,
  } as React.CSSProperties;

  return (
    <section
      aria-label="資料表示エリア"
      onDragEnter={handleDragEnter}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      className="relative flex h-full w-full min-h-0 min-w-0 items-center justify-center overflow-hidden p-3 sm:p-4"
    >
      <input
        ref={fileInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif,image/avif,image/*"
        onChange={handleFileChange}
        className="hidden"
      />

      <div className="stage-container">
        <div
          ref={refStageRef}
          style={stageStyle}
          onPointerDown={handleStagePointerDown}
          onPointerMove={handleStagePointerMove}
          onPointerUp={handleStagePointerUp}
          onPointerCancel={handleStagePointerUp}
          onLostPointerCapture={handleStageLostPointerCapture}
          onContextMenu={
            canSampleReference ? (e) => e.preventDefault() : undefined
          }
          className={`stage-frame group overflow-hidden rounded-[3px] transition-shadow duration-150 ${
            canSampleReference ? 'touch-none cursor-crosshair' : ''
          } ${
            isDragging
              ? 'ring-2 ring-[#4f8ef7] ring-offset-2 ring-offset-[#1e1e1e]'
              : reference.url
                ? 'bg-[#141416] shadow-[0_12px_36px_rgba(0,0,0,0.45)] ring-1 ring-white/[0.08]'
                : 'border border-dashed border-white/18 bg-[#242426]'
          }`}
        >
          {reference.url ? (
            <>
              {/* 同期変換ラッパー（左右反転・グレースケール） */}
              <div
                className="pointer-events-none relative h-full w-full"
                style={{
                  transform: view.isFlippedH ? 'scaleX(-1)' : undefined,
                  transformOrigin: 'center',
                  filter: view.isGrayscale ? 'grayscale(100%)' : undefined,
                }}
              >
                <img
                  src={reference.url}
                  alt="模写資料画像"
                  referrerPolicy="no-referrer"
                  draggable={false}
                  className="pointer-events-none block h-full w-full object-contain"
                />
              </div>

              {/* グレースケール表示中もグリッドカラーを維持するためフィルタ外へ配置 */}
              <GridOverlay
                visible={grid.visible}
                rows={grid.rows}
                cols={grid.cols}
                variant="reference"
                color={grid.referenceStyle.color}
                opacity={grid.referenceStyle.opacity}
              />

              {/* スポイト抽出色プレビュー（ドラッグ中リアルタイム表示） */}
              <div
                ref={eyedropperLoupeRef}
                aria-hidden="true"
                style={{ opacity: 0 }}
                className="pointer-events-none absolute top-0 left-0 z-40 flex items-center gap-2 rounded-lg border border-white/18 bg-[#1e1e20]/94 px-2.5 py-1.5 shadow-xl backdrop-blur-md transition-opacity duration-75"
              >
                <span
                  data-loupe-swatch=""
                  className="h-4 w-4 shrink-0 rounded-full border border-white/30"
                />
                <span
                  data-loupe-hex=""
                  className="font-mono-num text-[11px] font-medium text-[#f0f0f2]"
                />
              </div>

              {/* ホバーまたはUI表示時の控えめな資料操作アクション */}
              {!view.isUiHidden && (
                <div
                  onPointerDown={(e) => e.stopPropagation()}
                  className="absolute top-2 left-2 z-30 flex items-center gap-1.5 opacity-85 transition-opacity duration-150 sm:opacity-0 sm:group-hover:opacity-100 sm:focus-within:opacity-100"
                >
                  <button
                    type="button"
                    onClick={openFilePicker}
                    title="別の資料画像を選択"
                    aria-label="別の資料画像を選択"
                    className={`flex h-8 items-center justify-center gap-1.5 rounded-md border border-white/14 bg-[#1e1e1e]/85 text-xs font-medium text-[#e5e5e5] backdrop-blur-md transition-colors hover:bg-[#2a2a2e] whitespace-nowrap ${
                      isCompactStage ? 'w-8 px-0' : 'px-2.5'
                    }`}
                  >
                    <Replace className="h-3.5 w-3.5" />
                    {!isCompactStage && <span>資料を変更</span>}
                  </button>
                  <button
                    type="button"
                    onClick={onClearReference}
                    title="資料画像をクリア"
                    aria-label="資料画像をクリア"
                    className="flex h-8 w-8 items-center justify-center rounded-md border border-white/14 bg-[#1e1e1e]/85 text-[#c4c4c8] backdrop-blur-md transition-colors hover:bg-red-500/20 hover:text-red-300"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}
            </>
          ) : (
            /* 資料未読み込み時のドロップ案内 + グリッドプレビュー */
            <div
              className={`relative flex h-full w-full flex-col items-center justify-center overflow-hidden text-center ${
                isCompactStage ? 'p-2' : 'p-6'
              }`}
            >
              <GridOverlay
                visible={grid.visible}
                rows={grid.rows}
                cols={grid.cols}
                variant="reference"
                color={grid.referenceStyle.color}
                opacity={grid.referenceStyle.opacity}
              />

              {isCompactStage ? (
                <div className="relative z-10 flex flex-col items-center gap-2">
                  <button
                    type="button"
                    onClick={openFilePicker}
                    title="資料画像を選択（ドラッグ＆ドロップ・Ctrl/Cmd+Vにも対応）"
                    className="flex h-9 items-center gap-1.5 rounded-lg border border-white/14 bg-[#2e2e32] px-3 text-[11px] font-medium text-[#f0f0f2] transition-colors hover:bg-[#3a3a40] whitespace-nowrap"
                  >
                    {isDragging ? (
                      <Upload className="h-3.5 w-3.5 text-[#4f8ef7]" />
                    ) : (
                      <ImagePlus className="h-3.5 w-3.5 text-[#4f8ef7]" />
                    )}
                    <span>{isDragging ? 'ドロップ' : '資料を選択'}</span>
                  </button>
                </div>
              ) : (
                <div className="relative z-10 flex max-w-xs flex-col items-center">
                  <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-white/10 bg-[#2c2c30] text-[#b4b4b8]">
                    {isDragging ? (
                      <Upload className="h-5 w-5 text-[#4f8ef7]" />
                    ) : (
                      <ImagePlus className="h-5 w-5" />
                    )}
                  </div>

                  <p className="mt-4 text-sm font-medium text-[#e5e5e5]">
                    {isDragging
                      ? 'ここに画像をドロップ'
                      : '資料画像をドロップ'}
                  </p>

                  <p className="mt-1.5 text-xs leading-relaxed text-[#9e9e9e]">
                    PNG / JPEG / WebP をドラッグ＆ドロップ、または{' '}
                    <span className="font-mono-num text-[#c8c8cc]">
                      Ctrl/Cmd + V
                    </span>{' '}
                    で貼り付け
                  </p>

                  <button
                    type="button"
                    onClick={openFilePicker}
                    className="mt-4 flex h-10 items-center gap-2 rounded-lg border border-white/14 bg-[#2e2e32] px-4 text-xs font-medium text-[#f0f0f2] transition-colors hover:bg-[#3a3a40] whitespace-nowrap"
                  >
                    <Upload className="h-3.5 w-3.5 text-[#4f8ef7]" />
                    <span>ファイルを選択</span>
                  </button>
                </div>
              )}
            </div>
          )}

          {/* ドラッグ中のオーバーレイ案内 */}
          {isDragging && reference.url && (
            <div className="pointer-events-none absolute inset-0 z-40 flex items-center justify-center bg-[#1e1e1e]/75 backdrop-blur-[2px]">
              <div className="flex items-center gap-2 rounded-lg border border-[#4f8ef7]/50 bg-[#252528] px-4 py-2.5 text-xs font-medium text-[#e5e5e5] shadow-lg">
                <Upload className="h-4 w-4 text-[#4f8ef7]" />
                <span>ドロップして資料画像を読み込み</span>
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
};
