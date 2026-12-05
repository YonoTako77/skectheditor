import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { WifiOff } from 'lucide-react';
import {
  AppState,
  BrushConfig,
  CanvasRefs,
  CanvasResizeMode,
  DrawingToolType,
  ExportMode,
  EyedropperSamplerHandle,
  GridConfig,
  GridStyle,
  HistoryEntry,
  LayerMeta,
  PaintToolType,
  PendingReferenceLoad,
  ReferenceTransform,
  ToolBrushPreset,
} from './types/app';
import {
  clampReferenceTransform,
  DEFAULT_REFERENCE_TRANSFORM,
} from './utils/referenceTransform';
import {
  clampPressureCurve,
  clampPressureMinSize,
  clampStabilizer,
  DEFAULT_PRESSURE_CURVE,
  DEFAULT_TOOL_PRESETS,
  isDrawingTool,
  isPaintTool,
  loadPressurePrefs,
  savePressurePrefs,
} from './utils/brushEngine';
import {
  clearAllLayerCanvases,
  createCustomCanvasSize,
  createLayerId,
  exportCompositePng,
  hasAnyDrawingContent,
  imageDataToOffscreenCanvas,
  loadImageDimensions,
  mergeLayerCanvases,
  normalizeCanvasSize,
  restoreLayerSnapshots,
  snapshotLayerCanvases,
} from './utils/canvasUtils';
import {
  blobToOffscreenCanvas,
  canvasToPngBlob,
  clearWorkspaceStorage,
  loadWorkspace,
  prepareReferenceBlobForStorage,
  ReferenceSaveAction,
  saveWorkspaceDiff,
} from './utils/workspaceStorage';
import {
  clampHistoryLimit,
  loadHistoryLimit,
  saveHistoryLimit,
  useHistory,
} from './hooks/useHistory';
import { useShortcuts } from './hooks/useShortcuts';
import { useShortcutConfig } from './hooks/useShortcutConfig';
import { studyTimerActions } from './hooks/useStudyTimer';
import { useOnlineStatus } from './hooks/usePWAInstall';
import { formatTooltipWithShortcut } from './utils/shortcuts';
import { ReferencePane } from './components/ReferencePane';
import { DrawingPane } from './components/DrawingPane';
import { FloatingToolbar } from './components/FloatingToolbar';
import { LayerPanel } from './components/LayerPanel';
import { ResizeConfirmModal } from './components/ResizeConfirmModal';
import { ResetConfirmModal } from './components/ResetConfirmModal';
import { CanvasSizeModal } from './components/CanvasSizeModal';
import { ShortcutModal } from './components/ShortcutModal';
import { StudyTimerOverlay } from './components/StudyTimer';
import { FocusQuickControls } from './components/FocusQuickControls';

const AUTO_SAVE_DEBOUNCE_MS = 850;
const MIN_CANVAS_ZOOM = 0.25;
const DEFAULT_CANVAS_ZOOM = 1;
const MAX_CANVAS_ZOOM = 2;
const ZOOM_SHORTCUT_STEP = 0.05;

function clampZoom(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_CANVAS_ZOOM;
  const clamped = Math.max(MIN_CANVAS_ZOOM, Math.min(MAX_CANVAS_ZOOM, value));
  return Math.round(clamped * 100) / 100;
}

function clampViewportPan(
  panX: number,
  panY: number,
  zoom: number
): { panX: number; panY: number } {
  if (!Number.isFinite(zoom) || zoom <= 1) {
    return { panX: 0, panY: 0 };
  }
  const maxPan = Math.min(0.45, ((zoom - 1) / (2 * zoom)) * 1.15);
  const nextX = Number.isFinite(panX)
    ? Math.max(-maxPan, Math.min(maxPan, panX))
    : 0;
  const nextY = Number.isFinite(panY)
    ? Math.max(-maxPan, Math.min(maxPan, panY))
    : 0;
  return {
    panX: Math.abs(nextX) < 1e-4 ? 0 : nextX,
    panY: Math.abs(nextY) < 1e-4 ? 0 : nextY,
  };
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  return target.isContentEditable;
}

function normalizeDrawingRotation(deg: number): number {
  if (!Number.isFinite(deg)) return 0;
  let normalized = Math.round(deg) % 360;
  if (normalized > 180) normalized -= 360;
  if (normalized < -180) normalized += 360;
  return normalized === 0 ? 0 : normalized;
}

interface InternalAppState extends AppState {
  toolPresets: Record<DrawingToolType, ToolBrushPreset>;
  lastPaintTool: PaintToolType;
}

function cloneDefaultPresets(): Record<DrawingToolType, ToolBrushPreset> {
  return {
    pen: { ...DEFAULT_TOOL_PRESETS.pen },
    watercolor: { ...DEFAULT_TOOL_PRESETS.watercolor },
    oil: { ...DEFAULT_TOOL_PRESETS.oil },
    eraser: { ...DEFAULT_TOOL_PRESETS.eraser },
  };
}

function createInitialState(): InternalAppState {
  const draftLayerId = createLayerId();
  const inkLayerId = createLayerId();
  const presets = cloneDefaultPresets();
  const pressurePrefs = loadPressurePrefs();

  return {
    canvasSize: {
      width: 1200,
      height: 900,
      aspectRatio: 1200 / 900,
    },
    reference: {
      url: null,
      naturalWidth: 0,
      naturalHeight: 0,
    },
    brush: {
      tool: 'pen',
      color: '#141414',
      size: presets.pen.size,
      opacity: presets.pen.opacity,
      stabilizer: presets.pen.stabilizer,
      mix: presets.oil.mix ?? 0.6,
      watercolorEdge: presets.watercolor.watercolorEdge ?? true,
      oilDryBrush: presets.oil.oilDryBrush ?? true,
      oilCanvasTexture: presets.oil.oilCanvasTexture ?? true,
      pressureEnabled: true,
      pressureCurve: pressurePrefs.pressureCurve,
      pressureMinSize: presets.pen.pressureMinSize,
      pressureSizeEnabled: presets.pen.pressureSizeEnabled,
      pressureOpacityEnabled: presets.pen.pressureOpacityEnabled,
      eraserPressureEnabled: pressurePrefs.eraserPressureEnabled,
    },
    toolPresets: presets,
    lastPaintTool: 'pen',
    layers: [
      {
        id: draftLayerId,
        name: '下描き',
        visible: true,
        opacity: 1,
      },
      {
        id: inkLayerId,
        name: '線画',
        visible: true,
        opacity: 1,
      },
    ],
    activeLayerId: draftLayerId,
    grid: {
      visible: false,
      rows: 4,
      cols: 4,
      referenceStyle: {
        color: '#ffffff',
        opacity: 0.72,
      },
      drawingStyle: {
        color: '#4f8ef7',
        opacity: 0.45,
      },
    },
    view: {
      layout: 'horizontal',
      zoom: DEFAULT_CANVAS_ZOOM,
      panX: 0,
      panY: 0,
      isFlippedH: false,
      isDrawingFlippedH: false,
      drawingRotation: 0,
      isGrayscale: false,
      isUiHidden: false,
      isReferenceHidden: false,
      referenceTransform: { ...DEFAULT_REFERENCE_TRANSFORM },
    },
    canUndo: false,
    canRedo: false,
  };
}

function buildBrushForTool(
  prev: InternalAppState,
  nextTool: BrushConfig['tool'],
  overrides?: Partial<BrushConfig>
): InternalAppState {
  const nextPresets: Record<DrawingToolType, ToolBrushPreset> = {
    ...prev.toolPresets,
  };

  // 切り替え前の描画ツール設定を個別記憶へ保存
  if (isDrawingTool(prev.brush.tool)) {
    nextPresets[prev.brush.tool] = {
      ...nextPresets[prev.brush.tool],
      size: prev.brush.size,
      opacity: prev.brush.opacity,
      stabilizer: prev.brush.stabilizer,
      pressureMinSize: prev.brush.pressureMinSize,
      pressureSizeEnabled: prev.brush.pressureSizeEnabled,
      pressureOpacityEnabled: prev.brush.pressureOpacityEnabled,
      ...(prev.brush.tool === 'oil'
        ? {
            mix: prev.brush.mix,
            oilDryBrush: prev.brush.oilDryBrush,
            oilCanvasTexture: prev.brush.oilCanvasTexture,
          }
        : {}),
      ...(prev.brush.tool === 'watercolor'
        ? { watercolorEdge: prev.brush.watercolorEdge }
        : {}),
    };
  }

  let nextBrush: BrushConfig = { ...prev.brush };

  if (nextTool !== prev.brush.tool && isDrawingTool(nextTool)) {
    const remembered = nextPresets[nextTool];
    nextBrush = {
      ...nextBrush,
      tool: nextTool,
      size: remembered.size,
      opacity: remembered.opacity,
      stabilizer: remembered.stabilizer,
      pressureMinSize: remembered.pressureMinSize,
      pressureSizeEnabled: remembered.pressureSizeEnabled,
      pressureOpacityEnabled: remembered.pressureOpacityEnabled,
      mix: remembered.mix ?? nextBrush.mix,
      watercolorEdge: remembered.watercolorEdge ?? nextBrush.watercolorEdge,
      oilDryBrush: remembered.oilDryBrush ?? nextBrush.oilDryBrush,
      oilCanvasTexture:
        remembered.oilCanvasTexture ?? nextBrush.oilCanvasTexture,
    };
  } else {
    nextBrush = {
      ...nextBrush,
      tool: nextTool,
    };
  }

  if (overrides) {
    nextBrush = { ...nextBrush, ...overrides };
  }

  nextBrush = {
    ...nextBrush,
    stabilizer: clampStabilizer(nextBrush.stabilizer),
    pressureCurve: clampPressureCurve(nextBrush.pressureCurve),
    pressureMinSize: clampPressureMinSize(nextBrush.pressureMinSize),
  };

  // 更新後の値も対象ツールの個別記憶へ反映
  if (isDrawingTool(nextBrush.tool)) {
    nextPresets[nextBrush.tool] = {
      ...nextPresets[nextBrush.tool],
      size: nextBrush.size,
      opacity: nextBrush.opacity,
      stabilizer: nextBrush.stabilizer,
      pressureMinSize: nextBrush.pressureMinSize,
      pressureSizeEnabled: nextBrush.pressureSizeEnabled,
      pressureOpacityEnabled: nextBrush.pressureOpacityEnabled,
      ...(nextBrush.tool === 'oil'
        ? {
            mix: nextBrush.mix,
            oilDryBrush: nextBrush.oilDryBrush,
            oilCanvasTexture: nextBrush.oilCanvasTexture,
          }
        : {}),
      ...(nextBrush.tool === 'watercolor'
        ? { watercolorEdge: nextBrush.watercolorEdge }
        : {}),
    };
  }

  const nextLastPaintTool = isPaintTool(nextBrush.tool)
    ? nextBrush.tool
    : prev.lastPaintTool;

  return {
    ...prev,
    brush: nextBrush,
    toolPresets: nextPresets,
    lastPaintTool: nextLastPaintTool,
  };
}

