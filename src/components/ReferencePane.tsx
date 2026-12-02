import React, {
  MutableRefObject,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';
import {
  Check,
  ImagePlus,
  Minus,
  Move,
  Plus,
  Replace,
  RotateCcw,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  CanvasSize,
  EyedropperSamplerHandle,
  GridConfig,
  ReferenceImage,
  ReferenceTransform,
  ViewConfig,
} from '../types/app';
import {
  createReferencePixelCanvas,
  sampleReferenceColor,
} from '../utils/canvasUtils';
import {
  clampReferenceTransform,
  DEFAULT_REFERENCE_TRANSFORM,
  getNormalizedContainRect,
  isDefaultReferenceTransform,
  MAX_REFERENCE_SCALE,
  MIN_REFERENCE_SCALE,
  panReferenceTransform,
  REFERENCE_ZOOM_STEP,
  stagePointToReferenceImageUv,
  zoomReferenceTransformAt,
} from '../utils/referenceTransform';
import { GridOverlay } from './GridOverlay';

interface ReferencePaneProps {
  reference: ReferenceImage;
  canvasSize: CanvasSize;
  grid: GridConfig;
  view: ViewConfig;
  isEyedropperActive: boolean;
  isViewportPanActive: boolean;
  isSpacePanActive: boolean;
  eyedropperSamplerRef?: MutableRefObject<EyedropperSamplerHandle | null>;
  onSelectFile: (file: File) => void;
  onClearReference: () => void;
  onPickColor: (hex: string, commit: boolean) => void;
  onChangeReferenceTransform: (next: ReferenceTransform) => void;
  onPanViewport: (deltaPanX: number, deltaPanY: number) => void;
}

interface ActivePanPointer {
  x: number;
  y: number;
  pointerType: string;
}

interface ActiveViewportPan {
  pointerId: number;
  pointerType: string;
  lastX: number;
  lastY: number;
}

export const ReferencePane: React.FC<ReferencePaneProps> = ({
  reference,
  canvasSize,
  grid,
  view,
  isEyedropperActive,
  isViewportPanActive,
  isSpacePanActive,
  eyedropperSamplerRef,
  onSelectFile,
  onClearReference,
  onPickColor,
  onChangeReferenceTransform,
  onPanViewport,
}) => {
  const [isDragging, setIsDragging] = useState(false);
  const [isTransformMode, setIsTransformMode] = useState(false);
  const [isPanning, setIsPanning] = useState(false);
  const [isViewportPanning, setIsViewportPanning] = useState(false);

  const dragDepthRef = useRef(0);
  const sectionRef = useRef<HTMLElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const refStageRef = useRef<HTMLDivElement | null>(null);
  const refPixelCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const eyedropperLoupeRef = useRef<HTMLDivElement | null>(null);
  const loupeFlashTimerRef = useRef<number | null>(null);

  // スポイト用ポインタ状態
  const isSamplingRef = useRef(false);
  const activePointerIdRef = useRef<number | null>(null);
  const activePointerTypeRef = useRef<string | null>(null);
  const lastSampledHexRef = useRef<string | null>(null);

  // 拡大・移動モード用ポインタ状態（単指ドラッグ・2本指ピンチ両対応）
  const activePanPointersRef = useRef<Map<number, ActivePanPointer>>(new Map());
  // 200%表示中の全体同期パン用ポインタ状態
  const viewportPanRef = useRef<ActiveViewportPan | null>(null);

  const safeTransform = clampReferenceTransform(view.referenceTransform);
  const isDefaultTransform = isDefaultReferenceTransform(safeTransform);

  const transformRef = useRef<ReferenceTransform>(safeTransform);
  transformRef.current = safeTransform;
  const isFlippedHRef = useRef<boolean>(view.isFlippedH);
  isFlippedHRef.current = view.isFlippedH;
  const isTransformModeRef = useRef<boolean>(isTransformMode);
  isTransformModeRef.current = isTransformMode;
  const prevEyedropperRef = useRef<boolean>(isEyedropperActive);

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

  const finalizeReferencePan = useCallback(() => {
    const pointers = activePanPointersRef.current;
    if (pointers.size === 0) {
      setIsPanning(false);
      return;
    }

    const stage = refStageRef.current;
    if (stage) {
      for (const pointerId of pointers.keys()) {
        try {
          if (stage.hasPointerCapture(pointerId)) {
            stage.releasePointerCapture(pointerId);
          }
        } catch {
          // ignore
        }
      }
    }

    pointers.clear();
    setIsPanning(false);
  }, []);

  const finalizeReferencePanRef = useRef(finalizeReferencePan);
  finalizeReferencePanRef.current = finalizeReferencePan;

  const finalizeViewportPan = useCallback(() => {
    const active = viewportPanRef.current;
    if (!active) {
      setIsViewportPanning(false);
      return;
    }

    const section = sectionRef.current;
    if (section) {
      try {
        if (section.hasPointerCapture(active.pointerId)) {
          section.releasePointerCapture(active.pointerId);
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

  // 資料切替・クリア・UI非表示時は拡大移動モードを安全に終了
  useEffect(() => {
    setIsTransformMode(false);
    finalizeReferencePanRef.current();
  }, [reference.url]);

  useEffect(() => {
    if (view.isUiHidden) {
      setIsTransformMode(false);
      finalizeReferencePanRef.current();
    }
  }, [view.isUiHidden]);

  useEffect(() => {
    if (view.zoom <= 1) {
      finalizeViewportPanRef.current();
    }
  }, [view.zoom]);

  // スポイトへ新規切替した際は拡大移動モードを解除して即座に色抽出できるようにする
  useEffect(() => {
    const wasEyedropper = prevEyedropperRef.current;
    prevEyedropperRef.current = isEyedropperActive;
    if (!wasEyedropper && isEyedropperActive) {
      setIsTransformMode(false);
      finalizeReferencePanRef.current();
    }
  }, [isEyedropperActive]);

  // 拡大・移動モード中に Escape でロック復帰
  useEffect(() => {
    if (!isTransformMode) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setIsTransformMode(false);
        finalizeReferencePanRef.current();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isTransformMode]);

  // 拡大・移動モード中のみ、ホイール／トラックパッドピンチによるカーソル中心ズームを有効化
  useEffect(() => {
    const stage = refStageRef.current;
    if (!stage || !isTransformMode || !reference.url) return;

    const handleWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = stage.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;

      const stageX = Math.max(
        0,
        Math.min(1, (e.clientX - rect.left) / rect.width)
      );
      const stageY = Math.max(
        0,
        Math.min(1, (e.clientY - rect.top) / rect.height)
      );

      const normalizedDeltaY =
        e.deltaMode === 1
          ? e.deltaY * 16
          : e.deltaMode === 2
            ? e.deltaY * 240
            : e.deltaY;
      const sensitivity = e.ctrlKey ? 0.01 : 0.0018;
      const nextScale =
        transformRef.current.scale * Math.exp(-normalizedDeltaY * sensitivity);

      const next = zoomReferenceTransformAt(
        transformRef.current,
        nextScale,
        stageX,
        stageY,
        isFlippedHRef.current
      );
      transformRef.current = next;
      onChangeReferenceTransform(next);
    };

    stage.addEventListener('wheel', handleWheel, { passive: false });
    return () => {
      stage.removeEventListener('wheel', handleWheel);
    };
  }, [isTransformMode, onChangeReferenceTransform, reference.url]);

  const updateEyedropperLoupe = useCallback(
    (clientX: number, clientY: number, hex: string | null, visible: boolean) => {
      const loupe = eyedropperLoupeRef.current;
      const container = sectionRef.current;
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
    []
  );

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
      const stage = refStageRef.current;
      const refCanvas = refPixelCanvasRef.current;
      if (!stage || !refCanvas) return null;

      const rect = stage.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return null;

      const stageX = (clientX - rect.left) / rect.width;
      const stageY = (clientY - rect.top) / rect.height;
      const containRect = getNormalizedContainRect(
        refCanvas.width,
        refCanvas.height,
        rect.width,
        rect.height
      );
      const uv = stagePointToReferenceImageUv(
        stageX,
        stageY,
        transformRef.current,
        view.isFlippedH,
        containRect
      );
      if (!uv) {
        updateEyedropperLoupe(0, 0, null, false);
        return null;
      }

      const x = uv.u * refCanvas.width;
      const y = uv.v * refCanvas.height;

      const hex = sampleReferenceColor(refCanvas, x, y, view.isGrayscale);
      if (!hex) return null;

      lastSampledHexRef.current = hex;
      updateEyedropperLoupe(clientX, clientY, hex, !commit);
      onPickColor(hex, commit);
      return hex;
    },
    [onPickColor, updateEyedropperLoupe, view.isFlippedH, view.isGrayscale]
  );

  const sampleColorImmediately = useCallback(
    (clientX: number, clientY: number): boolean => {
      const stage = refStageRef.current;
      const refCanvas = refPixelCanvasRef.current;
      if (!reference.url || !stage || !refCanvas) return false;

      const hit = document.elementFromPoint(clientX, clientY);
      if (!hit || !stage.contains(hit)) return false;

      const rect = stage.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return false;

      const stageX = (clientX - rect.left) / rect.width;
      const stageY = (clientY - rect.top) / rect.height;
      const containRect = getNormalizedContainRect(
        refCanvas.width,
        refCanvas.height,
        rect.width,
        rect.height
      );
      const uv = stagePointToReferenceImageUv(
        stageX,
        stageY,
        transformRef.current,
        view.isFlippedH,
        containRect
      );
      if (!uv) return false;

      const x = uv.u * refCanvas.width;
      const y = uv.v * refCanvas.height;

      const hex = sampleReferenceColor(refCanvas, x, y, view.isGrayscale);
      if (!hex) return false;

      lastSampledHexRef.current = hex;
      flashEyedropperLoupe(clientX, clientY, hex);
      onPickColor(hex, true);
      return true;
    },
    [
      flashEyedropperLoupe,
      onPickColor,
      reference.url,
      view.isFlippedH,
      view.isGrayscale,
    ]
  );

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

  // スポイトおよび拡大・移動パン操作の枠外リリース／ウィンドウ切替セーフティネット
  useEffect(() => {
    const handleWindowPointerEnd = (e: PointerEvent) => {
      if (isSamplingRef.current) {
        if (
          activePointerIdRef.current === null ||
          e.pointerId === activePointerIdRef.current ||
          activePointerTypeRef.current === e.pointerType
        ) {
          finalizeReferenceSamplingRef.current({
            clientX: e.clientX,
            clientY: e.clientY,
          });
        }
      }

      const panPointers = activePanPointersRef.current;
      if (panPointers.size > 0) {
        if (panPointers.has(e.pointerId)) {
          panPointers.delete(e.pointerId);
          const stage = refStageRef.current;
          if (stage) {
            try {
              if (stage.hasPointerCapture(e.pointerId)) {
                stage.releasePointerCapture(e.pointerId);
              }
            } catch {
              // ignore
            }
          }
          if (panPointers.size === 0) {
            setIsPanning(false);
          }
        } else if (e.pointerType !== 'touch') {
          const hasMatchingNonTouch = Array.from(panPointers.values()).some(
            (p) => p.pointerType === e.pointerType
          );
          if (hasMatchingNonTouch) {
            finalizeReferencePanRef.current();
          }
        }
      }
      const activeViewportPan = viewportPanRef.current;
      if (
        activeViewportPan &&
        (e.pointerId === activeViewportPan.pointerId ||
          (e.pointerType !== 'touch' &&
            activeViewportPan.pointerType === e.pointerType))
      ) {
        finalizeViewportPanRef.current();
      }
    };

    const handleWindowBlur = () => {
      if (loupeFlashTimerRef.current !== null) {
        window.clearTimeout(loupeFlashTimerRef.current);
        loupeFlashTimerRef.current = null;
      }
      if (!isSamplingRef.current && eyedropperLoupeRef.current) {
        eyedropperLoupeRef.current.style.opacity = '0';
      }
      if (isSamplingRef.current) {
        finalizeReferenceSamplingRef.current();
      }
      if (activePanPointersRef.current.size > 0) {
        finalizeReferencePanRef.current();
      }
      if (viewportPanRef.current) {
        finalizeViewportPanRef.current();
      }
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        if (loupeFlashTimerRef.current !== null) {
          window.clearTimeout(loupeFlashTimerRef.current);
          loupeFlashTimerRef.current = null;
        }
        if (!isSamplingRef.current && eyedropperLoupeRef.current) {
          eyedropperLoupeRef.current.style.opacity = '0';
        }
        if (isSamplingRef.current) {
          finalizeReferenceSamplingRef.current();
        }
        if (activePanPointersRef.current.size > 0) {
          finalizeReferencePanRef.current();
        }
        if (viewportPanRef.current) {
          finalizeViewportPanRef.current();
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
      if (isSamplingRef.current) {
        finalizeReferenceSamplingRef.current();
      }
      if (activePanPointersRef.current.size > 0) {
        finalizeReferencePanRef.current();
      }
      if (viewportPanRef.current) {
        finalizeViewportPanRef.current();
      }
    };
  }, []);

  const handleSectionPointerDown = useCallback(
    (e: React.PointerEvent<HTMLElement>) => {
      if (view.zoom <= 1) return;

      const isMiddleMouse = e.pointerType === 'mouse' && e.button === 1;
      const isPrimaryPointer =
        e.pointerType === 'mouse'
          ? e.button === 0
          : e.pointerType === 'pen'
            ? e.button !== 2
            : true;
      const allowHandDrag =
        isPrimaryPointer &&
        (isSpacePanActive || (isViewportPanActive && !isTransformModeRef.current));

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

      viewportPanRef.current = {
        pointerId: e.pointerId,
        pointerType: e.pointerType,
        lastX: e.clientX,
        lastY: e.clientY,
      };
      setIsViewportPanning(true);
    },
    [finalizeViewportPan, isSpacePanActive, isViewportPanActive, view.zoom]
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

      const stage = refStageRef.current;
      const stageW = stage?.offsetWidth || 1;
      const stageH = stage?.offsetHeight || 1;
      const deltaPanX = (e.clientX - active.lastX) / stageW;
      const deltaPanY = (e.clientY - active.lastY) / stageH;

      active.lastX = e.clientX;
      active.lastY = e.clientY;
      e.preventDefault();
      onPanViewport(deltaPanX, deltaPanY);
    },
    [finalizeViewportPan, onPanViewport]
  );

  const handleSectionPointerUp = useCallback(
    (e: React.PointerEvent<HTMLElement>) => {
      if (viewportPanRef.current?.pointerId === e.pointerId) {
        finalizeViewportPan();
      }
    },
    [finalizeViewportPan]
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
      if (!reference.url) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      if (e.pointerType === 'pen' && e.button === 2) return;

      // 200%表示中の全体同期パン（Space押しっぱなし、または手のひら移動ONかつ資料独立モードOFF）を優先
      if (
        view.zoom > 1 &&
        (isSpacePanActive ||
          (isViewportPanActive && !isTransformModeRef.current))
      ) {
        return;
      }

      // B案：拡大・移動モード ON のときのみパン／ピンチを受け付ける
      if (isTransformModeRef.current) {
        const panPointers = activePanPointersRef.current;

        // ペン操作中の手のひらタッチを無視
        if (
          e.pointerType === 'touch' &&
          Array.from(panPointers.values()).some((p) => p.pointerType === 'pen')
        ) {
          return;
        }

        // マウス・ペン等の残留ポインタがあれば先に安全解除
        if (e.pointerType !== 'touch' && panPointers.size > 0) {
          finalizeReferencePan();
        }

        e.preventDefault();
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          // ignore
        }

        panPointers.set(e.pointerId, {
          x: e.clientX,
          y: e.clientY,
          pointerType: e.pointerType,
        });
        setIsPanning(true);
        return;
      }

      // 拡大・移動モード OFF：スポイト選択中のみ色抽出を実行
      if (!isEyedropperActive) return;

      clearLoupeFlashTimer();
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
      clearLoupeFlashTimer,
      finalizeReferencePan,
      finalizeReferenceSampling,
      isEyedropperActive,
      isSpacePanActive,
      isViewportPanActive,
      reference.url,
      sampleAtClientPoint,
      view.zoom,
    ]
  );

  const handleStagePointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      // 拡大・移動モード中のパン／ピンチ処理
      const panPointers = activePanPointersRef.current;
      if (panPointers.size > 0) {
        if (
          e.pointerType !== 'touch' &&
          e.buttons === 0 &&
          (panPointers.has(e.pointerId) ||
            Array.from(panPointers.values()).some(
              (p) => p.pointerType === e.pointerType
            ))
        ) {
          finalizeReferencePan();
          return;
        }

        const prevPointer = panPointers.get(e.pointerId);
        if (!prevPointer) return;

        const stage = refStageRef.current;
        if (!stage) return;
        const rect = stage.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) return;

        e.preventDefault();

        if (panPointers.size === 1) {
          const deltaStageX = (e.clientX - prevPointer.x) / rect.width;
          const deltaStageY = (e.clientY - prevPointer.y) / rect.height;
          panPointers.set(e.pointerId, {
            ...prevPointer,
            x: e.clientX,
            y: e.clientY,
          });

          const next = panReferenceTransform(
            transformRef.current,
            deltaStageX,
            deltaStageY,
            isFlippedHRef.current
          );
          transformRef.current = next;
          onChangeReferenceTransform(next);
          return;
        }

        // 2本指ピンチ＋移動
        const entries = Array.from(panPointers.entries());
        const [firstId, firstPt] = entries[0];
        const [secondId, secondPt] = entries[1];

        const prevMidX = (firstPt.x + secondPt.x) / 2;
        const prevMidY = (firstPt.y + secondPt.y) / 2;
        const prevDist = Math.hypot(
          secondPt.x - firstPt.x,
          secondPt.y - firstPt.y
        );

        panPointers.set(e.pointerId, {
          ...prevPointer,
          x: e.clientX,
          y: e.clientY,
        });

        const nextFirst = panPointers.get(firstId);
        const nextSecond = panPointers.get(secondId);
        if (!nextFirst || !nextSecond) return;

        const nextMidX = (nextFirst.x + nextSecond.x) / 2;
        const nextMidY = (nextFirst.y + nextSecond.y) / 2;
        const nextDist = Math.hypot(
          nextSecond.x - nextFirst.x,
          nextSecond.y - nextFirst.y
        );

        let next = panReferenceTransform(
          transformRef.current,
          (nextMidX - prevMidX) / rect.width,
          (nextMidY - prevMidY) / rect.height,
          isFlippedHRef.current
        );

        if (prevDist > 4 && nextDist > 4) {
          const anchorStageX = Math.max(
            0,
            Math.min(1, (nextMidX - rect.left) / rect.width)
          );
          const anchorStageY = Math.max(
            0,
            Math.min(1, (nextMidY - rect.top) / rect.height)
          );
          next = zoomReferenceTransformAt(
            next,
            next.scale * (nextDist / prevDist),
            anchorStageX,
            anchorStageY,
            isFlippedHRef.current
          );
        }

        transformRef.current = next;
        onChangeReferenceTransform(next);
        return;
      }

      // スポイト処理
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
    [
      finalizeReferencePan,
      finalizeReferenceSampling,
      onChangeReferenceTransform,
      sampleAtClientPoint,
    ]
  );

  const handleStagePointerUp = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      const panPointers = activePanPointersRef.current;
      if (panPointers.has(e.pointerId)) {
        panPointers.delete(e.pointerId);
        try {
          if (e.currentTarget.hasPointerCapture(e.pointerId)) {
            e.currentTarget.releasePointerCapture(e.pointerId);
          }
        } catch {
          // ignore
        }
        if (panPointers.size === 0) {
          setIsPanning(false);
        }
        return;
      }

      if (!isSamplingRef.current || activePointerIdRef.current !== e.pointerId) {
        return;
      }
      finalizeReferenceSampling({ clientX: e.clientX, clientY: e.clientY });
    },
    [finalizeReferenceSampling]
  );

  const handleStageLostPointerCapture = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      const panPointers = activePanPointersRef.current;
      if (panPointers.has(e.pointerId)) {
        panPointers.delete(e.pointerId);
        if (panPointers.size === 0) {
          setIsPanning(false);
        }
      }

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

  const handleStepZoom = useCallback(
    (direction: 1 | -1) => {
      const stepped =
        Math.round(
          (transformRef.current.scale + direction * REFERENCE_ZOOM_STEP) * 20
        ) / 20;
      const next = zoomReferenceTransformAt(
        transformRef.current,
        stepped,
        0.5,
        0.5,
        isFlippedHRef.current
      );
      transformRef.current = next;
      onChangeReferenceTransform(next);
    },
    [onChangeReferenceTransform]
  );

  const handleResetTransform = useCallback(() => {
    const reset = { ...DEFAULT_REFERENCE_TRANSFORM };
    transformRef.current = reset;
    onChangeReferenceTransform(reset);
  }, [onChangeReferenceTransform]);

  const handleStageDoubleClick = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      if (!isTransformModeRef.current || !reference.url) return;
      e.preventDefault();
      handleResetTransform();
    },
    [handleResetTransform, reference.url]
  );

  const handleToggleTransformMode = useCallback(() => {
    setIsTransformMode((prev) => {
      if (prev) {
        finalizeReferencePanRef.current();
      }
      return !prev;
    });
  }, []);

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

  const canViewportPan =
    view.zoom > 1 &&
    (isSpacePanActive || (isViewportPanActive && !isTransformMode));
  const canTransformReference = Boolean(
    isTransformMode && reference.url && !isSpacePanActive
  );
  const canSampleReference = Boolean(
    !isTransformMode && !canViewportPan && isEyedropperActive && reference.url
  );
  const isCompactStage = view.zoom < 0.6;
  const isViewportPanned = view.panX !== 0 || view.panY !== 0;
  const zoomPercent = Math.round(safeTransform.scale * 100);

  const sectionCursorClass = isViewportPanning
    ? 'touch-none cursor-grabbing'
    : canViewportPan
      ? 'touch-none cursor-grab'
      : '';

  const stageCursorClass = isViewportPanning
    ? 'touch-none cursor-grabbing'
    : canViewportPan
      ? 'touch-none cursor-grab'
      : canTransformReference
        ? safeTransform.scale > MIN_REFERENCE_SCALE
          ? isPanning
            ? 'touch-none cursor-grabbing'
            : 'touch-none cursor-grab'
          : 'touch-none cursor-zoom-in'
        : canSampleReference
          ? 'touch-none cursor-crosshair'
          : '';

  const stageStyle = {
    '--canvas-ratio': String(canvasSize.aspectRatio),
    '--canvas-zoom': String(view.zoom),
    aspectRatio: `${canvasSize.width} / ${canvasSize.height}`,
    touchAction:
      canTransformReference || canSampleReference || canViewportPan
        ? 'none'
        : undefined,
    transform: isViewportPanned
      ? `translate(${view.panX * 100}%, ${view.panY * 100}%)`
      : undefined,
    transformOrigin: 'center',
  } as React.CSSProperties;

  return (
    <section
      ref={sectionRef}
      aria-label="資料表示エリア"
      onDragEnter={handleDragEnter}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      onMouseDown={(e) => {
        if (e.button === 1 && view.zoom > 1) {
          e.preventDefault();
        }
      }}
      onPointerDown={handleSectionPointerDown}
      onPointerMove={handleSectionPointerMove}
      onPointerUp={handleSectionPointerUp}
      onPointerCancel={handleSectionPointerUp}
      onLostPointerCapture={handleSectionLostPointerCapture}
      className={`group relative flex h-full w-full min-h-0 min-w-0 items-center justify-center overflow-hidden ${
        view.isUiHidden ? 'p-0' : 'p-3 sm:p-4'
      } ${sectionCursorClass}`}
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
          onDoubleClick={handleStageDoubleClick}
          onContextMenu={
            canSampleReference || canTransformReference || canViewportPan
              ? (e) => e.preventDefault()
              : undefined
          }
          className={`stage-frame overflow-hidden transition-shadow duration-150 ${
            view.isUiHidden ? 'rounded-none' : 'rounded-[3px]'
          } ${stageCursorClass} ${
            isDragging
              ? 'ring-2 ring-[#4f8ef7] ring-offset-2 ring-offset-[#1e1e1e]'
              : canTransformReference
                ? 'bg-[#141416] shadow-[0_12px_36px_rgba(0,0,0,0.45)] ring-2 ring-[#4f8ef7]/85'
                : reference.url
                  ? view.isUiHidden
                    ? 'bg-[#141416]'
                    : 'bg-[#141416] shadow-[0_12px_36px_rgba(0,0,0,0.45)] ring-1 ring-white/[0.08]'
                  : 'border border-dashed border-white/18 bg-[#242426]'
          }`}
        >
          {reference.url ? (
            <>
              {/* 同期変換ラッパー（左右反転・グレースケール） */}
              <div
                className="pointer-events-none relative h-full w-full overflow-hidden"
                style={{
                  transform: view.isFlippedH ? 'scaleX(-1)' : undefined,
                  transformOrigin: 'center',
                  filter: view.isGrayscale ? 'grayscale(100%)' : undefined,
                }}
              >
                {/* 資料キャンバス独立の拡大・位置移動ラッパー */}
                <div
                  className={`pointer-events-none h-full w-full ${
                    isTransformMode ? 'will-change-transform' : ''
                  }`}
                  style={{
                    transform: isDefaultTransform
                      ? undefined
                      : `translate(${safeTransform.offsetX * 100}%, ${safeTransform.offsetY * 100}%) scale(${safeTransform.scale})`,
                    transformOrigin: 'center',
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
              </div>

              {/* グレースケール表示中もグリッドカラーを維持し、枠基準で固定配置 */}
              <GridOverlay
                visible={grid.visible}
                rows={grid.rows}
                cols={grid.cols}
                variant="reference"
                color={grid.referenceStyle.color}
                opacity={grid.referenceStyle.opacity}
              />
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
                <div
                  onPointerDown={(e) => e.stopPropagation()}
                  className="relative z-10 flex flex-col items-center gap-2"
                >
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
                    onPointerDown={(e) => e.stopPropagation()}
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
        </div>
      </div>

      {/* スポイト抽出色プレビュー（200%拡大時もペイン領域基準でクリップされず表示） */}
      {reference.url && (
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
      )}

      {/* ホバーまたはUI表示時の控えめな資料操作アクション（200%拡大時も常時視界内に固定） */}
      {reference.url && !view.isUiHidden && (
        <div
          onPointerDown={(e) => e.stopPropagation()}
          onDoubleClick={(e) => e.stopPropagation()}
          className="absolute top-2.5 left-2.5 z-30 flex items-center gap-1.5 opacity-85 transition-opacity duration-150 sm:opacity-0 sm:group-hover:opacity-100 sm:focus-within:opacity-100"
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
            <Replace className="h-3.5 w-3.5 shrink-0" />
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

      {/* B案：資料画像の拡大・表示位置移動（モード切替式コントロール・200%拡大時も常時視界内に固定） */}
      {reference.url && !view.isUiHidden && (
        <div
          onPointerDown={(e) => e.stopPropagation()}
          onDoubleClick={(e) => e.stopPropagation()}
          onWheel={(e) => e.stopPropagation()}
          className={`absolute bottom-2.5 left-2.5 z-30 max-w-[calc(100%-20px)] transition-opacity duration-150 ${
            isTransformMode
              ? 'opacity-100'
              : !isDefaultTransform
                ? 'opacity-90 sm:opacity-75 sm:group-hover:opacity-100 sm:focus-within:opacity-100'
                : 'opacity-85 sm:opacity-0 sm:group-hover:opacity-100 sm:focus-within:opacity-100'
          }`}
        >
          {isTransformMode ? (
            <div
              role="toolbar"
              aria-label="資料画像の拡大・位置移動操作"
              className="flex flex-wrap items-center gap-1 rounded-md border border-[#4f8ef7]/50 bg-[#1e1e1e]/94 p-1 shadow-xl backdrop-blur-md"
            >
              <button
                type="button"
                onClick={handleToggleTransformMode}
                aria-pressed={true}
                title="拡大・位置移動モードを終了してロック（Esc）"
                aria-label="拡大・位置移動モードを完了"
                className="flex h-7 items-center gap-1 rounded bg-[#4f8ef7] px-2 text-xs font-medium text-white transition-colors hover:bg-[#3f7ee8] whitespace-nowrap shrink-0"
              >
                <Check className="h-3.5 w-3.5 shrink-0" />
                <span>完了</span>
              </button>

              <span
                aria-hidden="true"
                className="mx-0.5 h-4 w-px bg-white/14"
              />

              <button
                type="button"
                onClick={() => handleStepZoom(-1)}
                disabled={safeTransform.scale <= MIN_REFERENCE_SCALE}
                title="資料を縮小"
                aria-label="資料を縮小"
                className="flex h-7 w-7 items-center justify-center rounded text-[#e5e5e5] transition-colors hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-35 shrink-0"
              >
                <Minus className="h-3.5 w-3.5" />
              </button>

              <span
                aria-live="polite"
                title="ドラッグで移動・ホイールで拡大縮小・ダブルクリックでリセット"
                className="font-mono-num tabular-nums min-w-[3rem] px-1 text-center text-xs font-medium text-[#f0f0f2] select-none whitespace-nowrap"
              >
                {zoomPercent}%
              </span>

              <button
                type="button"
                onClick={() => handleStepZoom(1)}
                disabled={safeTransform.scale >= MAX_REFERENCE_SCALE}
                title="資料を拡大"
                aria-label="資料を拡大"
                className="flex h-7 w-7 items-center justify-center rounded text-[#e5e5e5] transition-colors hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-35 shrink-0"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>

              <button
                type="button"
                onClick={handleResetTransform}
                disabled={isDefaultTransform}
                title="100%・中央へリセット（ダブルクリックでも可）"
                aria-label="資料の拡大・位置をリセット"
                className="flex h-7 w-7 items-center justify-center rounded text-[#c4c4c8] transition-colors hover:bg-white/10 hover:text-[#f0f0f2] disabled:cursor-not-allowed disabled:opacity-35 shrink-0"
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={handleToggleTransformMode}
              aria-pressed={false}
              title="資料画像の拡大・位置移動モードを開く（誤操作防止ロック中）"
              aria-label="資料画像の拡大・位置移動モードを開く"
              className={`flex h-8 items-center justify-center gap-1.5 rounded-md border border-white/14 bg-[#1e1e1e]/88 text-xs font-medium text-[#e5e5e5] backdrop-blur-md transition-colors hover:bg-[#2a2a2e] whitespace-nowrap ${
                isCompactStage && isDefaultTransform
                  ? 'w-8 px-0'
                  : 'px-2.5'
              }`}
            >
              <Move className="h-3.5 w-3.5 shrink-0 text-[#4f8ef7]" />
              {!isCompactStage && <span>拡大・移動</span>}
              {!isDefaultTransform && (
                <span className="font-mono-num tabular-nums text-[11px] text-[#a8c7fa]">
                  {zoomPercent}%
                </span>
              )}
            </button>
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
    </section>
  );
};
