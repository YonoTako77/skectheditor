import React, {
  MutableRefObject,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
} from 'react';
import {
  BrushConfig,
  CanvasRefs,
  CanvasSize,
  HistoryEntry,
  LayerMeta,
  ToolType,
} from '../types/app';
import { sampleDrawingColor } from '../utils/canvasUtils';
import {
  applyWatercolorEdgeEffect,
  createOilStrokeState,
  isPaintTool,
  OilStrokeState,
  stampOilDot,
  stampOilSegment,
  stampWatercolorDot,
  stampWatercolorSegment,
  WatercolorStrokeState,
} from '../utils/brushEngine';

interface Point {
  x: number;
  y: number;
}

interface StrokeDynamics {
  width: number;
  pressureNorm: number;
  isStylusPressureActive: boolean;
}

const MIN_PEN_PRESSURE_RATIO = 0.15;
const MIN_PAINT_PRESSURE_RATIO = 0.45;
const PRESSURE_SMOOTHING = 0.35;
const DEFAULT_START_PRESSURE = 0.35;

interface UseCanvasDrawingOptions {
  canvasRefs: MutableRefObject<CanvasRefs>;
  strokeBufferCanvasRef: MutableRefObject<HTMLCanvasElement | null>;
  stageRef: MutableRefObject<HTMLDivElement | null>;
  overlayContainerRef?: MutableRefObject<HTMLElement | null>;
  cursorRingRef: MutableRefObject<HTMLDivElement | null>;
  eyedropperLoupeRef?: MutableRefObject<HTMLDivElement | null>;
  canvasSize: CanvasSize;
  layers: LayerMeta[];
  activeLayerId: string;
  activeLayerOpacity: number;
  isActiveLayerVisible: boolean;
  brush: BrushConfig;
  isFlippedH: boolean;
  rotationDeg?: number;
  isGrayscale: boolean;
  zoom?: number;
  panX?: number;
  panY?: number;
  isCursorSuppressed?: boolean;
  onStrokeComplete: (entry: HistoryEntry) => void;
  onPickColor: (hex: string, commit: boolean) => void;
  onHiddenLayerDrawAttempt?: () => void;
}