export default function App() {
  const [state, setState] = useState<InternalAppState>(() =>
    createInitialState()
  );
  const [isLayerPanelOpen, setIsLayerPanelOpen] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1024 : true
  );
  const [pendingLoad, setPendingLoad] = useState<PendingReferenceLoad | null>(
    null
  );
  const [isResetModalOpen, setIsResetModalOpen] = useState(false);
  const [isCanvasSizeModalOpen, setIsCanvasSizeModalOpen] = useState(false);
  const [canvasSizeModalHasDrawing, setCanvasSizeModalHasDrawing] =
    useState(false);
  const [isShortcutModalOpen, setIsShortcutModalOpen] = useState(false);
  const [isFocusLayerPanelOpen, setIsFocusLayerPanelOpen] = useState(false);
  const [isPanMode, setIsPanMode] = useState(false);
  const [isSpacePanActive, setIsSpacePanActive] = useState(false);
  const [isStraightLineHeld, setIsStraightLineHeld] = useState(false);
  const focusLayerPanelRef = useRef<HTMLElement | null>(null);
  const focusLayerTriggerRef = useRef<HTMLButtonElement | null>(null);
  const shortcuts = useShortcutConfig();
  const [restoreRevision, setRestoreRevision] = useState(0);
  const [thumbnailVersions, setThumbnailVersions] = useState<
    Record<string, number>
  >({});

  const bumpLayerThumbnails = useCallback((layerIds: string[]) => {
    if (layerIds.length === 0) return;
    setThumbnailVersions((prev) => {
      const next = { ...prev };
      for (const id of layerIds) {
        next[id] = (next[id] ?? 0) + 1;
      }
      return next;
    });
  }, []);

  const canvasRefs = useRef<CanvasRefs>({
    layerCanvases: new Map<string, HTMLCanvasElement>(),
    layerSnapshots: new Map<string, ImageData>(),
    undoStack: [],
    redoStack: [],
  });

  const pendingRestoreSnapshotsRef = useRef<{
    snapshots: Map<string, HTMLCanvasElement>;
    mode: 'fit' | 'crop';
  } | null>(null);
  const isCustomCanvasSizeRef = useRef<boolean>(false);
  const layerCounterRef = useRef<number>(1);
  const currentRefUrlRef = useRef<string | null>(null);
  const currentRefBlobRef = useRef<Blob | null>(null);
  const lastPointerPosRef = useRef<{ clientX: number; clientY: number } | null>(
    null
  );
  const referenceEyedropperRef = useRef<EyedropperSamplerHandle | null>(null);
  const drawingEyedropperRef = useRef<EyedropperSamplerHandle | null>(null);

  // IndexedDB 差分自動保存・復元管理用Ref
  const latestStateRef = useRef<InternalAppState>(state);
  latestStateRef.current = state;
  const isHydratedRef = useRef<boolean>(false);
  const hasUserMutatedBeforeHydrationRef = useRef<boolean>(false);
  const skipNextMetaSaveRef = useRef<boolean>(false);
  const dirtyLayerIdsRef = useRef<Set<string>>(new Set());
  const removedLayerIdsRef = useRef<Set<string>>(new Set());
  const referenceDirtyRef = useRef<'unchanged' | 'set' | 'clear'>('unchanged');
  const saveTimerRef = useRef<number | null>(null);
  const saveInFlightRef = useRef<boolean>(false);
  const pendingSaveAfterFlightRef = useRef<boolean>(false);

  const isOnline = useOnlineStatus();
  const [historyLimit, setHistoryLimit] = useState<number>(() =>
    loadHistoryLimit()
  );
  const [historyCounts, setHistoryCounts] = useState<{
    undo: number;
    redo: number;
  }>({ undo: 0, redo: 0 });

  const handleChangeHistoryLimit = useCallback((nextLimit: number) => {
    const clamped = clampHistoryLimit(nextLimit);
    setHistoryLimit(clamped);
    saveHistoryLimit(clamped);
  }, []);

  const handleAvailabilityChange = useCallback(
    (
      canUndo: boolean,
      canRedo: boolean,
      undoCount: number,
      redoCount: number
    ) => {
      setHistoryCounts((prev) =>
        prev.undo === undoCount && prev.redo === redoCount
          ? prev
          : { undo: undoCount, redo: redoCount }
      );
      setState((prev) => {
        if (prev.canUndo === canUndo && prev.canRedo === canRedo) return prev;
        return { ...prev, canUndo, canRedo };
      });
    },
    []
  );

  const { pushHistory, undo, redo, clearHistory, removeLayerHistory } =
    useHistory({
      canvasRefs,
      maxSteps: historyLimit,
      onAvailabilityChange: handleAvailabilityChange,
    });

  const flushWorkspaceSave = useCallback(async () => {
    if (!isHydratedRef.current) return;

    if (saveInFlightRef.current) {
      pendingSaveAfterFlightRef.current = true;
      return;
    }

    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }

    saveInFlightRef.current = true;
    try {
      const snapshot = latestStateRef.current;
      const dirtyIds = Array.from(dirtyLayerIdsRef.current);
      dirtyLayerIdsRef.current.clear();

      const removedIds = Array.from(removedLayerIdsRef.current);
      removedLayerIdsRef.current.clear();

      const refDirty = referenceDirtyRef.current;
      referenceDirtyRef.current = 'unchanged';

      const activeLayerIdSet = new Set(snapshot.layers.map((l) => l.id));
      const dirtyLayerBlobs = new Map<string, Blob>();

      await Promise.all(
        dirtyIds.map(async (layerId) => {
          if (!activeLayerIdSet.has(layerId)) return;
          const canvas = canvasRefs.current.layerCanvases.get(layerId);
          if (!canvas) return;
          const blob = await canvasToPngBlob(canvas);
          if (blob) {
            dirtyLayerBlobs.set(layerId, blob);
          }
        })
      );

      let referenceAction: ReferenceSaveAction = { type: 'unchanged' };
      if (refDirty === 'set' && currentRefBlobRef.current) {
        const prepared = await prepareReferenceBlobForStorage(
          currentRefBlobRef.current
        );
        currentRefBlobRef.current = prepared;
        referenceAction = { type: 'set', blob: prepared };
      } else if (refDirty === 'clear') {
        referenceAction = { type: 'clear' };
      }

      await saveWorkspaceDiff({
        meta: {
          canvasSize: snapshot.canvasSize,
          layers: snapshot.layers,
          activeLayerId: snapshot.activeLayerId,
          brush: snapshot.brush,
          toolPresets: snapshot.toolPresets,
          lastPaintTool: snapshot.lastPaintTool,
          grid: snapshot.grid,
          view: {
            ...snapshot.view,
            panX: 0,
            panY: 0,
            isUiHidden: false,
            isReferenceHidden: false,
            drawingRotation: 0,
          },
          referenceMeta: snapshot.reference.url
            ? {
                naturalWidth: snapshot.reference.naturalWidth,
                naturalHeight: snapshot.reference.naturalHeight,
              }
            : null,
        },
        dirtyLayerBlobs,
        removedLayerIds: removedIds,
        referenceAction,
      });
    } finally {
      saveInFlightRef.current = false;
      if (pendingSaveAfterFlightRef.current) {
        pendingSaveAfterFlightRef.current = false;
        void flushWorkspaceSave();
      }
    }
  }, []);

  const scheduleWorkspaceSave = useCallback(() => {
    hasUserMutatedBeforeHydrationRef.current = true;
    if (!isHydratedRef.current) return;

    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
    }
    saveTimerRef.current = window.setTimeout(() => {
      saveTimerRef.current = null;
      void flushWorkspaceSave();
    }, AUTO_SAVE_DEBOUNCE_MS);
  }, [flushWorkspaceSave]);

  // 起動時にIndexedDBから前回の作業内容（レイヤー描画・資料画像・設定）を自動復元
  useEffect(() => {
    let cancelled = false;

    const hydrate = async () => {
      const restored = await loadWorkspace();
      if (cancelled) return;

      if (!restored || hasUserMutatedBeforeHydrationRef.current) {
        isHydratedRef.current = true;
        return;
      }

      const decodedLayers = new Map<string, HTMLCanvasElement>();
      await Promise.all(
        Array.from(restored.layerBlobs.entries()).map(async ([layerId, blob]) => {
          const decoded = await blobToOffscreenCanvas(
            blob,
            restored.meta.canvasSize.width,
            restored.meta.canvasSize.height
          );
          if (decoded) {
            decodedLayers.set(layerId, decoded);
          }
        })
      );

      if (cancelled || hasUserMutatedBeforeHydrationRef.current) {
        return;
      }

      let restoredRefUrl: string | null = null;
      if (restored.referenceBlob && restored.meta.referenceMeta) {
        restoredRefUrl = URL.createObjectURL(restored.referenceBlob);
        if (currentRefUrlRef.current) {
          URL.revokeObjectURL(currentRefUrlRef.current);
        }
        currentRefUrlRef.current = restoredRefUrl;
        currentRefBlobRef.current = restored.referenceBlob;
      } else {
        currentRefBlobRef.current = null;
      }

      // レイヤー連番カウンタを復元レイヤー名から同期
      let maxLayerNumber = 0;
      for (const layer of restored.meta.layers) {
        const match = /^レイヤー\s*(\d+)$/.exec(layer.name.trim());
        if (match) {
          maxLayerNumber = Math.max(maxLayerNumber, Number.parseInt(match[1], 10));
        }
      }
      layerCounterRef.current = Math.max(1, maxLayerNumber + 1);

      const fallback = createInitialState();
      const normalizeRestoredPreset = (
        tool: DrawingToolType
      ): ToolBrushPreset => {
        const base = fallback.toolPresets[tool];
        const saved = restored.meta.toolPresets?.[tool];
        return {
          ...base,
          ...saved,
          stabilizer: clampStabilizer(saved?.stabilizer ?? base.stabilizer),
          pressureMinSize: clampPressureMinSize(
            saved?.pressureMinSize ?? base.pressureMinSize
          ),
          pressureSizeEnabled:
            saved?.pressureSizeEnabled ?? base.pressureSizeEnabled,
          pressureOpacityEnabled:
            saved?.pressureOpacityEnabled ?? base.pressureOpacityEnabled,
        };
      };
      const mergedPresets: Record<DrawingToolType, ToolBrushPreset> = {
        pen: normalizeRestoredPreset('pen'),
        watercolor: normalizeRestoredPreset('watercolor'),
        oil: normalizeRestoredPreset('oil'),
        eraser: normalizeRestoredPreset('eraser'),
      };

      const validActiveLayerId = restored.meta.layers.some(
        (l) => l.id === restored.meta.activeLayerId
      )
        ? restored.meta.activeLayerId
        : restored.meta.layers[0].id;

      pendingRestoreSnapshotsRef.current = {
        snapshots: decodedLayers,
        mode: 'fit',
      };
      if (restoredRefUrl && restored.meta.referenceMeta) {
        const expected = normalizeCanvasSize(
          restored.meta.referenceMeta.naturalWidth,
          restored.meta.referenceMeta.naturalHeight
        );
        isCustomCanvasSizeRef.current =
          expected.width !== restored.meta.canvasSize.width ||
          expected.height !== restored.meta.canvasSize.height;
      } else {
        isCustomCanvasSizeRef.current =
          restored.meta.canvasSize.width !== 1200 ||
          restored.meta.canvasSize.height !== 900;
      }
      skipNextMetaSaveRef.current = true;
      isHydratedRef.current = true;

      const restoredTool = restored.meta.brush?.tool ?? fallback.brush.tool;
      const activeToolPreset = isDrawingTool(restoredTool)
        ? mergedPresets[restoredTool]
        : mergedPresets.pen;

      setState({
        canvasSize: restored.meta.canvasSize,
        reference:
          restoredRefUrl && restored.meta.referenceMeta
            ? {
                url: restoredRefUrl,
                naturalWidth: restored.meta.referenceMeta.naturalWidth,
                naturalHeight: restored.meta.referenceMeta.naturalHeight,
              }
            : fallback.reference,
        brush: {
          ...fallback.brush,
          ...restored.meta.brush,
          stabilizer: clampStabilizer(
            restored.meta.brush?.stabilizer ?? activeToolPreset.stabilizer
          ),
          pressureCurve: clampPressureCurve(
            restored.meta.brush?.pressureCurve ?? fallback.brush.pressureCurve
          ),
          pressureMinSize: clampPressureMinSize(
            restored.meta.brush?.pressureMinSize ??
              activeToolPreset.pressureMinSize
          ),
          pressureSizeEnabled:
            restored.meta.brush?.pressureSizeEnabled ??
            activeToolPreset.pressureSizeEnabled,
          pressureOpacityEnabled:
            restored.meta.brush?.pressureOpacityEnabled ??
            activeToolPreset.pressureOpacityEnabled,
          eraserPressureEnabled:
            restored.meta.brush?.eraserPressureEnabled ??
            fallback.brush.eraserPressureEnabled,
          oilDryBrush:
            restored.meta.brush?.oilDryBrush ?? fallback.brush.oilDryBrush,
          oilCanvasTexture:
            restored.meta.brush?.oilCanvasTexture ??
            fallback.brush.oilCanvasTexture,
        },
        toolPresets: mergedPresets,
        lastPaintTool: restored.meta.lastPaintTool ?? fallback.lastPaintTool,
        layers: restored.meta.layers,
        activeLayerId: validActiveLayerId,
        grid: {
          ...fallback.grid,
          ...restored.meta.grid,
          referenceStyle: {
            ...fallback.grid.referenceStyle,
            ...restored.meta.grid?.referenceStyle,
          },
          drawingStyle: {
            ...fallback.grid.drawingStyle,
            ...restored.meta.grid?.drawingStyle,
          },
        },
        view: {
          ...fallback.view,
          ...restored.meta.view,
          zoom: clampZoom(restored.meta.view?.zoom ?? fallback.view.zoom),
          panX: 0,
          panY: 0,
          isUiHidden: false,
          isReferenceHidden: false,
          drawingRotation: 0,
          referenceTransform:
            restoredRefUrl && restored.meta.referenceMeta
              ? clampReferenceTransform(restored.meta.view?.referenceTransform)
              : { ...DEFAULT_REFERENCE_TRANSFORM },
        },
        canUndo: false,
        canRedo: false,
      });
      setRestoreRevision((v) => v + 1);
      bumpLayerThumbnails(restored.meta.layers.map((l) => l.id));
    };

    void hydrate();

    return () => {
      cancelled = true;
    };
  }, [bumpLayerThumbnails]);

  // メタデータ（レイヤー構成・ブラシ・グリッド・表示設定）の変更をデバウンス自動保存
  useEffect(() => {
    if (!isHydratedRef.current) return;
    if (skipNextMetaSaveRef.current) {
      skipNextMetaSaveRef.current = false;
      return;
    }
    scheduleWorkspaceSave();
  }, [
    state.canvasSize,
    state.layers,
    state.activeLayerId,
    state.brush,
    state.toolPresets,
    state.lastPaintTool,
    state.grid,
    state.view.layout,
    state.view.zoom,
    state.view.isFlippedH,
    state.view.isDrawingFlippedH,
    state.view.isGrayscale,
    state.view.referenceTransform,
    scheduleWorkspaceSave,
  ]);

  // タブ非表示・ページ離脱時に未保存の差分を即時フラッシュ（iPad Safari対策含む）
  useEffect(() => {
    const flushIfPending = () => {
      const hasPending =
        saveTimerRef.current !== null ||
        dirtyLayerIdsRef.current.size > 0 ||
        removedLayerIdsRef.current.size > 0 ||
        referenceDirtyRef.current !== 'unchanged';
      if (hasPending) {
        void flushWorkspaceSave();
      }
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        flushIfPending();
      }
    };

    window.addEventListener('pagehide', flushIfPending);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      window.removeEventListener('pagehide', flushIfPending);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [flushWorkspaceSave]);

  // Canvasリサイズ直後・起動復元直後に退避済みレイヤー画像を同期的に再描画
  useLayoutEffect(() => {
    const pending = pendingRestoreSnapshotsRef.current;
    if (!pending) return;
    restoreLayerSnapshots(
      pending.snapshots,
      canvasRefs.current.layerCanvases,
      pending.mode
    );
    canvasRefs.current.layerSnapshots.clear();
    pendingRestoreSnapshotsRef.current = null;
  }, [state.canvasSize.width, state.canvasSize.height, restoreRevision]);

  // アンマウント時にタイマーおよびObjectURLを解放
  useEffect(() => {
    return () => {
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
      }
      if (currentRefUrlRef.current) {
        URL.revokeObjectURL(currentRefUrlRef.current);
      }
    };
  }, []);

  const commitReferenceLoad = useCallback(
    (load: PendingReferenceLoad, mode: 'keep-size' | 'keep' | 'clear') => {
      const currentState = latestStateRef.current;
      const dimensionsChanged =
        load.nextCanvasSize.width !== currentState.canvasSize.width ||
        load.nextCanvasSize.height !== currentState.canvasSize.height;

      if (mode === 'keep' && dimensionsChanged) {
        pendingRestoreSnapshotsRef.current = {
          snapshots: snapshotLayerCanvases(canvasRefs.current.layerCanvases),
          mode: 'fit',
        };
        clearHistory();
        for (const layer of currentState.layers) {
          dirtyLayerIdsRef.current.add(layer.id);
        }
        bumpLayerThumbnails(currentState.layers.map((l) => l.id));
      } else if (mode === 'clear') {
        clearAllLayerCanvases(canvasRefs.current.layerCanvases);
        clearHistory();
        for (const layer of currentState.layers) {
          dirtyLayerIdsRef.current.add(layer.id);
        }
        bumpLayerThumbnails(currentState.layers.map((l) => l.id));
      }

      if (mode === 'keep-size') {
        if (dimensionsChanged) {
          isCustomCanvasSizeRef.current = true;
        }
      } else {
        isCustomCanvasSizeRef.current = false;
      }

      if (currentRefUrlRef.current && currentRefUrlRef.current !== load.url) {
        URL.revokeObjectURL(currentRefUrlRef.current);
      }
      currentRefUrlRef.current = load.url;
      currentRefBlobRef.current = load.blob;
      referenceDirtyRef.current = 'set';

      setState((prev) => ({
        ...prev,
        canvasSize:
          mode === 'keep-size' ? prev.canvasSize : load.nextCanvasSize,
        reference: {
          url: load.url,
          naturalWidth: load.naturalWidth,
          naturalHeight: load.naturalHeight,
        },
        view: {
          ...prev.view,
          isReferenceHidden: false,
          referenceTransform: { ...DEFAULT_REFERENCE_TRANSFORM },
        },
      }));
      scheduleWorkspaceSave();
    },
    [bumpLayerThumbnails, clearHistory, scheduleWorkspaceSave]
  );

  const handleReferenceFile = useCallback(
    async (file: File) => {
      if (!file.type.startsWith('image/')) return;
      const objectUrl = URL.createObjectURL(file);

      try {
        const { width, height } = await loadImageDimensions(objectUrl);
        const nextCanvasSize = normalizeCanvasSize(width, height);
        const hasDrawing = hasAnyDrawingContent(
          canvasRefs.current.layerCanvases
        );
        const currentSize = latestStateRef.current.canvasSize;
        const dimensionsChanged =
          nextCanvasSize.width !== currentSize.width ||
          nextCanvasSize.height !== currentSize.height;

        const load: PendingReferenceLoad = {
          url: objectUrl,
          blob: file,
          naturalWidth: width,
          naturalHeight: height,
          nextCanvasSize,
          hasDrawing,
        };

        if (
          hasDrawing ||
          (isCustomCanvasSizeRef.current && dimensionsChanged)
        ) {
          setPendingLoad((prevPending) => {
            if (prevPending) {
              URL.revokeObjectURL(prevPending.url);
            }
            return load;
          });
        } else {
          commitReferenceLoad(load, 'clear');
        }
      } catch {
        URL.revokeObjectURL(objectUrl);
      }
    },
    [commitReferenceLoad]
  );

  const handleClearReference = useCallback(() => {
    if (currentRefUrlRef.current) {
      URL.revokeObjectURL(currentRefUrlRef.current);
      currentRefUrlRef.current = null;
    }
    currentRefBlobRef.current = null;
    referenceDirtyRef.current = 'clear';
    setState((prev) => ({
      ...prev,
      reference: {
        url: null,
        naturalWidth: 0,
        naturalHeight: 0,
      },
      view: {
        ...prev.view,
        referenceTransform: { ...DEFAULT_REFERENCE_TRANSFORM },
      },
    }));
    scheduleWorkspaceSave();
  }, [scheduleWorkspaceSave]);

  // Ctrl/Cmd + V でのクリップボード画像貼り付け
  useEffect(() => {
    const handlePaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (items) {
        for (const item of Array.from(items)) {
          if (item.type.startsWith('image/')) {
            const file = item.getAsFile();
            if (file) {
              e.preventDefault();
              void handleReferenceFile(file);
              return;
            }
          }
        }
      }

      const files = e.clipboardData?.files;
      if (files && files.length > 0) {
        const imgFile = Array.from(files).find((f) =>
          f.type.startsWith('image/')
        );
        if (imgFile) {
          e.preventDefault();
          void handleReferenceFile(imgFile);
        }
      }
    };

    window.addEventListener('paste', handlePaste);
    return () => window.removeEventListener('paste', handlePaste);
  }, [handleReferenceFile]);

  // ツール・表示設定ハンドラ
  const handleChangeBrush = useCallback((patch: Partial<BrushConfig>) => {
    setState((prev) => {
      const targetTool = patch.tool ?? prev.brush.tool;
      const { tool: _ignoredTool, ...rest } = patch;
      const next = buildBrushForTool(prev, targetTool, rest);
      if (
        patch.pressureCurve !== undefined ||
        patch.eraserPressureEnabled !== undefined
      ) {
        savePressurePrefs({
          pressureCurve: next.brush.pressureCurve,
          eraserPressureEnabled: next.brush.eraserPressureEnabled,
        });
      }
      return next;
    });
  }, []);

  const handleSelectColor = useCallback((hex: string) => {
    setState((prev) => {
      const targetTool = isPaintTool(prev.brush.tool)
        ? prev.brush.tool
        : prev.lastPaintTool;
      return buildBrushForTool(prev, targetTool, { color: hex });
    });
  }, []);

  const handleResetBrushPreset = useCallback(() => {
    setState((prev) => {
      if (!isDrawingTool(prev.brush.tool)) return prev;
      const defaults = DEFAULT_TOOL_PRESETS[prev.brush.tool];
      return buildBrushForTool(prev, prev.brush.tool, {
        size: defaults.size,
        opacity: defaults.opacity,
        stabilizer: defaults.stabilizer,
        pressureMinSize: defaults.pressureMinSize,
        pressureSizeEnabled: defaults.pressureSizeEnabled,
        pressureOpacityEnabled: defaults.pressureOpacityEnabled,
        ...(defaults.mix !== undefined ? { mix: defaults.mix } : {}),
        ...(defaults.watercolorEdge !== undefined
          ? { watercolorEdge: defaults.watercolorEdge }
          : {}),
        ...(defaults.oilDryBrush !== undefined
          ? { oilDryBrush: defaults.oilDryBrush }
          : {}),
        ...(defaults.oilCanvasTexture !== undefined
          ? { oilCanvasTexture: defaults.oilCanvasTexture }
          : {}),
      });
    });
  }, []);

  const handleResetPressureSettings = useCallback(() => {
    savePressurePrefs({
      pressureCurve: DEFAULT_PRESSURE_CURVE,
      eraserPressureEnabled: false,
    });
    setState((prev) => {
      const activeTool = prev.brush.tool;
      const defaults = isDrawingTool(activeTool)
        ? DEFAULT_TOOL_PRESETS[activeTool]
        : null;
      return buildBrushForTool(prev, activeTool, {
        pressureCurve: DEFAULT_PRESSURE_CURVE,
        eraserPressureEnabled: false,
        ...(defaults
          ? {
              pressureMinSize: defaults.pressureMinSize,
              pressureSizeEnabled: defaults.pressureSizeEnabled,
              pressureOpacityEnabled: defaults.pressureOpacityEnabled,
            }
          : {}),
      });
    });
  }, []);

  const handlePickColor = useCallback((hex: string, commit: boolean) => {
    setState((prev) => {
      const targetTool = commit ? prev.lastPaintTool : prev.brush.tool;
      return buildBrushForTool(prev, targetTool, { color: hex });
    });
  }, []);

  const handleChangeGrid = useCallback((patch: Partial<GridConfig>) => {
    setState((prev) => ({
      ...prev,
      grid: { ...prev.grid, ...patch },
    }));
  }, []);

  const handleChangeGridStyle = useCallback(
    (target: 'referenceStyle' | 'drawingStyle', patch: Partial<GridStyle>) => {
      setState((prev) => ({
        ...prev,
        grid: {
          ...prev.grid,
          visible:
            prev.grid.visible ||
            patch.opacity === undefined ||
            patch.opacity > 0,
          [target]: {
            ...prev.grid[target],
            ...patch,
          },
        },
      }));
    },
    []
  );

  const handleToggleLayout = useCallback(() => {
    setState((prev) => {
      if (prev.view.isReferenceHidden) return prev;
      return {
        ...prev,
        view: {
          ...prev.view,
          layout: prev.view.layout === 'horizontal' ? 'vertical' : 'horizontal',
        },
      };
    });
  }, []);

  const handleToggleReferencePane = useCallback(() => {
    setState((prev) => ({
      ...prev,
      view: {
        ...prev.view,
        isReferenceHidden: !prev.view.isReferenceHidden,
      },
    }));
  }, []);

  const handleChangeZoom = useCallback((nextZoom: number) => {
    const clamped = clampZoom(nextZoom);
    setState((prev) => {
      const nextPan = clampViewportPan(prev.view.panX, prev.view.panY, clamped);
      if (
        prev.view.zoom === clamped &&
        prev.view.panX === nextPan.panX &&
        prev.view.panY === nextPan.panY
      ) {
        return prev;
      }
      return {
        ...prev,
        view: {
          ...prev.view,
          zoom: clamped,
          panX: nextPan.panX,
          panY: nextPan.panY,
        },
      };
    });
  }, []);

  const handleZoomOut = useCallback(() => {
    setState((prev) => {
      const next = clampZoom(prev.view.zoom - ZOOM_SHORTCUT_STEP);
      const nextPan = clampViewportPan(prev.view.panX, prev.view.panY, next);
      if (
        prev.view.zoom === next &&
        prev.view.panX === nextPan.panX &&
        prev.view.panY === nextPan.panY
      ) {
        return prev;
      }
      return {
        ...prev,
        view: {
          ...prev.view,
          zoom: next,
          panX: nextPan.panX,
          panY: nextPan.panY,
        },
      };
    });
  }, []);

  const handleZoomIn = useCallback(() => {
    setState((prev) => {
      const next = clampZoom(prev.view.zoom + ZOOM_SHORTCUT_STEP);
      const nextPan = clampViewportPan(prev.view.panX, prev.view.panY, next);
      if (
        prev.view.zoom === next &&
        prev.view.panX === nextPan.panX &&
        prev.view.panY === nextPan.panY
      ) {
        return prev;
      }
      return {
        ...prev,
        view: {
          ...prev.view,
          zoom: next,
          panX: nextPan.panX,
          panY: nextPan.panY,
        },
      };
    });
  }, []);

  const handleZoomReset = useCallback(() => {
    setState((prev) => {
      if (
        prev.view.zoom === DEFAULT_CANVAS_ZOOM &&
        prev.view.panX === 0 &&
        prev.view.panY === 0
      ) {
        return prev;
      }
      return {
        ...prev,
        view: {
          ...prev.view,
          zoom: DEFAULT_CANVAS_ZOOM,
          panX: 0,
          panY: 0,
        },
      };
    });
  }, []);

  const handlePanViewport = useCallback(
    (deltaPanX: number, deltaPanY: number) => {
      setState((prev) => {
        if (prev.view.zoom <= 1) return prev;
        const nextPan = clampViewportPan(
          prev.view.panX + deltaPanX,
          prev.view.panY + deltaPanY,
          prev.view.zoom
        );
        if (
          prev.view.panX === nextPan.panX &&
          prev.view.panY === nextPan.panY
        ) {
          return prev;
        }
        return {
          ...prev,
          view: {
            ...prev.view,
            panX: nextPan.panX,
            panY: nextPan.panY,
          },
        };
      });
    },
    []
  );

  const handleResetViewportPan = useCallback(() => {
    setState((prev) => {
      if (prev.view.panX === 0 && prev.view.panY === 0) return prev;
      return {
        ...prev,
        view: {
          ...prev.view,
          panX: 0,
          panY: 0,
        },
      };
    });
  }, []);

  const handleTogglePanMode = useCallback(() => {
    setIsPanMode((prev) => {
      if (latestStateRef.current.view.zoom <= 1) return false;
      return !prev;
    });
  }, []);

  const handleChangeReferenceTransform = useCallback(
    (nextTransform: ReferenceTransform) => {
      const clamped = clampReferenceTransform(nextTransform);
      setState((prev) => {
        const cur = prev.view.referenceTransform;
        if (
          cur.scale === clamped.scale &&
          cur.offsetX === clamped.offsetX &&
          cur.offsetY === clamped.offsetY
        ) {
          return prev;
        }
        return {
          ...prev,
          view: {
            ...prev.view,
            referenceTransform: clamped,
          },
        };
      });
    },
    []
  );

  const handleToggleFlipH = useCallback(() => {
    setState((prev) => ({
      ...prev,
      view: { ...prev.view, isFlippedH: !prev.view.isFlippedH },
    }));
  }, []);

  const handleToggleDrawingFlipH = useCallback(() => {
    setState((prev) => ({
      ...prev,
      view: { ...prev.view, isDrawingFlippedH: !prev.view.isDrawingFlippedH },
    }));
  }, []);

  const handleRotateDrawingStep = useCallback((deltaDeg: number) => {
    setState((prev) => {
      const next = normalizeDrawingRotation(
        prev.view.drawingRotation + deltaDeg
      );
      if (next === prev.view.drawingRotation) return prev;
      return {
        ...prev,
        view: { ...prev.view, drawingRotation: next },
      };
    });
  }, []);

  const handleChangeDrawingRotation = useCallback((deg: number) => {
    const next = normalizeDrawingRotation(deg);
    setState((prev) => {
      if (next === prev.view.drawingRotation) return prev;
      return {
        ...prev,
        view: { ...prev.view, drawingRotation: next },
      };
    });
  }, []);

  const handleResetDrawingRotation = useCallback(() => {
    setState((prev) => {
      if (prev.view.drawingRotation === 0) return prev;
      return {
        ...prev,
        view: { ...prev.view, drawingRotation: 0 },
      };
    });
  }, []);

  const handleToggleGrayscale = useCallback(() => {
    setState((prev) => ({
      ...prev,
      view: { ...prev.view, isGrayscale: !prev.view.isGrayscale },
    }));
  }, []);

  const handleToggleFocusMode = useCallback(() => {
    setState((prev) => ({
      ...prev,
      view: { ...prev.view, isUiHidden: !prev.view.isUiHidden },
    }));
  }, []);

  const handleAdjustBrushSize = useCallback((delta: number) => {
    setState((prev) => {
      const nextSize = Math.max(1, Math.min(100, prev.brush.size + delta));
      return buildBrushForTool(prev, prev.brush.tool, { size: nextSize });
    });
  }, []);

  // レイヤー操作ハンドラ
  const handleAddLayer = useCallback(() => {
    const newId = createLayerId();
    const labelNumber = layerCounterRef.current++;
    const newLayer: LayerMeta = {
      id: newId,
      name: `レイヤー ${labelNumber}`,
      visible: true,
      opacity: 1,
    };

    setState((prev) => {
      const activeIdx = prev.layers.findIndex(
        (l) => l.id === prev.activeLayerId
      );
      const nextLayers = [...prev.layers];
      if (activeIdx >= 0) {
        nextLayers.splice(activeIdx + 1, 0, newLayer);
      } else {
        nextLayers.push(newLayer);
      }
      return {
        ...prev,
        layers: nextLayers,
        activeLayerId: newId,
      };
    });
  }, []);

  const handleDeleteLayer = useCallback(
    (layerId: string) => {
      const currentLayers = latestStateRef.current.layers;
      if (currentLayers.length <= 1) return;
      if (!currentLayers.some((l) => l.id === layerId)) return;

      setState((prev) => {
        if (prev.layers.length <= 1) return prev;
        const idx = prev.layers.findIndex((l) => l.id === layerId);
        if (idx === -1) return prev;
        const nextLayers = prev.layers.filter((l) => l.id !== layerId);
        let nextActiveId = prev.activeLayerId;
        if (prev.activeLayerId === layerId) {
          const fallbackIdx = Math.max(0, idx - 1);
          nextActiveId = nextLayers[fallbackIdx].id;
        }
        return {
          ...prev,
          layers: nextLayers,
          activeLayerId: nextActiveId,
        };
      });

      dirtyLayerIdsRef.current.delete(layerId);
      removedLayerIdsRef.current.add(layerId);
      removeLayerHistory(layerId);
      scheduleWorkspaceSave();
    },
    [removeLayerHistory, scheduleWorkspaceSave]
  );

  const handleSelectLayer = useCallback((layerId: string) => {
    setState((prev) => ({
      ...prev,
      activeLayerId: layerId,
    }));
  }, []);

  const handleToggleLayerVisibility = useCallback((layerId: string) => {
    setState((prev) => ({
      ...prev,
      layers: prev.layers.map((layer) =>
        layer.id === layerId ? { ...layer, visible: !layer.visible } : layer
      ),
    }));
  }, []);

  const handleChangeLayerOpacity = useCallback(
    (layerId: string, opacity: number) => {
      const clamped = Math.max(0, Math.min(1, opacity));
      setState((prev) => ({
        ...prev,
        layers: prev.layers.map((layer) =>
          layer.id === layerId ? { ...layer, opacity: clamped } : layer
        ),
      }));
    },
    []
  );

  const handleRenameLayer = useCallback((layerId: string, name: string) => {
    setState((prev) => ({
      ...prev,
      layers: prev.layers.map((layer) =>
        layer.id === layerId ? { ...layer, name } : layer
      ),
    }));
  }, []);

  const handleMoveLayer = useCallback(
    (layerId: string, direction: 'up' | 'down') => {
      setState((prev) => {
        const idx = prev.layers.findIndex((l) => l.id === layerId);
        if (idx === -1) return prev;
        // 配列の末尾が最前面（up = index + 1）、先頭が最背面（down = index - 1）
        const targetIdx = direction === 'up' ? idx + 1 : idx - 1;
        if (targetIdx < 0 || targetIdx >= prev.layers.length) return prev;

        const nextLayers = [...prev.layers];
        const [moved] = nextLayers.splice(idx, 1);
        nextLayers.splice(targetIdx, 0, moved);
        return {
          ...prev,
          layers: nextLayers,
        };
      });
    },
    []
  );

  const handleMergeDownLayer = useCallback(() => {
    const currentState = latestStateRef.current;
    const activeIdx = currentState.layers.findIndex(
      (l) => l.id === currentState.activeLayerId
    );
    if (activeIdx <= 0) return;

    const upperLayer = currentState.layers[activeIdx];
    const lowerLayer = currentState.layers[activeIdx - 1];
    // 非表示レイヤーを含む場合は誤消去・誤混入防止のため結合不可
    if (!upperLayer.visible || !lowerLayer.visible) return;

    const upperCanvas = canvasRefs.current.layerCanvases.get(upperLayer.id);
    const lowerCanvas = canvasRefs.current.layerCanvases.get(lowerLayer.id);
    if (!upperCanvas || !lowerCanvas) return;
    if (
      upperCanvas.width !== lowerCanvas.width ||
      upperCanvas.height !== lowerCanvas.height
    ) {
      return;
    }

    const upperCtx = upperCanvas.getContext('2d');
    const lowerCtx = lowerCanvas.getContext('2d');
    if (!upperCtx || !lowerCtx) return;

    const upperBefore = upperCtx.getImageData(
      0,
      0,
      upperCanvas.width,
      upperCanvas.height
    );
    const lowerBefore = lowerCtx.getImageData(
      0,
      0,
      lowerCanvas.width,
      lowerCanvas.height
    );

    // 両レイヤーの不透明度を焼き込み合成し、結合前後の見た目を完全一致させる
    const mergedCanvas = mergeLayerCanvases(
      lowerCanvas,
      lowerLayer.opacity,
      upperCanvas,
      upperLayer.opacity
    );

    lowerCtx.save();
    lowerCtx.globalCompositeOperation = 'source-over';
    lowerCtx.globalAlpha = 1;
    lowerCtx.clearRect(0, 0, lowerCanvas.width, lowerCanvas.height);
    lowerCtx.drawImage(mergedCanvas, 0, 0);
    lowerCtx.restore();

    const lowerAfter = lowerCtx.getImageData(
      0,
      0,
      lowerCanvas.width,
      lowerCanvas.height
    );

    const lowerLayerAfter: LayerMeta = {
      ...lowerLayer,
      opacity: 1,
      visible: true,
    };

    pushHistory({
      kind: 'merge-down',
      upperLayer: { ...upperLayer },
      upperIndex: activeIdx,
      upperBefore,
      lowerLayerBefore: { ...lowerLayer },
      lowerLayerAfter,
      lowerBefore,
      lowerAfter,
    });

    setState((prev) => {
      const nextLayers = prev.layers
        .filter((l) => l.id !== upperLayer.id)
        .map((l) => (l.id === lowerLayer.id ? lowerLayerAfter : l));
      return {
        ...prev,
        layers: nextLayers,
        activeLayerId: lowerLayer.id,
      };
    });

    dirtyLayerIdsRef.current.add(lowerLayer.id);
    dirtyLayerIdsRef.current.delete(upperLayer.id);
    removedLayerIdsRef.current.add(upperLayer.id);
    bumpLayerThumbnails([lowerLayer.id]);
    scheduleWorkspaceSave();
  }, [bumpLayerThumbnails, pushHistory, scheduleWorkspaceSave]);

  const handleStrokeComplete = useCallback(
    (entry: HistoryEntry) => {
      pushHistory(entry);
      if (entry.kind !== 'merge-down') {
        dirtyLayerIdsRef.current.add(entry.layerId);
        bumpLayerThumbnails([entry.layerId]);
        scheduleWorkspaceSave();
      }
    },
    [bumpLayerThumbnails, pushHistory, scheduleWorkspaceSave]
  );

  const handleUndo = useCallback(() => {
    const result = undo();
    if (!result) return;

    if (result.type === 'stroke') {
      dirtyLayerIdsRef.current.add(result.layerId);
      bumpLayerThumbnails([result.layerId]);
      scheduleWorkspaceSave();
      return;
    }

    if (result.type === 'undo-merge-down') {
      const { entry } = result;
      const snapshots = new Map<string, HTMLCanvasElement>();
      snapshots.set(
        entry.lowerLayerBefore.id,
        imageDataToOffscreenCanvas(entry.lowerBefore)
      );
      snapshots.set(
        entry.upperLayer.id,
        imageDataToOffscreenCanvas(entry.upperBefore)
      );
      pendingRestoreSnapshotsRef.current = {
        snapshots,
        mode: 'fit',
      };

      setState((prev) => {
        const lowerIdx = prev.layers.findIndex(
          (l) => l.id === entry.lowerLayerBefore.id
        );
        if (lowerIdx === -1) return prev;

        const nextLayers = prev.layers.map((l) =>
          l.id === entry.lowerLayerBefore.id
            ? { ...entry.lowerLayerBefore }
            : l
        );
        if (!nextLayers.some((l) => l.id === entry.upperLayer.id)) {
          nextLayers.splice(lowerIdx + 1, 0, { ...entry.upperLayer });
        }

        return {
          ...prev,
          layers: nextLayers,
          activeLayerId: entry.upperLayer.id,
        };
      });
      setRestoreRevision((v) => v + 1);

      removedLayerIdsRef.current.delete(entry.upperLayer.id);
      dirtyLayerIdsRef.current.add(entry.upperLayer.id);
      dirtyLayerIdsRef.current.add(entry.lowerLayerBefore.id);
      bumpLayerThumbnails([entry.lowerLayerBefore.id, entry.upperLayer.id]);
      scheduleWorkspaceSave();
    }
  }, [bumpLayerThumbnails, scheduleWorkspaceSave, undo]);

  const handleRedo = useCallback(() => {
    const result = redo();
    if (!result) return;

    if (result.type === 'stroke') {
      dirtyLayerIdsRef.current.add(result.layerId);
      bumpLayerThumbnails([result.layerId]);
      scheduleWorkspaceSave();
      return;
    }

    if (result.type === 'redo-merge-down') {
      const { entry } = result;
      setState((prev) => {
        const nextLayers = prev.layers
          .filter((l) => l.id !== entry.upperLayer.id)
          .map((l) =>
            l.id === entry.lowerLayerAfter.id
              ? { ...entry.lowerLayerAfter }
              : l
          );
        return {
          ...prev,
          layers: nextLayers,
          activeLayerId: entry.lowerLayerAfter.id,
        };
      });

      dirtyLayerIdsRef.current.delete(entry.upperLayer.id);
      removedLayerIdsRef.current.add(entry.upperLayer.id);
      dirtyLayerIdsRef.current.add(entry.lowerLayerAfter.id);
      bumpLayerThumbnails([entry.lowerLayerAfter.id]);
      scheduleWorkspaceSave();
    }
  }, [bumpLayerThumbnails, redo, scheduleWorkspaceSave]);

  const handleClearLayer = useCallback(
    (layerId: string) => {
      const canvas = canvasRefs.current.layerCanvases.get(layerId);
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const cached = canvasRefs.current.layerSnapshots.get(layerId);
      const before =
        cached &&
        cached.width === canvas.width &&
        cached.height === canvas.height
          ? cached
          : ctx.getImageData(0, 0, canvas.width, canvas.height);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      const after = new ImageData(canvas.width, canvas.height);

      pushHistory({ layerId, before, after });
      dirtyLayerIdsRef.current.add(layerId);
      bumpLayerThumbnails([layerId]);
      scheduleWorkspaceSave();
    },
    [bumpLayerThumbnails, pushHistory, scheduleWorkspaceSave]
  );

  const handleConfirmResetWorkspace = useCallback(() => {
    setIsResetModalOpen(false);

    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }

    if (currentRefUrlRef.current) {
      URL.revokeObjectURL(currentRefUrlRef.current);
      currentRefUrlRef.current = null;
    }
    currentRefBlobRef.current = null;
    dirtyLayerIdsRef.current.clear();
    removedLayerIdsRef.current.clear();
    referenceDirtyRef.current = 'unchanged';
    pendingRestoreSnapshotsRef.current = null;
    isCustomCanvasSizeRef.current = false;

    clearAllLayerCanvases(canvasRefs.current.layerCanvases);
    clearHistory();
    layerCounterRef.current = 1;

    const freshDraftId = createLayerId();
    const freshInkId = createLayerId();

    // 描画・資料・キャンバスサイズは初期化しつつ、ブラシ・グリッド・レイアウト環境設定は引き継ぐ
    skipNextMetaSaveRef.current = true;
    setState((prev) => ({
      ...prev,
      canvasSize: {
        width: 1200,
        height: 900,
        aspectRatio: 1200 / 900,
      },
      reference: {
        url: null,
        naturalWidth: 0,
        naturalHeight: 0,
      },
      layers: [
        {
          id: freshDraftId,
          name: '下描き',
          visible: true,
          opacity: 1,
        },
        {
          id: freshInkId,
          name: '線画',
          visible: true,
          opacity: 1,
        },
      ],
      activeLayerId: freshDraftId,
      view: {
        ...prev.view,
        zoom: DEFAULT_CANVAS_ZOOM,
        panX: 0,
        panY: 0,
        isFlippedH: false,
        isDrawingFlippedH: false,
        drawingRotation: 0,
        isGrayscale: false,
        isUiHidden: false,
        isReferenceHidden: false,
        referenceTransform: { ...DEFAULT_REFERENCE_TRANSFORM },
      },
      canUndo: false,
      canRedo: false,
    }));
    setIsPanMode(false);
    setThumbnailVersions({});

    void clearWorkspaceStorage().then(() => {
      scheduleWorkspaceSave();
    });
  }, [clearHistory, scheduleWorkspaceSave]);

  const handleOpenCanvasSizeModal = useCallback(() => {
    setCanvasSizeModalHasDrawing(
      hasAnyDrawingContent(canvasRefs.current.layerCanvases)
    );
    setIsCanvasSizeModalOpen(true);
  }, []);

  const handleApplyCanvasSize = useCallback(
    (nextWidth: number, nextHeight: number, mode: CanvasResizeMode) => {
      setIsCanvasSizeModalOpen(false);
      const currentState = latestStateRef.current;
      const nextCanvasSize = createCustomCanvasSize(nextWidth, nextHeight);
      const dimensionsChanged =
        nextCanvasSize.width !== currentState.canvasSize.width ||
        nextCanvasSize.height !== currentState.canvasSize.height;

      if (!dimensionsChanged) return;

      if (mode === 'clear') {
        clearAllLayerCanvases(canvasRefs.current.layerCanvases);
      } else {
        pendingRestoreSnapshotsRef.current = {
          snapshots: snapshotLayerCanvases(canvasRefs.current.layerCanvases),
          mode,
        };
      }

      clearHistory();
      for (const layer of currentState.layers) {
        dirtyLayerIdsRef.current.add(layer.id);
      }
      bumpLayerThumbnails(currentState.layers.map((l) => l.id));

      if (
        currentState.reference.url &&
        currentState.reference.naturalWidth > 0 &&
        currentState.reference.naturalHeight > 0
      ) {
        const refNormalized = normalizeCanvasSize(
          currentState.reference.naturalWidth,
          currentState.reference.naturalHeight
        );
        isCustomCanvasSizeRef.current =
          refNormalized.width !== nextCanvasSize.width ||
          refNormalized.height !== nextCanvasSize.height;
      } else {
        isCustomCanvasSizeRef.current = true;
      }

      setState((prev) => ({
        ...prev,
        canvasSize: nextCanvasSize,
      }));
      setRestoreRevision((v) => v + 1);
      scheduleWorkspaceSave();
    },
    [bumpLayerThumbnails, clearHistory, scheduleWorkspaceSave]
  );

  const handleExportPng = useCallback(
    (mode: ExportMode) => {
      void exportCompositePng(
        state.layers,
        canvasRefs.current.layerCanvases,
        state.canvasSize,
        {
          mode,
          referenceUrl: state.reference.url,
          view: state.view,
          grid: state.grid,
        }
      );
    },
    [
      state.canvasSize,
      state.grid,
      state.layers,
      state.reference.url,
      state.view,
    ]
  );

  const isAnyModalOpen =
    Boolean(pendingLoad) ||
    isResetModalOpen ||
    isCanvasSizeModalOpen ||
    isShortcutModalOpen;

  // 100%以下へ戻したときやUI非表示時は手のひら移動モードを自動解除
  useEffect(() => {
    if (state.view.zoom <= 1 || state.view.isUiHidden) {
      setIsPanMode(false);
    }
  }, [state.view.zoom, state.view.isUiHidden]);

  // 手のひら移動モード中に Escape で解除
  useEffect(() => {
    if (!isPanMode || isAnyModalOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setIsPanMode(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isPanMode, isAnyModalOpen]);

  // 100%超え拡大中のみ Space 押しっぱなしで一時手のひら移動（Spaceがショートカット割当済みの場合は干渉させない）
  const isSpaceBoundToShortcut = Object.values(shortcuts).includes('space');
  useEffect(() => {
    if (state.view.zoom <= 1 || isAnyModalOpen || isSpaceBoundToShortcut) {
      setIsSpacePanActive(false);
      return;
    }

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.code !== 'Space' || e.ctrlKey || e.metaKey || e.altKey) return;
      if (isEditableTarget(e.target)) return;
      e.preventDefault();
      if (!e.repeat) {
        setIsSpacePanActive(true);
      }
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        setIsSpacePanActive(false);
      }
    };

    const handleClear = () => {
      setIsSpacePanActive(false);
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        setIsSpacePanActive(false);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    window.addEventListener('blur', handleClear);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
      window.removeEventListener('blur', handleClear);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      setIsSpacePanActive(false);
    };
  }, [state.view.zoom, isAnyModalOpen, isSpaceBoundToShortcut]);

  // UI再表示時はフォーカス用オーバーレイレイヤーパネルを閉じる
  useEffect(() => {
    if (!state.view.isUiHidden) {
      setIsFocusLayerPanelOpen(false);
    }
  }, [state.view.isUiHidden]);

  // フォーカス用オーバーレイレイヤーパネルの枠外タップ／Esc閉じ
  useEffect(() => {
    if (!state.view.isUiHidden || !isFocusLayerPanelOpen || isAnyModalOpen) {
      return;
    }
    const handleOutsidePointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (
        focusLayerPanelRef.current &&
        !focusLayerPanelRef.current.contains(target) &&
        (!focusLayerTriggerRef.current ||
          !focusLayerTriggerRef.current.contains(target))
      ) {
        setIsFocusLayerPanelOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setIsFocusLayerPanelOpen(false);
      }
    };
    window.addEventListener('pointerdown', handleOutsidePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('pointerdown', handleOutsidePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [state.view.isUiHidden, isFocusLayerPanelOpen, isAnyModalOpen]);

  // スポイトショートカット即時実行用のグローバルポインタ座標追跡（マウス／ペンのみ）
  useEffect(() => {
    const handlePointerTrack = (e: PointerEvent) => {
      if (e.pointerType === 'touch') {
        lastPointerPosRef.current = null;
        return;
      }
      lastPointerPosRef.current = { clientX: e.clientX, clientY: e.clientY };
    };

    const handleClearPointer = () => {
      lastPointerPosRef.current = null;
    };

    const handleWindowMouseOut = (e: MouseEvent) => {
      if (!e.relatedTarget) {
        lastPointerPosRef.current = null;
      }
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        lastPointerPosRef.current = null;
      }
    };

    window.addEventListener('pointermove', handlePointerTrack, { passive: true });
    window.addEventListener('pointerdown', handlePointerTrack, { passive: true });
    window.addEventListener('mouseout', handleWindowMouseOut);
    window.addEventListener('blur', handleClearPointer);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      window.removeEventListener('pointermove', handlePointerTrack);
      window.removeEventListener('pointerdown', handlePointerTrack);
      window.removeEventListener('mouseout', handleWindowMouseOut);
      window.removeEventListener('blur', handleClearPointer);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, []);

  const handleTriggerEyedropperShortcut = useCallback(() => {
    const pos = lastPointerPosRef.current;
    if (pos) {
      if (
        drawingEyedropperRef.current?.sampleAtClientPoint(
          pos.clientX,
          pos.clientY
        )
      ) {
        referenceEyedropperRef.current?.hideLoupe();
        return;
      }

      if (
        !latestStateRef.current.view.isReferenceHidden &&
        referenceEyedropperRef.current?.sampleAtClientPoint(
          pos.clientX,
          pos.clientY
        )
      ) {
        drawingEyedropperRef.current?.hideLoupe();
        return;
      }
    }

    // キャンバス外・UI上・タッチ直後などは従来のスポイトツールへフォールバック切替
    handleChangeBrush({ tool: 'eyedropper' });
  }, [handleChangeBrush]);

  // キーボードショートカット登録
  useShortcuts({
    disabled: isAnyModalOpen,
    canUndo: state.canUndo,
    canRedo: state.canRedo,
    onSelectPen: () => handleChangeBrush({ tool: 'pen' }),
    onSelectWatercolor: () => handleChangeBrush({ tool: 'watercolor' }),
    onSelectOil: () => handleChangeBrush({ tool: 'oil' }),
    onSelectEraser: () => handleChangeBrush({ tool: 'eraser' }),
    onSelectEyedropper: handleTriggerEyedropperShortcut,
    onTogglePressure: () =>
      handleChangeBrush({
        pressureEnabled: !latestStateRef.current.brush.pressureEnabled,
      }),
    onToggleGrid: () =>
      setState((prev) => ({
        ...prev,
        grid: { ...prev.grid, visible: !prev.grid.visible },
      })),
    onToggleFlipH: handleToggleFlipH,
    onToggleDrawingFlipH: handleToggleDrawingFlipH,
    onRotateDrawingLeft: () => handleRotateDrawingStep(-15),
    onRotateDrawingRight: () => handleRotateDrawingStep(15),
    onResetDrawingRotation: handleResetDrawingRotation,
    onToggleGrayscale: handleToggleGrayscale,
    onToggleLayout: handleToggleLayout,
    onToggleReferencePane: handleToggleReferencePane,
    onToggleFocusMode: handleToggleFocusMode,
    onToggleLayerPanel: () => {
      if (latestStateRef.current.view.isUiHidden) {
        setIsFocusLayerPanelOpen((prev) => !prev);
      } else {
        setIsLayerPanelOpen((prev) => !prev);
      }
    },
    onToggleTimer: studyTimerActions.toggle,
    onUndo: handleUndo,
    onRedo: handleRedo,
    onAdjustBrushSize: handleAdjustBrushSize,
    onStraightLineHoldChange: setIsStraightLineHeld,
    onZoomIn: handleZoomIn,
    onZoomOut: handleZoomOut,
    onZoomReset: handleZoomReset,
  });

  return (
    <div className="relative flex h-[100dvh] w-full flex-col overflow-hidden bg-[#1e1e1e] text-[#e5e5e5]">
      {/* 上部ツールバー（フォーカスモード時は非表示） */}
      {!state.view.isUiHidden && (
        <FloatingToolbar
          canvasSize={state.canvasSize}
          hasReference={Boolean(state.reference.url)}
          brush={state.brush}
          grid={state.grid}
          view={state.view}
          canUndo={state.canUndo}
          canRedo={state.canRedo}
          undoCount={historyCounts.undo}
          redoCount={historyCounts.redo}
          historyLimit={historyLimit}
          layerCount={state.layers.length}
          isLayerPanelOpen={isLayerPanelOpen}
          onChangeBrush={handleChangeBrush}
          onSelectColor={handleSelectColor}
          onResetBrushPreset={handleResetBrushPreset}
          onResetPressureSettings={handleResetPressureSettings}
          onChangeGrid={handleChangeGrid}
          onChangeGridStyle={handleChangeGridStyle}
          onToggleLayout={handleToggleLayout}
          onToggleReferencePane={handleToggleReferencePane}
          onChangeZoom={handleChangeZoom}
          onToggleFlipH={handleToggleFlipH}
          onToggleGrayscale={handleToggleGrayscale}
          onToggleFocusMode={handleToggleFocusMode}
          onToggleLayerPanel={() => setIsLayerPanelOpen((prev) => !prev)}
          onUndo={handleUndo}
          onRedo={handleRedo}
          onChangeHistoryLimit={handleChangeHistoryLimit}
          onExportPng={handleExportPng}
          onOpenCanvasSize={handleOpenCanvasSizeModal}
          onRequestResetWorkspace={() => setIsResetModalOpen(true)}
          onOpenShortcuts={() => setIsShortcutModalOpen(true)}
        />
      )}

      {/* メイン領域：2ペインワークスペース + レイヤーパネル */}
      <div
        className={`relative isolate z-0 flex min-h-0 flex-1 overflow-hidden ${
          state.view.isUiHidden ? 'safe-area-inset' : 'safe-area-workspace'
        }`}
      >
        <main
          className={`grid min-h-0 min-w-0 flex-1 ${
            state.view.isReferenceHidden
              ? 'grid-cols-1 grid-rows-1'
              : state.view.layout === 'horizontal'
                ? state.view.isUiHidden
                  ? 'grid-cols-2 grid-rows-1 divide-x divide-white/[0.1]'
                  : 'grid-cols-2 grid-rows-1 divide-x divide-white/[0.06]'
                : state.view.isUiHidden
                  ? 'grid-cols-1 grid-rows-2 divide-y divide-white/[0.1]'
                  : 'grid-cols-1 grid-rows-2 divide-y divide-white/[0.06]'
          }`}
        >
          {!state.view.isReferenceHidden && (
            <ReferencePane
              key="reference-pane"
              reference={state.reference}
              canvasSize={state.canvasSize}
              grid={state.grid}
              view={state.view}
              isEyedropperActive={state.brush.tool === 'eyedropper'}
              isViewportPanActive={
                state.view.zoom > 1 && (isPanMode || isSpacePanActive)
              }
              isSpacePanActive={state.view.zoom > 1 && isSpacePanActive}
              eyedropperSamplerRef={referenceEyedropperRef}
              onSelectFile={(file) => {
                void handleReferenceFile(file);
              }}
              onClearReference={handleClearReference}
              onPickColor={handlePickColor}
              onChangeReferenceTransform={handleChangeReferenceTransform}
              onPanViewport={handlePanViewport}
            />
          )}

          <DrawingPane
            key="drawing-pane"
            canvasSize={state.canvasSize}
            layers={state.layers}
            activeLayerId={state.activeLayerId}
            brush={state.brush}
            grid={state.grid}
            view={state.view}
            canvasRefs={canvasRefs}
            eyedropperSamplerRef={drawingEyedropperRef}
            isPanMode={state.view.zoom > 1 && isPanMode}
            isSpacePanActive={state.view.zoom > 1 && isSpacePanActive}
            isStraightLineActive={isStraightLineHeld && !isAnyModalOpen}
            straightLineBinding={shortcuts.holdStraightLine}
            onStrokeComplete={handleStrokeComplete}
            onPickColor={handlePickColor}
            onToggleDrawingFlipH={handleToggleDrawingFlipH}
            onRotateDrawingStep={handleRotateDrawingStep}
            onChangeDrawingRotation={handleChangeDrawingRotation}
            onResetDrawingRotation={handleResetDrawingRotation}
            onTogglePanMode={handleTogglePanMode}
            onPanViewport={handlePanViewport}
            onResetViewportPan={handleResetViewportPan}
          />
        </main>

        {/* レイヤーパネル（フォーカスモード時は非表示） */}
        {!state.view.isUiHidden && isLayerPanelOpen && (
          <LayerPanel
            layers={state.layers}
            activeLayerId={state.activeLayerId}
            canvasSize={state.canvasSize}
            canvasRefs={canvasRefs}
            thumbnailVersions={thumbnailVersions}
            onSelectLayer={handleSelectLayer}
            onAddLayer={handleAddLayer}
            onDeleteLayer={handleDeleteLayer}
            onToggleVisibility={handleToggleLayerVisibility}
            onChangeOpacity={handleChangeLayerOpacity}
            onClearLayer={handleClearLayer}
            onRenameLayer={handleRenameLayer}
            onMoveLayer={handleMoveLayer}
            onMergeDown={handleMergeDownLayer}
            onClose={() => setIsLayerPanelOpen(false)}
          />
        )}
      </div>

      {/* フォーカスモード時の極小クイック操作（A案：Undo/Redo・ブラシ・レイヤー・資料表示・UI表示） */}
      {state.view.isUiHidden && (
        <FocusQuickControls
          brush={state.brush}
          canUndo={state.canUndo}
          canRedo={state.canRedo}
          layerCount={state.layers.length}
          isLayerPanelOpen={isFocusLayerPanelOpen}
          isReferenceHidden={state.view.isReferenceHidden}
          layerTriggerRef={focusLayerTriggerRef}
          onChangeBrush={handleChangeBrush}
          onSelectColor={handleSelectColor}
          onResetBrushPreset={handleResetBrushPreset}
          onResetPressureSettings={handleResetPressureSettings}
          onUndo={handleUndo}
          onRedo={handleRedo}
          onToggleLayerPanel={() => setIsFocusLayerPanelOpen((prev) => !prev)}
          onCloseLayerPanel={() => setIsFocusLayerPanelOpen(false)}
          onToggleReferencePane={handleToggleReferencePane}
          onRestoreUi={handleToggleFocusMode}
        />
      )}

      {/* フォーカスモード時のオーバーレイ版レイヤーパネル（キャンバスサイズを維持） */}
      {state.view.isUiHidden && isFocusLayerPanelOpen && (
        <LayerPanel
          overlayOnly
          containerRef={focusLayerPanelRef}
          layers={state.layers}
          activeLayerId={state.activeLayerId}
          canvasSize={state.canvasSize}
          canvasRefs={canvasRefs}
          thumbnailVersions={thumbnailVersions}
          onSelectLayer={handleSelectLayer}
          onAddLayer={handleAddLayer}
          onDeleteLayer={handleDeleteLayer}
          onToggleVisibility={handleToggleLayerVisibility}
          onChangeOpacity={handleChangeLayerOpacity}
          onClearLayer={handleClearLayer}
          onRenameLayer={handleRenameLayer}
          onMoveLayer={handleMoveLayer}
          onMergeDown={handleMergeDownLayer}
          onClose={() => setIsFocusLayerPanelOpen(false)}
        />
      )}

      {/* フォーカスモード時の動作中タイマー極小バッジ ＆ 控えめな終了通知（独立レンダリング） */}
      <StudyTimerOverlay isUiHidden={state.view.isUiHidden} />

      {/* オフライン状態通知（オフライン時のみ表示） */}
      {!isOnline && (
        <div className="safe-corner-bl fixed z-40 flex items-center gap-2 rounded-lg border border-amber-400/30 bg-[#252527]/95 px-3 py-1.5 text-xs text-amber-300 shadow-lg backdrop-blur-md">
          <WifiOff className="h-3.5 w-3.5" />
          <span>オフライン動作中</span>
        </div>
      )}

      {/* 既存描画・カスタムサイズ保護ダイアログ */}
      <ResizeConfirmModal
        pending={pendingLoad}
        currentSize={state.canvasSize}
        onKeepCanvasSize={() => {
          if (!pendingLoad) return;
          const load = pendingLoad;
          setPendingLoad(null);
          commitReferenceLoad(load, 'keep-size');
        }}
        onKeepAndResize={() => {
          if (!pendingLoad) return;
          const load = pendingLoad;
          setPendingLoad(null);
          commitReferenceLoad(load, 'keep');
        }}
        onClearAndResize={() => {
          if (!pendingLoad) return;
          const load = pendingLoad;
          setPendingLoad(null);
          commitReferenceLoad(load, 'clear');
        }}
        onCancel={() => {
          if (pendingLoad) {
            URL.revokeObjectURL(pendingLoad.url);
          }
          setPendingLoad(null);
        }}
      />

      {/* キャンバスサイズ任意変更モーダル */}
      <CanvasSizeModal
        open={isCanvasSizeModalOpen}
        currentSize={state.canvasSize}
        reference={state.reference}
        hasDrawing={canvasSizeModalHasDrawing}
        onApply={handleApplyCanvasSize}
        onClose={() => setIsCanvasSizeModalOpen(false)}
      />

      {/* 新規キャンバス（作業データ初期化）確認ダイアログ */}
      <ResetConfirmModal
        open={isResetModalOpen}
        hasReference={Boolean(state.reference.url)}
        onConfirm={handleConfirmResetWorkspace}
        onCancel={() => setIsResetModalOpen(false)}
      />

      {/* キーボードショートカット設定モーダル */}
      <ShortcutModal
        open={isShortcutModalOpen}
        onClose={() => setIsShortcutModalOpen(false)}
      />
    </div>
  );
}
