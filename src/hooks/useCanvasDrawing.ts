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
  applyPressureCurve,
  applyWatercolorEdgeEffect,
  createOilStrokeState,
  drawSmoothVariableFlowQuad,
  drawSmoothVariableWidthQuad,
  isPaintTool,
  OilStrokeState,
  sampleQuadraticBezierCurve,
  stampOilDot,
  stampOilSegment,
  stampWatercolorDot,
  stampWatercolorSegment,
  VariableFlowStrokeState,
  WatercolorStrokeState,
} from '../utils/brushEngine';

interface Point {
  x: number;
  y: number;
}

interface StrokeDynamics {
  width: number;
  opacityFactor: number;
  pressureNorm: number;
  isStylusPressureActive: boolean;
}

interface CachedStageMetrics {
  stageLeft: number;
  stageTop: number;
  stageRectWidth: number;
  stageRectHeight: number;
  cssW: number;
  cssH: number;
  cx: number;
  cy: number;
  cos: number;
  sin: number;
  containerLeft: number;
  containerTop: number;
}

interface StraightLineConstraint {
  active: boolean;
  anchor: Point | null;
  dirX: number;
  dirY: number;
  directionLocked: boolean;
}

const PRESSURE_SMOOTHING = 0.42;
const DEFAULT_START_PRESSURE = 0.35;
const STRAIGHT_LINE_SNAP_RAD = Math.PI / 4; // 8方向（0°/45°/90°/135°…）
const STRAIGHT_LINE_LOCK_CSS_PX = 5;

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
  isStraightLineActive?: boolean;
  straightLineBinding?: string | null;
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
  isStraightLineActive = false,
  straightLineBinding = null,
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
  const strokeStageMetricsRef = useRef<CachedStageMetrics | null>(null);

  const activePointerIdRef = useRef<number | null>(null);
  const activePointerTypeRef = useRef<string | null>(null);
  const activeStrokeLayerIdRef = useRef<string | null>(null);
  const activeStrokeToolRef = useRef<ToolType>('pen');
  const activeStrokeColorRef = useRef<string>('#141414');
  const activeStrokeOpacityRef = useRef<number>(1);
  const activeStrokeMixRef = useRef<number>(0.6);
  const activeStrokeStabilizerRef = useRef<number>(0);
  const activeStrokePressureOpacityRef = useRef<boolean>(false);
  const activeStrokeWatercolorEdgeRef = useRef<boolean>(true);
  const activeStrokeOilDryBrushRef = useRef<boolean>(true);
  const activeStrokeOilCanvasTextureRef = useRef<boolean>(true);
  const activeStrokeUsesBufferRef = useRef<boolean>(false);
  const strokeFlippedHRef = useRef<boolean>(isFlippedH);
  const strokeRotationDegRef = useRef<number>(rotationDeg);
  const beforeImageDataRef = useRef<ImageData | null>(null);

  const lastPointRef = useRef<Point | null>(null);
  const lastMidPointRef = useRef<Point | null>(null);
  const stabilizedPointRef = useRef<Point | null>(null);
  const lastRawPointRef = useRef<Point | null>(null);
  const lastPressureRef = useRef<number>(0.5);
  const lastStrokeWidthRef = useRef<number>(brush.size);
  const lastStrokeOpacityFactorRef = useRef<number>(1);
  const variableFlowStateRef = useRef<VariableFlowStrokeState>({
    distanceRemainder: 0,
  });
  const oilStateRef = useRef<OilStrokeState | null>(null);
  const watercolorStateRef = useRef<WatercolorStrokeState | null>(null);
  const isStraightLineActiveRef = useRef<boolean>(isStraightLineActive);
  isStraightLineActiveRef.current = isStraightLineActive;
  const straightLineBindingRef = useRef<string | null>(straightLineBinding);
  straightLineBindingRef.current = straightLineBinding;
  const straightConstraintRef = useRef<StraightLineConstraint>({
    active: false,
    anchor: null,
    dirX: 0,
    dirY: 0,
    directionLocked: false,
  });

  const captureStageMetrics = useCallback((): CachedStageMetrics | null => {
    const stage = stageRef.current;
    if (!stage) return null;
    const container = overlayContainerRef?.current ?? stage;
    const stageRect = stage.getBoundingClientRect();
    const cssW = stage.offsetWidth || stageRect.width;
    const cssH = stage.offsetHeight || stageRect.height;
    if (cssW <= 0 || cssH <= 0) return null;
    const containerRect = container.getBoundingClientRect();
    const rad = (rotationDeg * Math.PI) / 180;
    return {
      stageLeft: stageRect.left,
      stageTop: stageRect.top,
      stageRectWidth: stageRect.width,
      stageRectHeight: stageRect.height,
      cssW,
      cssH,
      cx: stageRect.left + stageRect.width / 2,
      cy: stageRect.top + stageRect.height / 2,
      cos: Math.cos(rad),
      sin: Math.sin(rad),
      containerLeft: containerRect.left,
      containerTop: containerRect.top,
    };
  }, [overlayContainerRef, rotationDeg, stageRef]);

  const getStageCanvasPoint = useCallback(
    (
      clientX: number,
      clientY: number,
      width: number,
      height: number,
      cachedMetrics?: CachedStageMetrics | null
    ): Point | null => {
      const m = cachedMetrics ?? captureStageMetrics();
      if (!m) return null;

      let localX: number;
      let localY: number;

      if (rotationDeg === 0) {
        localX = clientX - m.stageLeft;
        localY = clientY - m.stageTop;
      } else {
        // 回転後の外接矩形中心と未回転の論理CSS寸法から厳密な2D逆回転で算出
        const dx = clientX - m.cx;
        const dy = clientY - m.cy;
        const rx = dx * m.cos + dy * m.sin;
        const ry = -dx * m.sin + dy * m.cos;
        localX = rx + m.cssW / 2;
        localY = ry + m.cssH / 2;
      }

      const rawX = (localX / m.cssW) * width;
      const y = (localY / m.cssH) * height;

      // 左右反転表示中も見た目の位置そのままに操作できるようX座標を反転補正
      const x = isFlippedH ? width - rawX : rawX;
      return { x, y };
    },
    [captureStageMetrics, isFlippedH, rotationDeg]
  );

  const getCanvasPoint = useCallback(
    (
      clientX: number,
      clientY: number,
      canvas: HTMLCanvasElement,
      cachedMetrics?: CachedStageMetrics | null
    ): Point | null =>
      getStageCanvasPoint(
        clientX,
        clientY,
        canvas.width,
        canvas.height,
        cachedMetrics
      ),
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
      const cached = isDrawingRef.current ? strokeStageMetricsRef.current : null;
      const cssW = cached
        ? cached.cssW
        : stage.offsetWidth || stage.getBoundingClientRect().width;
      if (logicalWidth <= 0 || cssW <= 0) {
        ring.style.opacity = '0';
        return;
      }

      const containerLeft = cached
        ? cached.containerLeft
        : container.getBoundingClientRect().left;
      const containerTop = cached
        ? cached.containerTop
        : container.getBoundingClientRect().top;

      const displayScale = cssW / logicalWidth;
      const diameter = Math.max(4, brush.size * displayScale);
      const relX = clientX - containerLeft;
      const relY = clientY - containerTop;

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
      if (isDrawingRef.current) {
        strokeStageMetricsRef.current = null;
      }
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
      const isToolPressureEligible =
        isPaintTool(tool) || (tool === 'eraser' && brush.eraserPressureEnabled);

      // 筆圧OFF・対象外ツール・スタイラス以外（マウス/指タッチ）は設定値を等倍維持
      if (!brush.pressureEnabled || !isToolPressureEligible || pointerType !== 'pen') {
        return {
          width: brush.size,
          opacityFactor: 1,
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
      const curved = applyPressureCurve(smoothed, brush.pressureCurve);

      let width = brush.size;
      if (brush.pressureSizeEnabled) {
        const minRatio = brush.pressureMinSize;
        const ratio = minRatio + (1 - minRatio) * curved;
        const minWidth = tool === 'pen' ? 0.8 : 1.5;
        width = Math.max(minWidth, brush.size * ratio);
      }

      let opacityFactor = 1;
      if (brush.pressureOpacityEnabled) {
        if (tool === 'pen') {
          opacityFactor = 0.12 + 0.88 * curved;
        } else if (tool === 'eraser') {
          opacityFactor = 0.15 + 0.85 * curved;
        } else if (tool === 'watercolor') {
          opacityFactor = 0.24 + 0.56 * curved;
        } else if (tool === 'oil') {
          opacityFactor = 0.42 + 0.58 * curved;
        }
      } else if (tool === 'watercolor') {
        opacityFactor = 0.58;
      }

      return {
        width,
        opacityFactor,
        pressureNorm: curved,
        isStylusPressureActive: true,
      };
    },
    [
      brush.eraserPressureEnabled,
      brush.pressureCurve,
      brush.pressureEnabled,
      brush.pressureMinSize,
      brush.pressureOpacityEnabled,
      brush.pressureSizeEnabled,
      brush.size,
    ]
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

  const applyStabilizer = useCallback(
    (rawPoint: Point, stabilizer: number): Point => {
      const prev = stabilizedPointRef.current;
      if (stabilizer <= 0 || !prev) {
        stabilizedPointRef.current = rawPoint;
        return rawPoint;
      }

      const dx = rawPoint.x - prev.x;
      const dy = rawPoint.y - prev.y;
      const dist = Math.hypot(dx, dy);

      // 低速時はしっかりブレを抑え、高速ストローク時は距離ブーストで遅延感を抑える
      const baseAlpha = 1 / (1 + stabilizer * 0.55);
      const distBoost = Math.min(0.45, dist / 90);
      const alpha = Math.min(0.95, baseAlpha + distBoost * (1 - baseAlpha));

      const filtered: Point = {
        x: prev.x + dx * alpha,
        y: prev.y + dy * alpha,
      };
      stabilizedPointRef.current = filtered;
      return filtered;
    },
    []
  );

  const resetStraightConstraint = useCallback(() => {
    straightConstraintRef.current = {
      active: false,
      anchor: null,
      dirX: 0,
      dirY: 0,
      directionLocked: false,
    };
  }, []);

  const resolveStraightLineHeld = useCallback(
    (ev: {
      shiftKey: boolean;
      altKey: boolean;
      ctrlKey: boolean;
      metaKey: boolean;
    }): boolean => {
      const binding = straightLineBindingRef.current;
      if (!binding) return false;
      if (binding === 'shift') {
        const directShift =
          ev.shiftKey && !ev.ctrlKey && !ev.metaKey && !ev.altKey;
        return isStraightLineActiveRef.current || directShift;
      }
      if (binding === 'alt') {
        const directAlt =
          ev.altKey && !ev.ctrlKey && !ev.metaKey && !ev.shiftKey;
        return isStraightLineActiveRef.current || directAlt;
      }
      return isStraightLineActiveRef.current;
    },
    []
  );

  /**
   * リアルタイム直線拘束（8方向スナップ・プレビュー線なし）。
   * 方向確定前の微小移動（約5CSS px未満）は null を返して初動ブレによる曲がりを防ぐ。
   */
  const resolveConstrainedPoint = useCallback(
    (
      rawPoint: Point,
      held: boolean,
      stabilizer: number,
      metrics: CachedStageMetrics,
      canvasWidth: number
    ): Point | null => {
      const constraint = straightConstraintRef.current;

      if (!held) {
        if (constraint.active) {
          resetStraightConstraint();
          stabilizedPointRef.current = lastPointRef.current ?? rawPoint;
        }
        lastRawPointRef.current = rawPoint;
        return applyStabilizer(rawPoint, stabilizer);
      }

      if (!constraint.active || !constraint.anchor) {
        const anchor = lastPointRef.current ?? rawPoint;
        constraint.active = true;
        constraint.anchor = anchor;
        constraint.dirX = 0;
        constraint.dirY = 0;
        constraint.directionLocked = false;
        stabilizedPointRef.current = anchor;
      }

      const anchor = constraint.anchor;
      const dx = rawPoint.x - anchor.x;
      const dy = rawPoint.y - anchor.y;

      if (!constraint.directionLocked) {
        const displayScale = metrics.cssW / Math.max(1, canvasWidth);
        const lockThreshold = Math.max(
          3.5,
          Math.min(14, STRAIGHT_LINE_LOCK_CSS_PX / Math.max(0.1, displayScale))
        );
        if (Math.hypot(dx, dy) < lockThreshold) {
          return null;
        }
        const angle = Math.atan2(dy, dx);
        const snapped =
          Math.round(angle / STRAIGHT_LINE_SNAP_RAD) * STRAIGHT_LINE_SNAP_RAD;
        constraint.dirX = Math.cos(snapped);
        constraint.dirY = Math.sin(snapped);
        constraint.directionLocked = true;
      }

      // 確定した8方向直線へ直交射影（直線固定中は手ぶれ補正遅延をバイパス）
      const t = dx * constraint.dirX + dy * constraint.dirY;
      const projected: Point = {
        x: anchor.x + constraint.dirX * t,
        y: anchor.y + constraint.dirY * t,
      };
      stabilizedPointRef.current = projected;
      lastRawPointRef.current = projected;
      return projected;
    },
    [applyStabilizer, resetStraightConstraint]
  );

  const releaseCapturedPointer = useCallback(
    (pointerId: number | null) => {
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
    },
    [stageRef]
  );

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
    const mix = activeStrokeMixRef.current;
    const stabilizer = activeStrokeStabilizerRef.current;
    const usePressureOpacity = activeStrokePressureOpacityRef.current;
    const usesBuffer = activeStrokeUsesBufferRef.current;
    const watercolorEdge = activeStrokeWatercolorEdgeRef.current;
    const oilDryBrush = activeStrokeOilDryBrushRef.current;
    const oilCanvasTexture = activeStrokeOilCanvasTextureRef.current;
    const lastPoint = lastPointRef.current;
    const lastMid = lastMidPointRef.current;
    const lastRaw = lastRawPointRef.current;
    const lastWidth = lastStrokeWidthRef.current;
    const lastOpacityFactor = lastStrokeOpacityFactorRef.current;
    const wcState = watercolorStateRef.current;
    const oilState = oilStateRef.current;
    const flowState = variableFlowStateRef.current;
    const bufferCanvas = strokeBufferCanvasRef.current;

    // 先に全ストローク状態をリセットして冪等性を保証（二重確定・永久ロック防止）
    isDrawingRef.current = false;
    activePointerIdRef.current = null;
    activePointerTypeRef.current = null;
    activeStrokeLayerIdRef.current = null;
    activeStrokeUsesBufferRef.current = false;
    strokeStageMetricsRef.current = null;
    beforeImageDataRef.current = null;
    lastPointRef.current = null;
    lastMidPointRef.current = null;
    stabilizedPointRef.current = null;
    lastRawPointRef.current = null;
    lastPressureRef.current = 0.5;
    oilStateRef.current = null;
    watercolorStateRef.current = null;
    resetStraightConstraint();

    if (layerId) {
      const canvas = canvasRefs.current.layerCanvases.get(layerId);
      const ctx = canvas?.getContext('2d');
      if (canvas && ctx) {
        const bufferCtx =
          usesBuffer && bufferCanvas ? bufferCanvas.getContext('2d') : null;

        // 追いつき終点（手ぶれ補正で遅れた線先をペン離上位置まで自然に引き切る）
        const endPoint =
          stabilizer > 0 && lastRaw && lastPoint
            ? Math.hypot(lastRaw.x - lastPoint.x, lastRaw.y - lastPoint.y) > 0.5
              ? lastRaw
              : lastPoint
            : lastPoint;

        if (lastMid && lastPoint && endPoint) {
          if (tool === 'watercolor' && wcState) {
            const targetCtx = bufferCtx ?? ctx;
            const samples = sampleQuadraticBezierCurve(
              lastMid.x,
              lastMid.y,
              lastPoint.x,
              lastPoint.y,
              endPoint.x,
              endPoint.y,
              Math.max(1.8, lastWidth * 0.18)
            );
            let prevX = lastMid.x;
            let prevY = lastMid.y;
            for (const pt of samples) {
              stampWatercolorSegment(
                targetCtx,
                prevX,
                prevY,
                pt.x,
                pt.y,
                lastWidth,
                color,
                lastOpacityFactor,
                wcState,
                canvas.width,
                canvas.height
              );
              prevX = pt.x;
              prevY = pt.y;
            }
          } else if (tool === 'oil' && oilState) {
            const samples = sampleQuadraticBezierCurve(
              lastMid.x,
              lastMid.y,
              lastPoint.x,
              lastPoint.y,
              endPoint.x,
              endPoint.y,
              Math.max(2.0, lastWidth * 0.16)
            );
            let prevX = lastMid.x;
            let prevY = lastMid.y;
            const effectiveOpacity = opacity * lastOpacityFactor;
            for (const pt of samples) {
              stampOilSegment(
                ctx,
                prevX,
                prevY,
                pt.x,
                pt.y,
                lastWidth,
                effectiveOpacity,
                mix,
                before,
                oilState,
                {
                  dryBrush: oilDryBrush,
                  canvasTexture: oilCanvasTexture,
                }
              );
              prevX = pt.x;
              prevY = pt.y;
            }
          } else if (tool === 'pen' || tool === 'eraser') {
            const targetCtx = usesBuffer && bufferCtx ? bufferCtx : ctx;
            targetCtx.save();
            applyStandardBrushStyle(targetCtx, tool, color, lastWidth);
            if (usePressureOpacity) {
              drawSmoothVariableFlowQuad(
                targetCtx,
                lastMid.x,
                lastMid.y,
                lastPoint.x,
                lastPoint.y,
                endPoint.x,
                endPoint.y,
                lastWidth,
                lastWidth,
                lastOpacityFactor,
                lastOpacityFactor,
                flowState
              );
            } else {
              drawSmoothVariableWidthQuad(
                targetCtx,
                lastMid.x,
                lastMid.y,
                lastPoint.x,
                lastPoint.y,
                endPoint.x,
                endPoint.y,
                lastWidth,
                lastWidth
              );
            }
            targetCtx.restore();
          }
        }

        if (usesBuffer && bufferCanvas && bufferCtx) {
          // 水彩境界エフェクトをバウンディングボックス内のみへ適用
          if (tool === 'watercolor' && watercolorEdge && wcState?.bounds) {
            applyWatercolorEdgeEffect(bufferCtx, wcState.bounds, brush.size);
          }

          // 一時バッファをアクティブレイヤーへ1回だけ合成（重ねムラを防止）
          ctx.save();
          ctx.globalCompositeOperation = 'source-over';
          ctx.globalAlpha = opacity;
          ctx.drawImage(bufferCanvas, 0, 0);
          ctx.restore();

          bufferCtx.clearRect(0, 0, bufferCanvas.width, bufferCanvas.height);
          bufferCanvas.style.opacity = '0';
        }

        if (before) {
          const after = ctx.getImageData(0, 0, canvas.width, canvas.height);
          canvasRefs.current.layerSnapshots.set(layerId, after);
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
    resetStraightConstraint,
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

      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      // ストローク中のDOM計測を省略するため、接地時にステージ幾何情報をキャッシュ
      const metrics = captureStageMetrics();
      if (!metrics) return;
      strokeStageMetricsRef.current = metrics;

      const pt = getCanvasPoint(e.clientX, e.clientY, canvas, metrics);
      if (!pt) return;

      e.preventDefault();
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // 一部ブラウザ環境でcapture不可でも描画を継続
      }

      const tool = brush.tool;
      const dynamics = resolveStrokeDynamics(
        tool,
        e.pointerType,
        e.pressure,
        true
      );
      const usePressureOpacity =
        dynamics.isStylusPressureActive && brush.pressureOpacityEnabled;
      const useBuffer =
        tool === 'watercolor' ||
        (tool === 'pen' && (brush.opacity < 0.99 || usePressureOpacity));

      const bufferCanvas = strokeBufferCanvasRef.current;
      const bufferCtx =
        useBuffer && bufferCanvas ? bufferCanvas.getContext('2d') : null;

      isDrawingRef.current = true;
      activePointerIdRef.current = e.pointerId;
      activePointerTypeRef.current = e.pointerType;
      activeStrokeLayerIdRef.current = activeLayerId;
      activeStrokeToolRef.current = tool;
      activeStrokeColorRef.current = brush.color;
      activeStrokeOpacityRef.current = brush.opacity;
      activeStrokeMixRef.current = brush.mix;
      activeStrokeStabilizerRef.current = brush.stabilizer;
      activeStrokePressureOpacityRef.current = usePressureOpacity;
      activeStrokeWatercolorEdgeRef.current = brush.watercolorEdge;
      activeStrokeOilDryBrushRef.current = brush.oilDryBrush;
      activeStrokeOilCanvasTextureRef.current = brush.oilCanvasTexture;
      activeStrokeUsesBufferRef.current = Boolean(useBuffer && bufferCtx);
      strokeFlippedHRef.current = isFlippedH;
      strokeRotationDegRef.current = rotationDeg;

      // 直近スナップショットがキャッシュされていれば同期getImageDataを回避（連続ストロークの初動ラグゼロ化）
      const cachedSnapshot = canvasRefs.current.layerSnapshots.get(activeLayerId);
      const beforeData =
        cachedSnapshot &&
        cachedSnapshot.width === canvas.width &&
        cachedSnapshot.height === canvas.height
          ? cachedSnapshot
          : ctx.getImageData(0, 0, canvas.width, canvas.height);
      beforeImageDataRef.current = beforeData;

      lastPointRef.current = pt;
      lastMidPointRef.current = pt;
      stabilizedPointRef.current = pt;
      lastRawPointRef.current = pt;
      lastStrokeWidthRef.current = dynamics.width;
      lastStrokeOpacityFactorRef.current = dynamics.opacityFactor;
      variableFlowStateRef.current = { distanceRemainder: 0 };
      oilStateRef.current = null;
      watercolorStateRef.current = null;
      if (resolveStraightLineHeld(e)) {
        straightConstraintRef.current = {
          active: true,
          anchor: pt,
          dirX: 0,
          dirY: 0,
          directionLocked: false,
        };
      } else {
        resetStraightConstraint();
      }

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
        const flowAlpha = usePressureOpacity ? dynamics.opacityFactor : 0.58;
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
        const effectiveOpacity = brush.opacity * dynamics.opacityFactor;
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
        if (usePressureOpacity) {
          targetCtx.globalAlpha = Math.max(0.05, dynamics.opacityFactor);
        }
        targetCtx.beginPath();
        targetCtx.arc(pt.x, pt.y, Math.max(0.4, dynamics.width / 2), 0, Math.PI * 2);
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
      brush.pressureOpacityEnabled,
      brush.stabilizer,
      brush.tool,
      brush.watercolorEdge,
      canvasRefs,
      captureStageMetrics,
      clearLoupeFlashTimer,
      finalizeDrawingStroke,
      finalizeSampling,
      getCanvasPoint,
      isActiveLayerVisible,
      isFlippedH,
      onHiddenLayerDrawAttempt,
      resetStraightConstraint,
      resolveStraightLineHeld,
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

      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      e.preventDefault();

      // ストローク途中で左右反転または回転角が切り替わった場合、変換前後の座標を直線で結ばないよう補間点をリセット
      if (
        strokeFlippedHRef.current !== isFlippedH ||
        strokeRotationDegRef.current !== rotationDeg
      ) {
        strokeFlippedHRef.current = isFlippedH;
        strokeRotationDegRef.current = rotationDeg;
        strokeStageMetricsRef.current = captureStageMetrics();
        lastPointRef.current = null;
        lastMidPointRef.current = null;
        stabilizedPointRef.current = null;
        lastRawPointRef.current = null;
        resetStraightConstraint();
        if (oilStateRef.current) {
          oilStateRef.current.bristlesInitialized = false;
          oilStateRef.current.distanceRemainder = 0;
        }
        if (watercolorStateRef.current) {
          watercolorStateRef.current.distanceRemainder = 0;
        }
      }

      const metrics =
        strokeStageMetricsRef.current ??
        (strokeStageMetricsRef.current = captureStageMetrics());
      if (!metrics) return;

      const tool = activeStrokeToolRef.current;
      const color = activeStrokeColorRef.current;
      const opacity = activeStrokeOpacityRef.current;
      const mix = activeStrokeMixRef.current;
      const stabilizer = activeStrokeStabilizerRef.current;
      const usePressureOpacity = activeStrokePressureOpacityRef.current;

      const bufferCanvas = strokeBufferCanvasRef.current;
      const bufferCtx =
        activeStrokeUsesBufferRef.current && bufferCanvas
          ? bufferCanvas.getContext('2d')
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
          const rawPoint = getCanvasPoint(ev.clientX, ev.clientY, canvas, metrics);
          if (!rawPoint) continue;
          const currentPoint = resolveConstrainedPoint(
            rawPoint,
            resolveStraightLineHeld(ev),
            stabilizer,
            metrics,
            canvas.width
          );
          if (!currentPoint) continue;

          const dynamics = resolveStrokeDynamics(
            tool,
            ev.pointerType,
            ev.pressure,
            false
          );
          const nextFlowAlpha = usePressureOpacity
            ? dynamics.opacityFactor
            : 0.58;

          const lastPoint = lastPointRef.current;
          const lastMid = lastMidPointRef.current;
          if (!lastPoint || !lastMid) {
            lastPointRef.current = currentPoint;
            lastMidPointRef.current = currentPoint;
            lastStrokeWidthRef.current = dynamics.width;
            lastStrokeOpacityFactorRef.current = nextFlowAlpha;
            continue;
          }

          if (
            Math.hypot(currentPoint.x - lastPoint.x, currentPoint.y - lastPoint.y) <
            0.25
          ) {
            continue;
          }

          const midPoint: Point = {
            x: (lastPoint.x + currentPoint.x) / 2,
            y: (lastPoint.y + currentPoint.y) / 2,
          };

          const prevWidth = lastStrokeWidthRef.current;
          const prevFlowAlpha = lastStrokeOpacityFactorRef.current;
          const samples = sampleQuadraticBezierCurve(
            lastMid.x,
            lastMid.y,
            lastPoint.x,
            lastPoint.y,
            midPoint.x,
            midPoint.y,
            Math.max(1.8, Math.min(prevWidth, dynamics.width) * 0.18)
          );

          let prevX = lastMid.x;
          let prevY = lastMid.y;
          for (const pt of samples) {
            const w = prevWidth + (dynamics.width - prevWidth) * pt.t;
            const fa = prevFlowAlpha + (nextFlowAlpha - prevFlowAlpha) * pt.t;
            stampWatercolorSegment(
              targetCtx,
              prevX,
              prevY,
              pt.x,
              pt.y,
              w,
              color,
              fa,
              wcState,
              canvas.width,
              canvas.height
            );
            prevX = pt.x;
            prevY = pt.y;
          }

          lastPointRef.current = currentPoint;
          lastMidPointRef.current = midPoint;
          lastStrokeWidthRef.current = dynamics.width;
          lastStrokeOpacityFactorRef.current = nextFlowAlpha;
        }
        return;
      }

      if (tool === 'oil') {
        const oilState = oilStateRef.current;
        if (!oilState) return;

        for (const ev of pointsToProcess) {
          const rawPoint = getCanvasPoint(ev.clientX, ev.clientY, canvas, metrics);
          if (!rawPoint) continue;
          const currentPoint = resolveConstrainedPoint(
            rawPoint,
            resolveStraightLineHeld(ev),
            stabilizer,
            metrics,
            canvas.width
          );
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
            if (!oilState.hasAngle) {
              oilState.startX = currentPoint.x;
              oilState.startY = currentPoint.y;
            }
            lastPointRef.current = currentPoint;
            lastMidPointRef.current = currentPoint;
            lastStrokeWidthRef.current = dynamics.width;
            lastStrokeOpacityFactorRef.current = dynamics.opacityFactor;
            continue;
          }

          if (
            Math.hypot(currentPoint.x - lastPoint.x, currentPoint.y - lastPoint.y) <
            0.25
          ) {
            continue;
          }

          const midPoint: Point = {
            x: (lastPoint.x + currentPoint.x) / 2,
            y: (lastPoint.y + currentPoint.y) / 2,
          };

          const prevWidth = lastStrokeWidthRef.current;
          const prevOpFactor = lastStrokeOpacityFactorRef.current;
          const samples = sampleQuadraticBezierCurve(
            lastMid.x,
            lastMid.y,
            lastPoint.x,
            lastPoint.y,
            midPoint.x,
            midPoint.y,
            Math.max(2.0, Math.min(prevWidth, dynamics.width) * 0.16)
          );

          let prevX = lastMid.x;
          let prevY = lastMid.y;
          for (const pt of samples) {
            const w = prevWidth + (dynamics.width - prevWidth) * pt.t;
            const opFactor =
              prevOpFactor + (dynamics.opacityFactor - prevOpFactor) * pt.t;
            stampOilSegment(
              ctx,
              prevX,
              prevY,
              pt.x,
              pt.y,
              w,
              opacity * opFactor,
              mix,
              beforeImageDataRef.current,
              oilState,
              {
                dryBrush: activeStrokeOilDryBrushRef.current,
                canvasTexture: activeStrokeOilCanvasTextureRef.current,
              }
            );
            prevX = pt.x;
            prevY = pt.y;
          }

          lastPointRef.current = currentPoint;
          lastMidPointRef.current = midPoint;
          lastStrokeWidthRef.current = dynamics.width;
          lastStrokeOpacityFactorRef.current = dynamics.opacityFactor;
        }
        return;
      }

      // ペン / 消しゴム（二次ベジェ連続可変幅リボン or ソフトフロー補間）
      const targetCtx =
        activeStrokeUsesBufferRef.current && bufferCtx ? bufferCtx : ctx;

      targetCtx.save();
      applyStandardBrushStyle(targetCtx, tool, color, lastStrokeWidthRef.current);

      for (const ev of pointsToProcess) {
        const rawPoint = getCanvasPoint(ev.clientX, ev.clientY, canvas, metrics);
        if (!rawPoint) continue;
        const currentPoint = resolveConstrainedPoint(
          rawPoint,
          resolveStraightLineHeld(ev),
          stabilizer,
          metrics,
          canvas.width
        );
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
          lastStrokeWidthRef.current = dynamics.width;
          lastStrokeOpacityFactorRef.current = dynamics.opacityFactor;
          continue;
        }

        if (
          Math.hypot(currentPoint.x - lastPoint.x, currentPoint.y - lastPoint.y) <
          0.2
        ) {
          continue;
        }

        const midPoint: Point = {
          x: (lastPoint.x + currentPoint.x) / 2,
          y: (lastPoint.y + currentPoint.y) / 2,
        };

        const prevWidth = lastStrokeWidthRef.current;
        const prevOpacityFactor = lastStrokeOpacityFactorRef.current;

        if (usePressureOpacity) {
          drawSmoothVariableFlowQuad(
            targetCtx,
            lastMid.x,
            lastMid.y,
            lastPoint.x,
            lastPoint.y,
            midPoint.x,
            midPoint.y,
            prevWidth,
            dynamics.width,
            prevOpacityFactor,
            dynamics.opacityFactor,
            variableFlowStateRef.current
          );
        } else {
          drawSmoothVariableWidthQuad(
            targetCtx,
            lastMid.x,
            lastMid.y,
            lastPoint.x,
            lastPoint.y,
            midPoint.x,
            midPoint.y,
            prevWidth,
            dynamics.width
          );
        }

        lastPointRef.current = currentPoint;
        lastMidPointRef.current = midPoint;
        lastStrokeWidthRef.current = dynamics.width;
        lastStrokeOpacityFactorRef.current = dynamics.opacityFactor;
      }

      targetCtx.restore();
    },
    [
      applyStandardBrushStyle,
      canvasRefs,
      captureStageMetrics,
      finalizeAnyActiveInteraction,
      getCanvasPoint,
      isFlippedH,
      resetStraightConstraint,
      resolveConstrainedPoint,
      resolveStraightLineHeld,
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
