import React, {
  MutableRefObject,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { EyeOff, FlipHorizontal2, RotateCcw, RotateCw } from 'lucide-react';
import {
  BrushConfig,
  CanvasRefs,
  CanvasSize,
  GridConfig,
  HistoryEntry,
  LayerMeta,
  ViewConfig,
} from '../types/app';
import { useCanvasDrawing } from '../hooks/useCanvasDrawing';
import { useShortcutConfig } from '../hooks/useShortcutConfig';
import { formatTooltipWithShortcut } from '../utils/shortcuts';
import { GridOverlay } from './GridOverlay';

const ROTATION_PRESETS = [-90, -45, 0, 45, 90];

interface LayerCanvasProps {
  layer: LayerMeta;
  canvasSize: CanvasSize;
  canvasRefs: MutableRefObject<CanvasRefs>;
}

const LayerCanvas: React.FC<LayerCanvasProps> = React.memo(
  ({ layer, canvasSize, canvasRefs }) => {
    const localRef = useRef<HTMLCanvasElement | null>(null);

    useLayoutEffect(() => {
      const el = localRef.current;
      if (!el) return;
      canvasRefs.current.layerCanvases.set(layer.id, el);
      return () => {
        if (canvasRefs.current.layerCanvases.get(layer.id) === el) {
          canvasRefs.current.layerCanvases.delete(layer.id);
        }
      };
    }, [canvasRefs, layer.id]);

    return (
      <canvas
        ref={localRef}
        width={canvasSize.width}
        height={canvasSize.height}
        data-layer-id={layer.id}
        style={{ opacity: layer.visible ? layer.opacity : 0 }}
        className="pointer-events-none absolute inset-0 h-full w-full"
      />
    );
  }
);

LayerCanvas.displayName = 'LayerCanvas';

interface DrawingPaneProps {
  canvasSize: CanvasSize;
  layers: LayerMeta[];
  activeLayerId: string;
  brush: BrushConfig;
  grid: GridConfig;
  view: ViewConfig;
  canvasRefs: MutableRefObject<CanvasRefs>;
  onStrokeComplete: (entry: HistoryEntry) => void;
  onPickColor: (hex: string, commit: boolean) => void;
  onToggleDrawingFlipH: () => void;
  onRotateDrawingStep: (deltaDeg: number) => void;
  onChangeDrawingRotation: (deg: number) => void;
  onResetDrawingRotation: () => void;
}

export const DrawingPane: React.FC<DrawingPaneProps> = ({
  canvasSize,
  layers,
  activeLayerId,
  brush,
  grid,
  view,
  canvasRefs,
  onStrokeComplete,
  onPickColor,
  onToggleDrawingFlipH,
  onRotateDrawingStep,
  onChangeDrawingRotation,
  onResetDrawingRotation,
}) => {
  const overlayContainerRef = useRef<HTMLElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const strokeBufferCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const cursorRingRef = useRef<HTMLDivElement | null>(null);
  const eyedropperLoupeRef = useRef<HTMLDivElement | null>(null);
  const rotationPopoverRef = useRef<HTMLDivElement | null>(null);
  const rotationTriggerRef = useRef<HTMLButtonElement | null>(null);

  const [hiddenNotice, setHiddenNotice] = useState(false);
  const [showRotationPopover, setShowRotationPopover] = useState(false);
  const noticeTimerRef = useRef<number | null>(null);
  const shortcuts = useShortcutConfig();

  const activeLayer = layers.find((l) => l.id === activeLayerId);
  const isActiveLayerVisible = Boolean(activeLayer?.visible);
  const activeLayerOpacity = activeLayer?.opacity ?? 1;

  // 全体同期反転と描画側独立反転のXORで描画キャンバスの実反転状態を算出
  const effectiveFlippedH = view.isFlippedH !== view.isDrawingFlippedH;
  const rotationDeg = view.drawingRotation;
  const isRotated = rotationDeg !== 0;

  const handleHiddenLayerDrawAttempt = () => {
    setHiddenNotice(true);
    if (noticeTimerRef.current !== null) {
      window.clearTimeout(noticeTimerRef.current);
    }
    noticeTimerRef.current = window.setTimeout(() => {
      setHiddenNotice(false);
      noticeTimerRef.current = null;
    }, 1800);
  };

  useEffect(() => {
    return () => {
      if (noticeTimerRef.current !== null) {
        window.clearTimeout(noticeTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (view.isUiHidden && showRotationPopover) {
      setShowRotationPopover(false);
    }
  }, [showRotationPopover, view.isUiHidden]);

  useEffect(() => {
    if (!showRotationPopover) return;
    const handleOutsideClick = (e: PointerEvent) => {
      const target = e.target as Node;
      if (
        rotationPopoverRef.current &&
        !rotationPopoverRef.current.contains(target) &&
        rotationTriggerRef.current &&
        !rotationTriggerRef.current.contains(target)
      ) {
        setShowRotationPopover(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setShowRotationPopover(false);
      }
    };
    window.addEventListener('pointerdown', handleOutsideClick);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('pointerdown', handleOutsideClick);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [showRotationPopover]);

  const {
    handlePointerDown,
    handlePointerMove,
    handlePointerUp,
    handlePointerCancel,
    handleLostPointerCapture,
    handlePointerLeave,
  } = useCanvasDrawing({
    canvasRefs,
    strokeBufferCanvasRef,
    stageRef,
    overlayContainerRef,
    cursorRingRef,
    eyedropperLoupeRef,
    canvasSize,
    layers,
    activeLayerId,
    activeLayerOpacity,
    isActiveLayerVisible,
    brush,
    isFlippedH: effectiveFlippedH,
    rotationDeg,
    isGrayscale: view.isGrayscale,
    onStrokeComplete,
    onPickColor,
    onHiddenLayerDrawAttempt: handleHiddenLayerDrawAttempt,
  });

  const stageStyle = {
    '--canvas-ratio': String(canvasSize.aspectRatio),
    '--canvas-zoom': String(view.zoom),
    aspectRatio: `${canvasSize.width} / ${canvasSize.height}`,
    touchAction: 'none',
    transform: isRotated ? `rotate(${rotationDeg}deg)` : undefined,
    transformOrigin: 'center',
  } as React.CSSProperties;

  const formattedAngle = `${rotationDeg > 0 ? '+' : ''}${rotationDeg}°`;

  return (
    <section
      ref={overlayContainerRef}
      aria-label="描画エリア"
      className="relative flex h-full w-full min-h-0 min-w-0 items-center justify-center overflow-hidden p-3 sm:p-4"
    >
      {/* 描画キャンバス専用の表示補助（回転・独立左右反転 / 非回転・描画イベント外に配置） */}
      {!view.isUiHidden && (
        <div className="absolute top-2.5 right-2.5 z-30 flex items-center gap-1.5">
          {/* A案：15°ステップ回転 ＋ 角度ポップオーバー（1°自由回転・リセット） */}
          <div className="relative">
            <div
              role="group"
              aria-label="描画キャンバス回転"
              className={`flex h-9 items-center rounded-md border bg-[#252527]/88 p-0.5 backdrop-blur-md transition-colors ${
                isRotated || showRotationPopover
                  ? 'border-[#4f8ef7]/60 shadow-md'
                  : 'border-white/14'
              }`}
            >
              <button
                type="button"
                onClick={() => onRotateDrawingStep(-15)}
                title={formatTooltipWithShortcut(
                  '描画キャンバスを左に15°回転',
                  shortcuts.rotateDrawingLeft
                )}
                aria-label="描画キャンバスを左に15°回転"
                className="flex h-8 w-7 items-center justify-center rounded text-[#c8c8cc] transition-colors hover:bg-white/[0.08] hover:text-white"
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </button>

              <button
                ref={rotationTriggerRef}
                type="button"
                onClick={() => setShowRotationPopover((prev) => !prev)}
                onDoubleClick={(e) => {
                  e.preventDefault();
                  onResetDrawingRotation();
                }}
                aria-expanded={showRotationPopover}
                aria-label={`描画キャンバスの回転角 ${formattedAngle}（クリックで詳細調整・ダブルクリックで0°リセット）`}
                title={formatTooltipWithShortcut(
                  'クリックで1°単位調整 / ダブルクリックで0°へリセット',
                  shortcuts.resetDrawingRotation
                )}
                className={`font-mono-num flex h-8 min-w-[3.1rem] items-center justify-center rounded px-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  isRotated
                    ? 'bg-[#4f8ef7]/20 text-[#8ec0ff]'
                    : 'text-[#d4d4d8] hover:bg-white/[0.08] hover:text-white'
                }`}
              >
                {formattedAngle}
              </button>

              <button
                type="button"
                onClick={() => onRotateDrawingStep(15)}
                title={formatTooltipWithShortcut(
                  '描画キャンバスを右に15°回転',
                  shortcuts.rotateDrawingRight
                )}
                aria-label="描画キャンバスを右に15°回転"
                className="flex h-8 w-7 items-center justify-center rounded text-[#c8c8cc] transition-colors hover:bg-white/[0.08] hover:text-white"
              >
                <RotateCw className="h-3.5 w-3.5" />
              </button>
            </div>

            {showRotationPopover && (
              <div
                ref={rotationPopoverRef}
                role="dialog"
                aria-label="描画キャンバスの角度調整"
                className="absolute top-full right-0 z-40 mt-1.5 w-64 rounded-xl border border-white/12 bg-[#252527]/96 p-3.5 shadow-2xl backdrop-blur-md"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#e5e5e5]">
                    キャンバス回転
                  </span>
                  <div className="flex items-center gap-2">
                    <span className="font-mono-num text-xs font-medium text-[#8ec0ff]">
                      {formattedAngle}
                    </span>
                    <button
                      type="button"
                      onClick={onResetDrawingRotation}
                      disabled={!isRotated}
                      className="rounded px-1.5 py-0.5 text-[11px] font-medium text-[#b4b4b8] transition-colors hover:bg-white/[0.08] hover:text-white disabled:cursor-not-allowed disabled:opacity-35 whitespace-nowrap"
                    >
                      0°に戻す
                    </button>
                  </div>
                </div>

                <div className="mt-3">
                  <input
                    type="range"
                    min={-180}
                    max={180}
                    step={1}
                    value={rotationDeg}
                    onChange={(e) =>
                      onChangeDrawingRotation(Number(e.target.value))
                    }
                    aria-label="描画キャンバスの回転角度（1度単位）"
                    className="studio-slider w-full"
                  />
                  <div className="font-mono-num mt-1 flex justify-between text-[10px] text-[#8e8e93]">
                    <span>-180°</span>
                    <span>0°</span>
                    <span>+180°</span>
                  </div>
                </div>

                <div className="mt-2.5 grid grid-cols-5 gap-1">
                  {ROTATION_PRESETS.map((angle) => {
                    const active = rotationDeg === angle;
                    return (
                      <button
                        key={angle}
                        type="button"
                        onClick={() => onChangeDrawingRotation(angle)}
                        className={`font-mono-num rounded-md py-1 text-[11px] transition-colors ${
                          active
                            ? 'bg-[#4f8ef7] text-white'
                            : 'bg-[#1b1b1d] text-[#c4c4c8] hover:bg-white/10 hover:text-white'
                        }`}
                      >
                        {angle > 0 ? `+${angle}°` : `${angle}°`}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* 描画キャンバス側だけの独立左右反転ボタン */}
          <button
            type="button"
            onClick={onToggleDrawingFlipH}
            title={formatTooltipWithShortcut(
              '描画キャンバスのみ左右反転',
              shortcuts.toggleDrawingFlipH
            )}
            aria-label="描画キャンバスのみ左右反転"
            aria-pressed={view.isDrawingFlippedH}
            className={`flex h-9 items-center gap-1.5 rounded-md border px-2.5 text-xs font-medium backdrop-blur-md transition-colors whitespace-nowrap ${
              view.isDrawingFlippedH
                ? 'border-[#4f8ef7]/60 bg-[#4f8ef7]/22 text-[#8ec0ff] shadow-md'
                : 'border-white/14 bg-[#252527]/88 text-[#c8c8cc] hover:bg-[#323236] hover:text-white'
            }`}
          >
            <FlipHorizontal2 className="h-3.5 w-3.5" />
            <span>描画反転</span>
          </button>
        </div>
      )}

      <div className="stage-container">
        <div
          ref={stageRef}
          style={stageStyle}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerCancel}
          onLostPointerCapture={handleLostPointerCapture}
          onPointerLeave={handlePointerLeave}
          onContextMenu={(e) => e.preventDefault()}
          className="stage-frame touch-none cursor-crosshair overflow-hidden rounded-[3px] bg-white shadow-[0_12px_40px_rgba(0,0,0,0.48)] ring-1 ring-black/20"
        >
          {/* レイヤー重ね合わせ＆左右反転・グレースケール同期ラッパー */}
          <div
            className="pointer-events-none relative h-full w-full"
            style={{
              transform: effectiveFlippedH ? 'scaleX(-1)' : undefined,
              transformOrigin: 'center',
              filter: view.isGrayscale ? 'grayscale(100%)' : undefined,
            }}
          >
            {layers.map((layer) => (
              <React.Fragment key={layer.id}>
                <LayerCanvas
                  layer={layer}
                  canvasSize={canvasSize}
                  canvasRefs={canvasRefs}
                />
                {layer.id === activeLayerId && (
                  <canvas
                    ref={strokeBufferCanvasRef}
                    width={canvasSize.width}
                    height={canvasSize.height}
                    data-stroke-buffer="true"
                    style={{ opacity: 0 }}
                    className="pointer-events-none absolute inset-0 h-full w-full"
                  />
                )}
              </React.Fragment>
            ))}
          </div>

          {/* グレースケール表示中もグリッドカラーを維持し、紙と一緒に回転させる */}
          <GridOverlay
            visible={grid.visible}
            rows={grid.rows}
            cols={grid.cols}
            variant="drawing"
            color={grid.drawingStyle.color}
            opacity={grid.drawingStyle.opacity}
          />
        </div>
      </div>

      {/* ブラシサイズ実寸プレビューリング（非回転エリア基準・直接DOM更新） */}
      <div
        ref={cursorRingRef}
        aria-hidden="true"
        style={{ opacity: 0 }}
        className={`pointer-events-none absolute top-0 left-0 z-30 rounded-full transition-opacity duration-75 ${
          brush.tool === 'eraser'
            ? 'border border-neutral-800/80 bg-white/30 shadow-[0_0_0_1px_rgba(255,255,255,0.85)]'
            : 'border border-neutral-900/75 shadow-[0_0_0_1px_rgba(255,255,255,0.75)]'
        }`}
      />

      {/* スポイト抽出色プレビュー（常に水平表示・ドラッグ中リアルタイム更新） */}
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

      {/* 非表示レイヤーへの描画警告 */}
      {hiddenNotice && (
        <div className="pointer-events-none absolute bottom-3 left-1/2 z-40 flex -translate-x-1/2 items-center gap-2 rounded-lg border border-white/12 bg-[#1e1e1e]/92 px-3 py-1.5 text-xs font-medium text-[#f0f0f2] shadow-lg backdrop-blur-md whitespace-nowrap">
          <EyeOff className="h-3.5 w-3.5 text-amber-400" />
          <span>選択中のレイヤーは非表示です</span>
        </div>
      )}
    </section>
  );
};