export function useCanvasDrawing({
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
  isFlippedH,
  rotationDeg = 0,
  isGrayscale,
  zoom = 1,
  panX = 0,
  panY = 0,
  isCursorSuppressed = false,
  onStrokeComplete,
  onPickColor,
  onHiddenLayerDrawAttempt,
}: UseCanvasDrawingOptions) {
  const isDrawingRef = useRef(false);
  const isSamplingRef = useRef(false);
  const lastSampledHexRef = useRef<string | null>(null);
  const loupeFlashTimerRef = useRef<number | null>(null);
  const lastHoverPointRef = useRef<{ clientX: number; clientY: number } | null>(
    null
  );
  const activePointerIdRef = useRef<number | null>(null);
  const activePointerTypeRef = useRef<string | null>(null);
  const activeStrokeLayerIdRef = useRef<string | null>(null);
  const activeStrokeToolRef = useRef<ToolType>('pen');
  const activeStrokeColorRef = useRef<string>('#141414');
  const activeStrokeOpacityRef = useRef<number>(1);
  const activeStrokeMixRef = useRef<number>(0.6);
  const activeStrokeWatercolorEdgeRef = useRef<boolean>(true);
  const activeStrokeOilDryBrushRef = useRef<boolean>(true);
  const activeStrokeOilCanvasTextureRef = useRef<boolean>(true);
  const activeStrokeUsesBufferRef = useRef<boolean>(false);
  const strokeFlippedHRef = useRef<boolean>(isFlippedH);
  const strokeRotationDegRef = useRef<number>(rotationDeg);
  const beforeImageDataRef = useRef<ImageData | null>(null);
  const lastPointRef = useRef<Point | null>(null);
  const lastMidPointRef = useRef<Point | null>(null);
  const lastPressureRef = useRef<number>(0.5);
  const lastStrokeWidthRef = useRef<number>(brush.size);
  const oilStateRef = useRef<OilStrokeState | null>(null);
  const watercolorStateRef = useRef<WatercolorStrokeState | null>(null);

  const getStageCanvasPoint = useCallback(
    (clientX: number, clientY: number, width: number, height: number): Point | null => {
      const stage = stageRef.current;
      if (!stage) return null;

      const rect = stage.getBoundingClientRect();
      const cssW = stage.offsetWidth || rect.width;
      const cssH = stage.offsetHeight || rect.height;
      if (cssW <= 0 || cssH <= 0) return null;

      let localX: number;
      let localY: number;

      if (rotationDeg === 0) {
        localX = clientX - rect.left;
        localY = clientY - rect.top;
      } else {
        // 回転後の外接矩形中心と未回転の論理CSS寸法から厳密な2D逆回転で算出
        const cx = rect.left + rect.width / 2;
        const cy = rect.top + rect.height / 2;
        const dx = clientX - cx;
        const dy = clientY - cy;
        const rad = (rotationDeg * Math.PI) / 180;
        const cos = Math.cos(rad);
        const sin = Math.sin(rad);
        const rx = dx * cos + dy * sin;
        const ry = -dx * sin + dy * cos;
        localX = rx + cssW / 2;
        localY = ry + cssH / 2;
      }

      const rawX = (localX / cssW) * width;
      const y = (localY / cssH) * height;

      // 左右反転表示中も見た目の位置そのままに操作できるようX座標を反転補正
      const x = isFlippedH ? width - rawX : rawX;
      return { x, y };
    },
    [isFlippedH, rotationDeg, stageRef]
  );

  const getCanvasPoint = useCallback(
    (clientX: number, clientY: number, canvas: HTMLCanvasElement): Point | null =>
      getStageCanvasPoint(clientX, clientY, canvas.width, canvas.height),
    [getStageCanvasPoint]
  );

  const updateEyedropperLoupe = useCallback(
    (clientX: number, clientY: number, hex: string | null, visible: boolean) => {
      const loupe = eyedropperLoupeRef?.current;
      const container = overlayContainerRef?.current ?? stageRef.current;
      if (!loupe || !container) return;

      if (!visible || !hex) {
        loupe.style.opacity = '0';
        return;
      }

      const rect = container.getBoundingClientRect();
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
    [eyedropperLoupeRef, overlayContainerRef, stageRef]
  );

  const updateCursorPreview = useCallback(
    (clientX: number, clientY: number, visible: boolean) => {
      const ring = cursorRingRef.current;
      const stage = stageRef.current;
      const container = overlayContainerRef?.current ?? stage;
      if (!ring || !stage || !container) return;

      if (!visible || isCursorSuppressed || brush.tool === 'eyedropper') {
        ring.style.opacity = '0';
        return;
      }

      const activeCanvas = canvasRefs.current.layerCanvases.get(activeLayerId);
      const logicalWidth = activeCanvas?.width || canvasSize.width;
      const cssW = stage.offsetWidth || stage.getBoundingClientRect().width;
      if (logicalWidth <= 0 || cssW <= 0) {
        ring.style.opacity = '0';
        return;
      }

      const containerRect = container.getBoundingClientRect();
      const displayScale = cssW / logicalWidth;
      const diameter = Math.max(4, brush.size * displayScale);
      const relX = clientX - containerRect.left;
      const relY = clientY - containerRect.top;

      ring.style.opacity = '1';
      ring.style.width = `${diameter}px`;
      ring.style.height = `${diameter}px`;
      ring.style.transform = `translate3d(${relX - diameter / 2}px, ${
        relY - diameter / 2
      }px, 0)`;
    },
    [
      activeLayerId,
      brush.size,
      brush.tool,
      canvasRefs,
      canvasSize.width,
      cursorRingRef,
      isCursorSuppressed,
      overlayContainerRef,
      stageRef,
    ]
  );

  const isPointInsideStage = useCallback(
    (clientX: number, clientY: number): boolean => {
      const pt = getStageCanvasPoint(
        clientX,
        clientY,
        canvasSize.width,
        canvasSize.height
      );
      if (!pt) return false;
      return (
        pt.x >= 0 &&
        pt.x <= canvasSize.width &&
        pt.y >= 0 &&
        pt.y <= canvasSize.height
      );
    },
    [canvasSize.height, canvasSize.width, getStageCanvasPoint]
  );

  const syncCursorPreview = useCallback(() => {
    const hoverPoint = lastHoverPointRef.current;
    if (!hoverPoint || isCursorSuppressed) {
      updateCursorPreview(0, 0, false);
      return;
    }

    if (
      !isDrawingRef.current &&
      !isPointInsideStage(hoverPoint.clientX, hoverPoint.clientY)
    ) {
      updateCursorPreview(0, 0, false);
      return;
    }

    updateCursorPreview(hoverPoint.clientX, hoverPoint.clientY, true);
  }, [isCursorSuppressed, isPointInsideStage, updateCursorPreview]);

  const syncCursorPreviewRef = useRef(syncCursorPreview);
  syncCursorPreviewRef.current = syncCursorPreview;

  // ブラシサイズ・ツール・倍率・移動・回転・パン抑制の変化時にポインタ静止中でもリングを即時更新
  useLayoutEffect(() => {
    syncCursorPreview();
  }, [
    syncCursorPreview,
    zoom,
    panX,
    panY,
    rotationDeg,
    canvasSize.width,
    canvasSize.height,
  ]);

  // UI表示切替・資料表示切替・ウィンドウリサイズ等でキャンバス表示寸法が変わった場合も即時追従
  useEffect(() => {
    const stage = stageRef.current;
    const container = overlayContainerRef?.current ?? null;

    const handleResize = () => {
      syncCursorPreviewRef.current();
    };

    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(handleResize);
      if (stage) observer.observe(stage);
      if (container && container !== stage) observer.observe(container);
    }

    window.addEventListener('resize', handleResize);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', handleResize);
    };
  }, [overlayContainerRef, stageRef]);

  const updateHoverPoint = useCallback(
    (clientX: number, clientY: number, pointerType: string) => {
      if (pointerType === 'touch') {
        lastHoverPointRef.current = null;
        updateCursorPreview(0, 0, false);
        return;
      }

      lastHoverPointRef.current = { clientX, clientY };
      updateCursorPreview(clientX, clientY, true);
    },
    [updateCursorPreview]
  );

  const clearHoverPoint = useCallback(() => {
    lastHoverPointRef.current = null;
    updateCursorPreview(0, 0, false);
  }, [updateCursorPreview]);

  const clearLoupeFlashTimer = useCallback(() => {
    if (loupeFlashTimerRef.current !== null) {
      window.clearTimeout(loupeFlashTimerRef.current);
      loupeFlashTimerRef.current = null;
    }
  }, []);

  const hideEyedropperLoupe = useCallback(() => {
    clearLoupeFlashTimer();
    if (!isSamplingRef.current) {
      updateEyedropperLoupe(0, 0, null, false);
    }
  }, [clearLoupeFlashTimer, updateEyedropperLoupe]);

  const flashEyedropperLoupe = useCallback(
    (clientX: number, clientY: number, hex: string) => {
      clearLoupeFlashTimer();
      updateEyedropperLoupe(clientX, clientY, hex, true);
      loupeFlashTimerRef.current = window.setTimeout(() => {
        loupeFlashTimerRef.current = null;
        if (!isSamplingRef.current) {
          updateEyedropperLoupe(0, 0, null, false);
        }
      }, 700);
    },
    [clearLoupeFlashTimer, updateEyedropperLoupe]
  );

  const sampleAtClientPoint = useCallback(
    (clientX: number, clientY: number, commit: boolean) => {
      const pt = getStageCanvasPoint(
        clientX,
        clientY,
        canvasSize.width,
        canvasSize.height
      );
      if (!pt) return null;

      const hex = sampleDrawingColor(
        layers,
        canvasRefs.current.layerCanvases,
        canvasSize,
        pt.x,
        pt.y,
        isGrayscale
      );
      if (!hex) return null;

      lastSampledHexRef.current = hex;
      updateEyedropperLoupe(clientX, clientY, hex, !commit);
      onPickColor(hex, commit);
      return hex;
    },
    [
      canvasRefs,
      canvasSize,
      getStageCanvasPoint,
      isGrayscale,
      layers,
      onPickColor,
      updateEyedropperLoupe,
    ]
  );

  const sampleColorImmediately = useCallback(
    (clientX: number, clientY: number): boolean => {
      const stage = stageRef.current;
      if (!stage) return false;

      const hit = document.elementFromPoint(clientX, clientY);
      if (!hit || !stage.contains(hit)) return false;
      if (!isPointInsideStage(clientX, clientY)) return false;

      const pt = getStageCanvasPoint(
        clientX,
        clientY,
        canvasSize.width,
        canvasSize.height
      );
      if (!pt) return false;

      const hex = sampleDrawingColor(
        layers,
        canvasRefs.current.layerCanvases,
        canvasSize,
        pt.x,
        pt.y,
        isGrayscale
      );
      if (!hex) return false;

      lastSampledHexRef.current = hex;
      flashEyedropperLoupe(clientX, clientY, hex);
      onPickColor(hex, true);
      return true;
    },
    [
      canvasRefs,
      canvasSize,
      flashEyedropperLoupe,
      getStageCanvasPoint,
      isGrayscale,
      isPointInsideStage,
      layers,
      onPickColor,
      stageRef,
    ]
  );

  const resolveStrokeDynamics = useCallback(
    (
      tool: ToolType,
      pointerType: string,
      rawPressure: number,
      isStart: boolean
    ): StrokeDynamics => {
      // 筆圧OFF・消しゴム・スタイラスペン以外（マウス/指タッチ）は設定サイズを等倍維持
      if (!brush.pressureEnabled || !isPaintTool(tool) || pointerType !== 'pen') {
        lastStrokeWidthRef.current = brush.size;
        return {
          width: brush.size,
          pressureNorm: 1,
          isStylusPressureActive: false,
        };
      }

      // pointerdown 直後に pressure=0 を返すスタイラスドライバへのフォールバック
      const clamped =
        isStart && rawPressure <= 0
          ? DEFAULT_START_PRESSURE
          : Math.max(0, Math.min(1, rawPressure));

      const smoothed = isStart
        ? clamped
        : lastPressureRef.current +
          (clamped - lastPressureRef.current) * PRESSURE_SMOOTHING;

      lastPressureRef.current = smoothed;
      const minRatio =
        tool === 'pen' ? MIN_PEN_PRESSURE_RATIO : MIN_PAINT_PRESSURE_RATIO;
      const ratio = minRatio + (1 - minRatio) * smoothed;
      const minWidth = tool === 'pen' ? 1 : 2;
      const width = Math.max(minWidth, brush.size * ratio);
      lastStrokeWidthRef.current = width;
      return {
        width,
        pressureNorm: smoothed,
        isStylusPressureActive: true,
      };
    },
    [brush.pressureEnabled, brush.size]
  );

  const applyStandardBrushStyle = useCallback(
    (
      ctx: CanvasRenderingContext2D,
      tool: ToolType,
      color: string,
      width: number
    ) => {
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.lineWidth = width;

      if (tool === 'eraser') {
        ctx.globalCompositeOperation = 'destination-out';
        ctx.strokeStyle = 'rgba(0, 0, 0, 1)';
        ctx.fillStyle = 'rgba(0, 0, 0, 1)';
      } else {
        ctx.globalCompositeOperation = 'source-over';
        ctx.strokeStyle = color;
        ctx.fillStyle = color;
      }
    },
    []
  );

  const releaseCapturedPointer = useCallback((pointerId: number | null) => {
    if (pointerId === null) return;
    const stage = stageRef.current;
    if (!stage) return;
    try {
      if (stage.hasPointerCapture(pointerId)) {
        stage.releasePointerCapture(pointerId);
      }
    } catch {
      // ignore
    }
  }, [stageRef]);

  const finalizeSampling = useCallback(
    (commitPoint?: { clientX: number; clientY: number }) => {
      if (!isSamplingRef.current) return;

      const pointerId = activePointerIdRef.current;
      const fallbackHex = lastSampledHexRef.current;

      // 先にロックを解除し、releasePointerCapture経由の再入（lostpointercapture等）での二重確定を防ぐ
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
      releaseCapturedPointer(pointerId);
    },
    [
      onPickColor,
      releaseCapturedPointer,
      sampleAtClientPoint,
      updateEyedropperLoupe,
    ]
  );

  const finalizeDrawingStroke = useCallback(() => {
    if (!isDrawingRef.current) return;

    const pointerId = activePointerIdRef.current;
    const layerId = activeStrokeLayerIdRef.current;
    const before = beforeImageDataRef.current;
    const tool = activeStrokeToolRef.current;
    const color = activeStrokeColorRef.current;
    const opacity = activeStrokeOpacityRef.current;
    const usesBuffer = activeStrokeUsesBufferRef.current;
    const watercolorEdge = activeStrokeWatercolorEdgeRef.current;
    const lastPoint = lastPointRef.current;
    const lastMid = lastMidPointRef.current;
    const lastWidth = lastStrokeWidthRef.current;
    const wcBounds = watercolorStateRef.current?.bounds ?? null;
    const bufferCanvas = strokeBufferCanvasRef.current;

    // 先に全ストローク状態をリセットして冪等性を保証（二重確定・永久ロック防止）
    isDrawingRef.current = false;
    activePointerIdRef.current = null;
    activePointerTypeRef.current = null;
    activeStrokeLayerIdRef.current = null;
    activeStrokeUsesBufferRef.current = false;
    beforeImageDataRef.current = null;
    lastPointRef.current = null;
    lastMidPointRef.current = null;
    lastPressureRef.current = 0.5;
    oilStateRef.current = null;
    watercolorStateRef.current = null;

    if (layerId) {
      const canvas = canvasRefs.current.layerCanvases.get(layerId);
      const ctx = canvas?.getContext('2d', { willReadFrequently: true });
      if (canvas && ctx) {
        if (usesBuffer && bufferCanvas) {
          const bufferCtx = bufferCanvas.getContext('2d', {
            willReadFrequently: true,
          });
          if (bufferCtx) {
            // 半透明ペンの場合は最終点までストロークを閉じる
            if (tool === 'pen' && lastPoint && lastMid) {
              bufferCtx.save();
              applyStandardBrushStyle(bufferCtx, tool, color, lastWidth);
              bufferCtx.beginPath();
              bufferCtx.moveTo(lastMid.x, lastMid.y);
              bufferCtx.lineTo(lastPoint.x, lastPoint.y);
              bufferCtx.stroke();
              bufferCtx.restore();
            }

            // 水彩境界エフェクトをバウンディングボックス内のみへ適用
            if (tool === 'watercolor' && watercolorEdge && wcBounds) {
              applyWatercolorEdgeEffect(bufferCtx, wcBounds, brush.size);
            }

            // 一時バッファをアクティブレイヤーへ1回だけ合成（重ねムラを防止）
            ctx.save();
            ctx.globalCompositeOperation = 'source-over';
            ctx.globalAlpha = opacity;
            ctx.drawImage(bufferCanvas, 0, 0);
            ctx.restore();

            bufferCtx.clearRect(0, 0, bufferCanvas.width, bufferCanvas.height);
          }
          bufferCanvas.style.opacity = '0';
        } else if ((tool === 'pen' || tool === 'eraser') && lastPoint && lastMid) {
          // 通常ペン・消しゴムは最終点までストロークを閉じる
          ctx.save();
          applyStandardBrushStyle(ctx, tool, color, lastWidth);
          ctx.beginPath();
          ctx.moveTo(lastMid.x, lastMid.y);
          ctx.lineTo(lastPoint.x, lastPoint.y);
          ctx.stroke();
          ctx.restore();
        }

        if (before) {
          const after = ctx.getImageData(0, 0, canvas.width, canvas.height);
          onStrokeComplete({
            layerId,
            before,
            after,
          });
        }
      }
    } else if (usesBuffer && bufferCanvas) {
      const bufferCtx = bufferCanvas.getContext('2d');
      bufferCtx?.clearRect(0, 0, bufferCanvas.width, bufferCanvas.height);
      bufferCanvas.style.opacity = '0';
    }

    releaseCapturedPointer(pointerId);
  }, [
    applyStandardBrushStyle,
    brush.size,
    canvasRefs,
    onStrokeComplete,
    releaseCapturedPointer,
    strokeBufferCanvasRef,
  ]);

  const finalizeAnyActiveInteraction = useCallback(
    (commitPoint?: { clientX: number; clientY: number }) => {
      if (isSamplingRef.current) {
        finalizeSampling(commitPoint);
      }
      if (isDrawingRef.current) {
        finalizeDrawingStroke();
      }
    },
    [finalizeDrawingStroke, finalizeSampling]
  );

  const finalizeAnyRef = useRef(finalizeAnyActiveInteraction);
  finalizeAnyRef.current = finalizeAnyActiveInteraction;

  // キャンバス外・ウィンドウ外でのペン離上・フォーカス喪失を確実に捕捉するグローバル監視
  useEffect(() => {
    const handleWindowPointerEnd = (e: PointerEvent) => {
      if (!isDrawingRef.current && !isSamplingRef.current) return;
      if (
        activePointerIdRef.current !== null &&
        e.pointerId !== activePointerIdRef.current &&
        activePointerTypeRef.current !== e.pointerType
      ) {
        return;
      }
      finalizeAnyRef.current({ clientX: e.clientX, clientY: e.clientY });
    };

    const handleWindowBlur = () => {
      lastHoverPointRef.current = null;
      if (cursorRingRef.current) {
        cursorRingRef.current.style.opacity = '0';
      }
      if (loupeFlashTimerRef.current !== null) {
        window.clearTimeout(loupeFlashTimerRef.current);
        loupeFlashTimerRef.current = null;
      }
      if (!isSamplingRef.current && eyedropperLoupeRef?.current) {
        eyedropperLoupeRef.current.style.opacity = '0';
      }
      if (!isDrawingRef.current && !isSamplingRef.current) return;
      finalizeAnyRef.current();
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        lastHoverPointRef.current = null;
        if (cursorRingRef.current) {
          cursorRingRef.current.style.opacity = '0';
        }
        if (loupeFlashTimerRef.current !== null) {
          window.clearTimeout(loupeFlashTimerRef.current);
          loupeFlashTimerRef.current = null;
        }
        if (!isSamplingRef.current && eyedropperLoupeRef?.current) {
          eyedropperLoupeRef.current.style.opacity = '0';
        }
        if (isDrawingRef.current || isSamplingRef.current) {
          finalizeAnyRef.current();
        }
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
      if (loupeFlashTimerRef.current !== null) {
        window.clearTimeout(loupeFlashTimerRef.current);
        loupeFlashTimerRef.current = null;
      }
      if (isDrawingRef.current || isSamplingRef.current) {
        finalizeAnyRef.current();
      }
    };
  }, [cursorRingRef, eyedropperLoupeRef]);

  const handlePointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      // マウスは左クリックのみ、ペンの右クリック側サイドボタンは無視
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      if (e.pointerType === 'pen' && e.button === 2) return;

      clearLoupeFlashTimer();
      if (brush.tool !== 'eyedropper') {
        updateEyedropperLoupe(0, 0, null, false);
      }

      if (e.pointerType === 'touch') {
        lastHoverPointRef.current = null;
        updateCursorPreview(0, 0, false);
      } else {
        lastHoverPointRef.current = { clientX: e.clientX, clientY: e.clientY };
      }

      // スポイトツール時は描画・履歴保存を行わず合成色を抽出
      if (brush.tool === 'eyedropper') {
        if (isDrawingRef.current) {
          finalizeDrawingStroke();
        }
        if (isSamplingRef.current) {
          // ペン操作中のパーム（touch）接触は無視、それ以外は取りこぼし復帰として前回を確定
          if (activePointerTypeRef.current === 'pen' && e.pointerType === 'touch') {
            return;
          }
          finalizeSampling();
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
        return;
      }

      if (isSamplingRef.current) {
        finalizeSampling();
      }

      // すでに描画中フラグが残っている場合の判定：
      // - ペン描画中のパーム（touch）やマルチタッチの2本目指は引き続き無視
      // - 新たなペン／マウス接地や同一pointerIdはキャンバス外でpointerupを取りこぼした状態のため前回ストロークを確定して即復帰
      if (isDrawingRef.current) {
        const isPalmDuringPen =
          activePointerTypeRef.current === 'pen' && e.pointerType === 'touch';
        const isSecondTouchFinger =
          activePointerTypeRef.current === 'touch' &&
          e.pointerType === 'touch' &&
          activePointerIdRef.current !== e.pointerId;
        if (isPalmDuringPen || isSecondTouchFinger) {
          return;
        }
        finalizeDrawingStroke();
      }

      if (!isActiveLayerVisible) {
        onHiddenLayerDrawAttempt?.();
        return;
      }

      const canvas = canvasRefs.current.layerCanvases.get(activeLayerId);
      if (!canvas) return;

      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) return;

      const pt = getCanvasPoint(e.clientX, e.clientY, canvas);
      if (!pt) return;

      e.preventDefault();
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // 一部ブラウザ環境でcapture不可でも描画を継続
      }

      const tool = brush.tool;
      const useBuffer =
        tool === 'watercolor' || (tool === 'pen' && brush.opacity < 0.99);

      const bufferCanvas = strokeBufferCanvasRef.current;
      const bufferCtx =
        useBuffer && bufferCanvas
          ? bufferCanvas.getContext('2d', { willReadFrequently: true })
          : null;

      isDrawingRef.current = true;
      activePointerIdRef.current = e.pointerId;
      activePointerTypeRef.current = e.pointerType;
      activeStrokeLayerIdRef.current = activeLayerId;
      activeStrokeToolRef.current = tool;
      activeStrokeColorRef.current = brush.color;
      activeStrokeOpacityRef.current = brush.opacity;
      activeStrokeMixRef.current = brush.mix;
      activeStrokeWatercolorEdgeRef.current = brush.watercolorEdge;
      activeStrokeOilDryBrushRef.current = brush.oilDryBrush;
      activeStrokeOilCanvasTextureRef.current = brush.oilCanvasTexture;
      activeStrokeUsesBufferRef.current = Boolean(useBuffer && bufferCtx);
      strokeFlippedHRef.current = isFlippedH;
      strokeRotationDegRef.current = rotationDeg;

      const beforeData = ctx.getImageData(0, 0, canvas.width, canvas.height);
      beforeImageDataRef.current = beforeData;

      lastPointRef.current = pt;
      lastMidPointRef.current = pt;
      oilStateRef.current = null;
      watercolorStateRef.current = null;

      const dynamics = resolveStrokeDynamics(
        tool,
        e.pointerType,
        e.pressure,
        true
      );

      if (activeStrokeUsesBufferRef.current && bufferCanvas && bufferCtx) {
        bufferCtx.clearRect(0, 0, bufferCanvas.width, bufferCanvas.height);
        bufferCanvas.style.opacity = String(brush.opacity * activeLayerOpacity);
      }

      if (tool === 'watercolor') {
        const targetCtx = bufferCtx ?? ctx;
        const wcState: WatercolorStrokeState = {
          distanceRemainder: 0,
          bounds: null,
        };
        watercolorStateRef.current = wcState;
        const flowAlpha = dynamics.isStylusPressureActive
          ? 0.24 + 0.56 * dynamics.pressureNorm
          : 0.58;
        stampWatercolorDot(
          targetCtx,
          pt.x,
          pt.y,
          dynamics.width,
          brush.color,
          flowAlpha,
          wcState,
          canvas.width,
          canvas.height
        );
      } else if (tool === 'oil') {
        const oilState = createOilStrokeState(
          brush.color,
          beforeData,
          pt.x,
          pt.y,
          dynamics.width,
          brush.mix
        );
        oilStateRef.current = oilState;
        const effectiveOpacity = dynamics.isStylusPressureActive
          ? brush.opacity * (0.48 + 0.52 * dynamics.pressureNorm)
          : brush.opacity;
        stampOilDot(ctx, pt.x, pt.y, dynamics.width, effectiveOpacity, oilState, {
          dryBrush: brush.oilDryBrush,
          canvasTexture: brush.oilCanvasTexture,
        });
      } else {
        const targetCtx =
          activeStrokeUsesBufferRef.current && bufferCtx ? bufferCtx : ctx;
        // 単点タップでも点が打てるよう初期ドットを描画
        targetCtx.save();
        applyStandardBrushStyle(targetCtx, tool, brush.color, dynamics.width);
        targetCtx.beginPath();
        targetCtx.arc(pt.x, pt.y, Math.max(0.5, dynamics.width / 2), 0, Math.PI * 2);
        targetCtx.fill();
        targetCtx.restore();
      }

      if (e.pointerType !== 'touch') {
        updateCursorPreview(e.clientX, e.clientY, true);
      }
    },
    [
      activeLayerId,
      activeLayerOpacity,
      applyStandardBrushStyle,
      brush.color,
      brush.mix,
      brush.oilCanvasTexture,
      brush.oilDryBrush,
      brush.opacity,
      brush.tool,
      brush.watercolorEdge,
      canvasRefs,
      clearLoupeFlashTimer,
      finalizeDrawingStroke,
      finalizeSampling,
      getCanvasPoint,
      isActiveLayerVisible,
      isFlippedH,
      onHiddenLayerDrawAttempt,
      resolveStrokeDynamics,
      rotationDeg,
      sampleAtClientPoint,
      strokeBufferCanvasRef,
      updateCursorPreview,
      updateEyedropperLoupe,
    ]
  );

  const handlePointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      // ペンやマウスがボタン非押下（ホバー状態）で戻ってきた場合は、未完了ストロークを安全確定して即解放
      if (
        (isDrawingRef.current || isSamplingRef.current) &&
        e.pointerType !== 'touch' &&
        e.buttons === 0 &&
        (activePointerIdRef.current === e.pointerId ||
          activePointerTypeRef.current === e.pointerType)
      ) {
        finalizeAnyActiveInteraction();
        updateHoverPoint(e.clientX, e.clientY, e.pointerType);
        return;
      }

      if (isSamplingRef.current && activePointerIdRef.current === e.pointerId) {
        e.preventDefault();
        if (e.pointerType !== 'touch') {
          lastHoverPointRef.current = { clientX: e.clientX, clientY: e.clientY };
        }
        sampleAtClientPoint(e.clientX, e.clientY, false);
        return;
      }

      updateHoverPoint(e.clientX, e.clientY, e.pointerType);

      if (!isDrawingRef.current || activePointerIdRef.current !== e.pointerId) {
        return;
      }

      const layerId = activeStrokeLayerIdRef.current;
      if (!layerId) return;

      const canvas = canvasRefs.current.layerCanvases.get(layerId);
      if (!canvas) return;

      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) return;

      e.preventDefault();

      // ストローク途中で左右反転または回転角が切り替わった場合、変換前後の座標を直線で結ばないよう補間点をリセット
      if (
        strokeFlippedHRef.current !== isFlippedH ||
        strokeRotationDegRef.current !== rotationDeg
      ) {
        strokeFlippedHRef.current = isFlippedH;
        strokeRotationDegRef.current = rotationDeg;
        lastPointRef.current = null;
        lastMidPointRef.current = null;
        if (oilStateRef.current) {
          oilStateRef.current.bristlesInitialized = false;
          oilStateRef.current.distanceRemainder = 0;
        }
        if (watercolorStateRef.current) {
          watercolorStateRef.current.distanceRemainder = 0;
        }
      }

      const tool = activeStrokeToolRef.current;
      const color = activeStrokeColorRef.current;
      const opacity = activeStrokeOpacityRef.current;
      const mix = activeStrokeMixRef.current;

      const bufferCanvas = strokeBufferCanvasRef.current;
      const bufferCtx =
        activeStrokeUsesBufferRef.current && bufferCanvas
          ? bufferCanvas.getContext('2d', { willReadFrequently: true })
          : null;

      // 高リフレッシュレートペン入力のcoalescedEventsを活用して滑らかに補間
      const nativeEvent = e.nativeEvent;
      const events: PointerEvent[] =
        typeof nativeEvent.getCoalescedEvents === 'function'
          ? nativeEvent.getCoalescedEvents()
          : [nativeEvent];

      const pointsToProcess = events.length > 0 ? events : [nativeEvent];

      if (tool === 'watercolor') {
        const targetCtx = bufferCtx ?? ctx;
        const wcState = watercolorStateRef.current;
        if (!wcState) return;

        for (const ev of pointsToProcess) {
          const currentPoint = getCanvasPoint(ev.clientX, ev.clientY, canvas);
          if (!currentPoint) continue;

          const dynamics = resolveStrokeDynamics(
            tool,
            ev.pointerType,
            ev.pressure,
            false
          );
          const lastPoint = lastPointRef.current;
          if (!lastPoint) {
            lastPointRef.current = currentPoint;
            continue;
          }

          const flowAlpha = dynamics.isStylusPressureActive
            ? 0.24 + 0.56 * dynamics.pressureNorm
            : 0.58;

          stampWatercolorSegment(
            targetCtx,
            lastPoint.x,
            lastPoint.y,
            currentPoint.x,
            currentPoint.y,
            dynamics.width,
            color,
            flowAlpha,
            wcState,
            canvas.width,
            canvas.height
          );
          lastPointRef.current = currentPoint;
        }
        return;
      }

      if (tool === 'oil') {
        const oilState = oilStateRef.current;
        if (!oilState) return;

        for (const ev of pointsToProcess) {
          const currentPoint = getCanvasPoint(ev.clientX, ev.clientY, canvas);
          if (!currentPoint) continue;

          const dynamics = resolveStrokeDynamics(
            tool,
            ev.pointerType,
            ev.pressure,
            false
          );
          const lastPoint = lastPointRef.current;
          if (!lastPoint) {
            if (!oilState.hasAngle) {
              oilState.startX = currentPoint.x;
              oilState.startY = currentPoint.y;
            }
            lastPointRef.current = currentPoint;
            continue;
          }

          const effectiveOpacity = dynamics.isStylusPressureActive
            ? opacity * (0.48 + 0.52 * dynamics.pressureNorm)
            : opacity;

          stampOilSegment(
            ctx,
            lastPoint.x,
            lastPoint.y,
            currentPoint.x,
            currentPoint.y,
            dynamics.width,
            effectiveOpacity,
            mix,
            beforeImageDataRef.current,
            oilState,
            {
              dryBrush: activeStrokeOilDryBrushRef.current,
              canvasTexture: activeStrokeOilCanvasTextureRef.current,
            }
          );
          lastPointRef.current = currentPoint;
        }
        return;
      }

      // ペン / 消しゴム（二次ベジェ中点補間）
      const targetCtx =
        activeStrokeUsesBufferRef.current && bufferCtx ? bufferCtx : ctx;

      targetCtx.save();
      applyStandardBrushStyle(targetCtx, tool, color, lastStrokeWidthRef.current);

      for (const ev of pointsToProcess) {
        const currentPoint = getCanvasPoint(ev.clientX, ev.clientY, canvas);
        if (!currentPoint) continue;

        const dynamics = resolveStrokeDynamics(
          tool,
          ev.pointerType,
          ev.pressure,
          false
        );

        const lastPoint = lastPointRef.current;
        const lastMid = lastMidPointRef.current;

        if (!lastPoint || !lastMid) {
          lastPointRef.current = currentPoint;
          lastMidPointRef.current = currentPoint;
          continue;
        }

        const midPoint: Point = {
          x: (lastPoint.x + currentPoint.x) / 2,
          y: (lastPoint.y + currentPoint.y) / 2,
        };

        targetCtx.lineWidth = dynamics.width;
        targetCtx.beginPath();
        targetCtx.moveTo(lastMid.x, lastMid.y);
        targetCtx.quadraticCurveTo(
          lastPoint.x,
          lastPoint.y,
          midPoint.x,
          midPoint.y
        );
        targetCtx.stroke();

        lastPointRef.current = currentPoint;
        lastMidPointRef.current = midPoint;
      }

      targetCtx.restore();
    },
    [
      applyStandardBrushStyle,
      canvasRefs,
      finalizeAnyActiveInteraction,
      getCanvasPoint,
      isFlippedH,
      resolveStrokeDynamics,
      rotationDeg,
      sampleAtClientPoint,
      strokeBufferCanvasRef,
      updateHoverPoint,
    ]
  );

  const finishStroke = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (isSamplingRef.current && activePointerIdRef.current === e.pointerId) {
        finalizeSampling({ clientX: e.clientX, clientY: e.clientY });
        return;
      }

      if (!isDrawingRef.current || activePointerIdRef.current !== e.pointerId) {
        return;
      }

      finalizeDrawingStroke();
    },
    [finalizeDrawingStroke, finalizeSampling]
  );

  const handleLostPointerCapture = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (!isDrawingRef.current && !isSamplingRef.current) return;
      if (
        activePointerIdRef.current !== null &&
        activePointerIdRef.current !== e.pointerId
      ) {
        return;
      }
      finalizeAnyActiveInteraction();
    },
    [finalizeAnyActiveInteraction]
  );

  const handlePointerEnter = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      updateHoverPoint(e.clientX, e.clientY, e.pointerType);
    },
    [updateHoverPoint]
  );

  const handlePointerLeave = useCallback(() => {
    clearHoverPoint();
    if (!isSamplingRef.current && loupeFlashTimerRef.current === null) {
      updateEyedropperLoupe(0, 0, null, false);
    }
  }, [clearHoverPoint, updateEyedropperLoupe]);

  return {
    handlePointerDown,
    handlePointerEnter,
    handlePointerMove,
    handlePointerUp: finishStroke,
    handlePointerCancel: finishStroke,
    handleLostPointerCapture,
    handlePointerLeave,
    updateHoverPoint,
    clearHoverPoint,
    sampleColorImmediately,
    hideEyedropperLoupe,
  };
}
