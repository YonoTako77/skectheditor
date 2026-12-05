import React, {
  MutableRefObject,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import {
  EyeOff,
  FlipHorizontal2,
  Hand,
  LocateFixed,
  RotateCcw,
  RotateCw,
} from 'lucide-react';
import {
  BrushConfig,
  CanvasRefs,
  CanvasSize,
  EyedropperSamplerHandle,
  GridConfig,
  HistoryEntry,
  LayerMeta,
  ViewConfig,
} from '../types/app';
import { useCanvasDrawing } from '../hooks/useCanvasDrawing';
import { useShortcutConfig } from '../hooks/useShortcutConfig';
import { isDrawingTool } from '../utils/brushEngine';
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
  eyedropperSamplerRef?: MutableRefObject<EyedropperSamplerHandle | null>;
  isPanMode: boolean;
  isSpacePanActive: boolean;
  isStraightLineActive: boolean;
  straightLineBinding: string | null;
  onStrokeComplete: (entry: HistoryEntry) => void;
  onPickColor: (hex: string, commit: boolean) => void;
  onToggleDrawingFlipH: () => void;
  onRotateDrawingStep: (deltaDeg: number) => void;
  onChangeDrawingRotation: (deg: number) => void;
  onResetDrawingRotation: () => void;
  onTogglePanMode: () => void;
  onPanViewport: (deltaPanX: number, deltaPanY: number) => void;
  onResetViewportPan: () => void;
}

interface ActiveViewportPan {
  pointerId: number;
  pointerType: string;
  lastX: number;
  lastY: number;
}

export const DrawingPane: React.FC<DrawingPaneProps> = ({
  canvasSize,
  layers,
  activeLayerId,
  brush,
  grid,
  view,
  canvasRefs,
  eyedropperSamplerRef,
  isPanMode,
  isSpacePanActive,
  isStraightLineActive,
  straightLineBinding,
  onStrokeComplete,
  onPickColor,
  onToggleDrawingFlipH,
  onRotateDrawingStep,
  onChangeDrawingRotation,
  onResetDrawingRotation,
  onTogglePanMode,
  onPanViewport,
  onResetViewportPan,
}) => {
  const overlayContainerRef = useRef<HTMLElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const strokeBufferCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const cursorRingRef = useRef<HTMLDivElement | null>(null);
  const eyedropperLoupeRef = useRef<HTMLDivElement | null>(null);
  const rotationPopoverRef = useRef<HTMLDivElement | null>(null);
  const rotationTriggerRef = useRef<HTMLButtonElement | null>(null);
  const viewportPanRef = useRef<ActiveViewportPan | null>(null);

  const [hiddenNotice, setHiddenNotice] = useState(false);
  const [showRotationPopover, setShowRotationPopover] = useState(false);
  const [isViewportPanning, setIsViewportPanning] = useState(false);
  const noticeTimerRef = useRef<number | null>(null);
  const shortcuts = useShortcutConfig();

  const activeLayer = layers.find((l) => l.id === activeLayerId);
  const isActiveLayerVisible = Boolean(activeLayer?.visible);
  const activeLayerOpacity = activeLayer?.opacity ?? 1;

  // 全体同期反転と描画側独立反転のXORで描画キャンバスの実反転状態を算出
  const effectiveFlippedH = view.isFlippedH !== view.isDrawingFlippedH;
  const rotationDeg = view.drawingRotation;
  const isRotated = rotationDeg !== 0;
  const isZoomedIn = view.zoom > 1;
  const isPanned = view.panX !== 0 || view.panY !== 0;
  const isHandPanReady = isZoomedIn && (isPanMode || isSpacePanActive);
  const isStraightLineCursorActive =
    isStraightLineActive &&
    isDrawingTool(brush.tool) &&
    !isHandPanReady &&
    !isViewportPanning;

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
    handlePointerEnter,
    handlePointerMove,
    handlePointerUp,
    handlePointerCancel,
    handleLostPointerCapture,
    handlePointerLeave,
    updateHoverPoint,
    clearHoverPoint,
    sampleColorImmediately,
    hideEyedropperLoupe,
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
    zoom: view.zoom,
    panX: view.panX,
    panY: view.panY,
    isCursorSuppressed: isHandPanReady || isViewportPanning,
    isStraightLineActive,
    straightLineBinding,
    onStrokeComplete,
    onPickColor,
    onHiddenLayerDrawAttempt: handleHiddenLayerDrawAttempt,
  });

  useEffect(() => {
    if (!eyedropperSamplerRef) return;
    eyedropperSamplerRef.current = {
      sampleAtClientPoint: sampleColorImmediately,
      hideLoupe: hideEyedropperLoupe,
    };
    return () => {
      eyedropperSamplerRef.current = null;
    };
  }, [eyedropperSamplerRef, hideEyedropperLoupe, sampleColorImmediately]);

  const finalizeViewportPan = useCallback(() => {
    const active = viewportPanRef.current;
    if (!active) {
      setIsViewportPanning(false);
      return;
    }

    const container = overlayContainerRef.current;
    if (container) {
      try {
        if (container.hasPointerCapture(active.pointerId)) {
          container.releasePointerCapture(active.pointerId);
        }
      } catch {
        // ignore
      }
    }

    viewportPanRef.current = null;
    setIsViewportPanning(false);
  }, []);

  const finalizeViewportPanRef = useRef(finalizeViewportPan);
  finalizeViewportPanRef.current = finalizeViewportPan;

  useEffect(() => {
    if (!isZoomedIn) {
      finalizeViewportPanRef.current();
    }
  }, [isZoomedIn]);

  // 全体同期パン操作の枠外リリース／ウィンドウ切替セーフティネット
  useEffect(() => {
    const handleWindowPointerEnd = (e: PointerEvent) => {
      const active = viewportPanRef.current;
      if (
        active &&
        (e.pointerId === active.pointerId ||
          (e.pointerType !== 'touch' && active.pointerType === e.pointerType))
      ) {
        finalizeViewportPanRef.current();
      }
    };

    const handleWindowBlur = () => {
      if (viewportPanRef.current) {
        finalizeViewportPanRef.current();
      }
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden' && viewportPanRef.current) {
        finalizeViewportPanRef.current();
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
      if (viewportPanRef.current) {
        finalizeViewportPanRef.current();
      }
    };
  }, []);

  const handleSectionPointerDown = useCallback(
    (e: React.PointerEvent<HTMLElement>) => {
      if (!isZoomedIn) return;

      const isMiddleMouse = e.pointerType === 'mouse' && e.button === 1;
      const isPrimaryPointer =
        e.pointerType === 'mouse'
          ? e.button === 0
          : e.pointerType === 'pen'
            ? e.button !== 2
            : true;
      const allowHandDrag = isPrimaryPointer && isHandPanReady;

      if (!isMiddleMouse && !allowHandDrag) return;

      if (viewportPanRef.current) {
        if (
          viewportPanRef.current.pointerType === 'pen' &&
          e.pointerType === 'touch'
        ) {
          return;
        }
        finalizeViewportPan();
      }

      e.preventDefault();
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // ignore
      }

      if (cursorRingRef.current) {
        cursorRingRef.current.style.opacity = '0';
      }

      viewportPanRef.current = {
        pointerId: e.pointerId,
        pointerType: e.pointerType,
        lastX: e.clientX,
        lastY: e.clientY,
      };
      setIsViewportPanning(true);
    },
    [finalizeViewportPan, isHandPanReady, isZoomedIn]
  );

  const handleSectionPointerMove = useCallback(
    (e: React.PointerEvent<HTMLElement>) => {
      const active = viewportPanRef.current;
      if (!active) return;

      if (
        e.pointerType !== 'touch' &&
        e.buttons === 0 &&
        (active.pointerId === e.pointerId ||
          active.pointerType === e.pointerType)
      ) {
        finalizeViewportPan();
        return;
      }

      if (active.pointerId !== e.pointerId) return;

      const stage = stageRef.current;
      const stageW = stage?.offsetWidth || 1;
      const stageH = stage?.offsetHeight || 1;
      const deltaPanX = (e.clientX - active.lastX) / stageW;
      const deltaPanY = (e.clientY - active.lastY) / stageH;

      active.lastX = e.clientX;
      active.lastY = e.clientY;
      updateHoverPoint(e.clientX, e.clientY, e.pointerType);
      e.preventDefault();
      onPanViewport(deltaPanX, deltaPanY);
    },
    [finalizeViewportPan, onPanViewport, updateHoverPoint]
  );

  const handleSectionPointerUp = useCallback(
    (e: React.PointerEvent<HTMLElement>) => {
      if (viewportPanRef.current?.pointerId === e.pointerId) {
        updateHoverPoint(e.clientX, e.clientY, e.pointerType);
        finalizeViewportPan();
      }
    },
    [finalizeViewportPan, updateHoverPoint]
  );

  const handleSectionLostPointerCapture = useCallback(
    (e: React.PointerEvent<HTMLElement>) => {
      if (viewportPanRef.current?.pointerId === e.pointerId) {
        finalizeViewportPan();
      }
    },
    [finalizeViewportPan]
  );

  const handleStagePointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (
        isZoomedIn &&
        (isHandPanReady || (e.pointerType === 'mouse' && e.button === 1))
      ) {
        return;
      }
      handlePointerDown(e);
    },
    [handlePointerDown, isHandPanReady, isZoomedIn]
  );

  const handleStagePointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (isHandPanReady || isViewportPanning) {
        updateHoverPoint(e.clientX, e.clientY, e.pointerType);
        return;
      }
      handlePointerMove(e);
    },
    [handlePointerMove, isHandPanReady, isViewportPanning, updateHoverPoint]
  );

  const transformParts: string[] = [];
  if (isPanned) {
    transformParts.push(`translate(${view.panX * 100}%, ${view.panY * 100}%)`);
  }
  if (isRotated) {
    transformParts.push(`rotate(${rotationDeg}deg)`);
  }

  const stageStyle = {
    '--canvas-ratio': String(canvasSize.aspectRatio),
    '--canvas-zoom': String(view.zoom),
    aspectRatio: `${canvasSize.width} / ${canvasSize.height}`,
    touchAction: 'none',
    transform: transformParts.length > 0 ? transformParts.join(' ') : undefined,
    transformOrigin: 'center',
  } as React.CSSProperties;

  const formattedAngle = `${rotationDeg > 0 ? '+' : ''}${rotationDeg}°`;
  const sectionCursorClass = isViewportPanning
    ? 'touch-none cursor-grabbing'
    : isHandPanReady
      ? 'touch-none cursor-grab'
      : '';
  const stageCursorClass = isViewportPanning
    ? 'cursor-grabbing'
    : isHandPanReady
      ? 'cursor-grab'
      : 'cursor-crosshair';

  return (
    <section
      ref={overlayContainerRef}
      aria-label="描画エリア"
      onMouseDown={(e) => {
        if (e.button === 1 && isZoomedIn) {
          e.preventDefault();
        }
      }}
      onPointerDown={handleSectionPointerDown}
      onPointerMove={handleSectionPointerMove}
      onPointerUp={handleSectionPointerUp}
      onPointerCancel={handleSectionPointerUp}
      onLostPointerCapture={handleSectionLostPointerCapture}
      onPointerLeave={clearHoverPoint}
      className={`relative flex h-full w-full min-h-0 min-w-0 items-center justify-center overflow-hidden ${
        view.isUiHidden ? 'p-0' : 'p-3 sm:p-4'
      } ${sectionCursorClass}`}
    >
      {/* 描画キャンバス専用の表示補助（拡大中の移動・回転・独立左右反転 / 非回転・描画イベント外に配置） */}
      {!view.isUiHidden && (
        <div
          onPointerDown={(e) => e.stopPropagation()}
          className="absolute top-2.5 right-2.5 z-30 flex flex-wrap items-center justify-end gap-1.5"
        >
          {/* A案：100%超え拡大中のみ表示する控えめな手のひら移動トグル＆中央復帰 */}
          {isZoomedIn && (
            <div
              role="group"
              aria-label="拡大中の表示位置移動"
              className={`flex h-9 items-center rounded-md border bg-[#252527]/88 p-0.5 backdrop-blur-md transition-colors ${
                isPanMode || isSpacePanActive
                  ? 'border-[#4f8ef7]/60 shadow-md'
                  : 'border-white/14'
              }`}
            >
              <button
                type="button"
                onClick={onTogglePanMode}
                aria-pressed={isPanMode}
                title="表示位置をドラッグで移動（Space押しっぱなし／中ドラッグでも可・Escで解除）"
                aria-label="手のひら移動モードを切り替え"
                className={`flex h-8 items-center gap-1.5 rounded px-2 text-xs font-medium transition-colors whitespace-nowrap ${
                  isPanMode || isSpacePanActive
                    ? 'bg-[#4f8ef7]/22 text-[#8ec0ff]'
                    : 'text-[#c8c8cc] hover:bg-white/[0.08] hover:text-white'
                }`}
              >
                <Hand className="h-3.5 w-3.5 shrink-0" />
                <span>移動</span>
              </button>

              {isPanned && (
                <button
                  type="button"
                  onClick={onResetViewportPan}
                  title="表示位置を中央へ戻す"
                  aria-label="表示位置を中央へ戻す"
                  className="ml-0.5 flex h-8 items-center gap-1 rounded px-2 text-xs font-medium text-[#b4b4b8] transition-colors hover:bg-white/[0.08] hover:text-white whitespace-nowrap"
                >
                  <LocateFixed className="h-3.5 w-3.5 shrink-0" />
                  <span>中央</span>
                </button>
              )}
            </div>
          )}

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
          onPointerDown={handleStagePointerDown}
          onPointerEnter={handlePointerEnter}
          onPointerMove={handleStagePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerCancel}
          onLostPointerCapture={handleLostPointerCapture}
          onPointerLeave={handlePointerLeave}
          onContextMenu={(e) => e.preventDefault()}
          className={`stage-frame touch-none overflow-hidden bg-white ${
            view.isUiHidden
              ? 'rounded-none'
              : 'rounded-[3px] shadow-[0_12px_40px_rgba(0,0,0,0.48)] ring-1 ring-black/20'
          } ${stageCursorClass}`}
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
          isStraightLineCursorActive
            ? brush.tool === 'eraser'
              ? 'border border-[#4f8ef7] bg-white/30 shadow-[0_0_0_1px_rgba(255,255,255,0.88)]'
              : 'border border-[#4f8ef7] shadow-[0_0_0_1px_rgba(255,255,255,0.88)]'
            : brush.tool === 'eraser'
              ? 'border border-neutral-800/80 bg-white/30 shadow-[0_0_0_1px_rgba(255,255,255,0.85)]'
              : 'border border-neutral-900/75 shadow-[0_0_0_1px_rgba(255,255,255,0.75)]'
        }`}
      >
        {isStraightLineCursorActive && (
          <>
            <span className="absolute top-1/2 left-1/2 h-px w-2.5 -translate-x-1/2 -translate-y-1/2 bg-[#4f8ef7] shadow-[0_0_1px_rgba(255,255,255,0.9)]" />
            <span className="absolute top-1/2 left-1/2 h-2.5 w-px -translate-x-1/2 -translate-y-1/2 bg-[#4f8ef7] shadow-[0_0_1px_rgba(255,255,255,0.9)]" />
          </>
        )}
      </div>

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
