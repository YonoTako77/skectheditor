import React, {
  MutableRefObject,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';
import {
  ArrowDownToLine,
  ChevronDown,
  ChevronUp,
  Eraser,
  Eye,
  EyeOff,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import { CanvasRefs, CanvasSize, LayerMeta } from '../types/app';
import { useShortcutConfig } from '../hooks/useShortcutConfig';
import { formatShortcutBinding } from '../utils/shortcuts';

const THUMB_CSS_SIZE = 44;
const THUMB_PIXEL_SIZE = 88; // 2x Retina解像度
const CHECKER_CELL_PX = 8; // 2x解像度上で8px（CSS表示4px）

interface LayerThumbnailProps {
  layerId: string;
  layerName: string;
  visible: boolean;
  canvasSize: CanvasSize;
  canvasRefs: MutableRefObject<CanvasRefs>;
  version: number;
}

const LayerThumbnail: React.FC<LayerThumbnailProps> = React.memo(
  ({ layerId, layerName, visible, canvasSize, canvasRefs, version }) => {
    const thumbRef = useRef<HTMLCanvasElement | null>(null);

    useEffect(() => {
      const thumbCanvas = thumbRef.current;
      if (!thumbCanvas) return;
      const ctx = thumbCanvas.getContext('2d');
      if (!ctx) return;

      const size = THUMB_PIXEL_SIZE;
      ctx.clearRect(0, 0, size, size);

      // キャンバスの縦横比を維持してサムネイル枠内に contain フィット
      const safeW = Math.max(1, canvasSize.width);
      const safeH = Math.max(1, canvasSize.height);
      const scale = Math.min(size / safeW, size / safeH);
      const drawW = Math.max(1, Math.round(safeW * scale));
      const drawH = Math.max(1, Math.round(safeH * scale));
      const drawX = Math.floor((size - drawW) / 2);
      const drawY = Math.floor((size - drawH) / 2);

      // 描画領域に透過市松模様を描画（黒線・淡い水彩・白塗りすべて視認可能）
      ctx.save();
      ctx.beginPath();
      ctx.rect(drawX, drawY, drawW, drawH);
      ctx.clip();

      ctx.fillStyle = '#f3f3f5';
      ctx.fillRect(drawX, drawY, drawW, drawH);

      ctx.fillStyle = '#d9d9df';
      for (let y = drawY; y < drawY + drawH; y += CHECKER_CELL_PX) {
        const rowIndex = Math.floor((y - drawY) / CHECKER_CELL_PX);
        for (let x = drawX; x < drawX + drawW; x += CHECKER_CELL_PX) {
          const colIndex = Math.floor((x - drawX) / CHECKER_CELL_PX);
          if ((rowIndex + colIndex) % 2 === 1) {
            ctx.fillRect(x, y, CHECKER_CELL_PX, CHECKER_CELL_PX);
          }
        }
      }

      // 元レイヤーCanvasから直接縮小転写（Base64変換なし・超軽量）
      const sourceCanvas = canvasRefs.current.layerCanvases.get(layerId);
      if (sourceCanvas && sourceCanvas.width > 0 && sourceCanvas.height > 0) {
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(sourceCanvas, drawX, drawY, drawW, drawH);
      }

      ctx.restore();

      // 描画キャンバス領域の輪郭をわずかに引き締め
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.18)';
      ctx.lineWidth = 1;
      ctx.strokeRect(drawX + 0.5, drawY + 0.5, Math.max(0, drawW - 1), Math.max(0, drawH - 1));
    }, [canvasRefs, canvasSize.height, canvasSize.width, layerId, version]);

    return (
      <div
        className={`relative flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-md border border-white/15 bg-[#151517] transition-opacity ${
          visible ? 'opacity-100' : 'opacity-40'
        }`}
        aria-label={`${layerName}のプレビュー`}
      >
        <canvas
          ref={thumbRef}
          width={THUMB_PIXEL_SIZE}
          height={THUMB_PIXEL_SIZE}
          style={{ width: THUMB_CSS_SIZE, height: THUMB_CSS_SIZE }}
          className="block"
        />
      </div>
    );
  }
);

LayerThumbnail.displayName = 'LayerThumbnail';

interface LayerOpacitySliderProps {
  layerId: string;
  layerName: string;
  opacity: number;
  visible: boolean;
  canvasRefs: MutableRefObject<CanvasRefs>;
  onCommitOpacity: (id: string, opacity: number) => void;
}

/**
 * ドラッグ中はReact全体の再レンダリングを避け、対象レイヤーCanvasの
 * CSS opacity（GPUコンポジタ合成）をrAFで直接更新し、指を離したタイミングでStateへ一括確定する。
 */
const LayerOpacitySlider: React.FC<LayerOpacitySliderProps> = React.memo(
  ({ layerId, layerName, opacity, visible, canvasRefs, onCommitOpacity }) => {
    const initialPercent = Math.round(opacity * 100);
    const [draftPercent, setDraftPercent] = useState<number>(initialPercent);

    const isPointerDraggingRef = useRef(false);
    const isKeyAdjustingRef = useRef(false);
    const hasUncommittedRef = useRef(false);
    const latestPercentRef = useRef<number>(initialPercent);
    const rafIdRef = useRef<number | null>(null);
    const pendingOpacityRef = useRef<number | null>(null);
    const visibleRef = useRef<boolean>(visible);
    visibleRef.current = visible;
    const onCommitOpacityRef = useRef(onCommitOpacity);
    onCommitOpacityRef.current = onCommitOpacity;

    // 結合・Undo/Redoなど外部要因で不透明度が変わった際に表示を同期
    useEffect(() => {
      if (isPointerDraggingRef.current || isKeyAdjustingRef.current) return;
      const syncedPercent = Math.round(opacity * 100);
      latestPercentRef.current = syncedPercent;
      setDraftPercent(syncedPercent);
    }, [opacity]);

    const applyDirectCanvasOpacity = useCallback(
      (nextOpacity: number) => {
        const targetCanvas = canvasRefs.current.layerCanvases.get(layerId);
        if (!targetCanvas) return;
        targetCanvas.style.opacity = visibleRef.current
          ? String(nextOpacity)
          : '0';
      },
      [canvasRefs, layerId]
    );

    const scheduleCanvasPreview = useCallback(
      (nextOpacity: number) => {
        pendingOpacityRef.current = nextOpacity;
        if (rafIdRef.current !== null) return;

        rafIdRef.current = window.requestAnimationFrame(() => {
          rafIdRef.current = null;
          if (pendingOpacityRef.current !== null) {
            applyDirectCanvasOpacity(pendingOpacityRef.current);
          }
        });
      },
      [applyDirectCanvasOpacity]
    );

    const finishAndCommit = useCallback(() => {
      if (rafIdRef.current !== null) {
        window.cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }

      const finalOpacity = Math.max(
        0,
        Math.min(1, latestPercentRef.current / 100)
      );
      applyDirectCanvasOpacity(finalOpacity);

      const targetCanvas = canvasRefs.current.layerCanvases.get(layerId);
      if (targetCanvas) {
        targetCanvas.style.willChange = '';
      }

      isPointerDraggingRef.current = false;
      isKeyAdjustingRef.current = false;

      if (hasUncommittedRef.current) {
        hasUncommittedRef.current = false;
        onCommitOpacityRef.current(layerId, finalOpacity);
      }
    }, [applyDirectCanvasOpacity, canvasRefs, layerId]);

    // スライダー外で指・マウスを離した場合も確実に確定・will-change解除する
    const attachWindowEndListeners = useCallback(() => {
      const handleGlobalEnd = () => {
        window.removeEventListener('pointerup', handleGlobalEnd);
        window.removeEventListener('pointercancel', handleGlobalEnd);
        finishAndCommit();
      };
      window.addEventListener('pointerup', handleGlobalEnd, { once: true });
      window.addEventListener('pointercancel', handleGlobalEnd, { once: true });
      return () => {
        window.removeEventListener('pointerup', handleGlobalEnd);
        window.removeEventListener('pointercancel', handleGlobalEnd);
      };
    }, [finishAndCommit]);

    const detachGlobalListenersRef = useRef<(() => void) | null>(null);

    useEffect(() => {
      return () => {
        detachGlobalListenersRef.current?.();
        detachGlobalListenersRef.current = null;
        if (rafIdRef.current !== null) {
          window.cancelAnimationFrame(rafIdRef.current);
          rafIdRef.current = null;
        }
        const targetCanvas = canvasRefs.current.layerCanvases.get(layerId);
        if (targetCanvas) {
          targetCanvas.style.willChange = '';
        }
        if (hasUncommittedRef.current) {
          hasUncommittedRef.current = false;
          onCommitOpacityRef.current(
            layerId,
            Math.max(0, Math.min(1, latestPercentRef.current / 100))
          );
        }
      };
    }, [canvasRefs, layerId]);

    const handlePointerDown = () => {
      isPointerDraggingRef.current = true;
      const targetCanvas = canvasRefs.current.layerCanvases.get(layerId);
      if (targetCanvas && visibleRef.current) {
        targetCanvas.style.willChange = 'opacity';
      }
      detachGlobalListenersRef.current?.();
      detachGlobalListenersRef.current = attachWindowEndListeners();
    };

    const handlePointerEnd = () => {
      detachGlobalListenersRef.current?.();
      detachGlobalListenersRef.current = null;
      finishAndCommit();
    };

    const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
      if (
        e.key === 'ArrowLeft' ||
        e.key === 'ArrowRight' ||
        e.key === 'ArrowUp' ||
        e.key === 'ArrowDown' ||
        e.key === 'Home' ||
        e.key === 'End' ||
        e.key === 'PageUp' ||
        e.key === 'PageDown'
      ) {
        isKeyAdjustingRef.current = true;
        const targetCanvas = canvasRefs.current.layerCanvases.get(layerId);
        if (targetCanvas && visibleRef.current) {
          targetCanvas.style.willChange = 'opacity';
        }
      }
    };

    const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
      const pct = Number(e.target.value);
      const nextOpacity = Math.max(0, Math.min(1, pct / 100));
      latestPercentRef.current = pct;
      setDraftPercent(pct);

      if (isPointerDraggingRef.current || isKeyAdjustingRef.current) {
        hasUncommittedRef.current = true;
        scheduleCanvasPreview(nextOpacity);
      } else {
        // ポインタ・キーボード操作以外からの直接変更は即時確定
        applyDirectCanvasOpacity(nextOpacity);
        onCommitOpacityRef.current(layerId, nextOpacity);
      }
    };

    return (
      <div
        className="mt-2 flex items-center gap-2 pl-0.5"
        onClick={(e) => e.stopPropagation()}
      >
        <span className="shrink-0 text-[10px] text-[#8e8e93]">不透明度</span>
        <input
          type="range"
          min={0}
          max={100}
          value={draftPercent}
          onPointerDown={handlePointerDown}
          onPointerUp={handlePointerEnd}
          onPointerCancel={handlePointerEnd}
          onKeyDown={handleKeyDown}
          onKeyUp={finishAndCommit}
          onBlur={finishAndCommit}
          onChange={handleChange}
          aria-label={`${layerName}の不透明度`}
          className="studio-slider flex-1"
        />
        <span className="font-mono-num w-8 shrink-0 text-right text-[11px] text-[#b4b4b8]">
          {draftPercent}%
        </span>
      </div>
    );
  }
);

LayerOpacitySlider.displayName = 'LayerOpacitySlider';

interface LayerPanelProps {
  layers: LayerMeta[];
  activeLayerId: string;
  canvasSize: CanvasSize;
  canvasRefs: MutableRefObject<CanvasRefs>;
  thumbnailVersions: Record<string, number>;
  overlayOnly?: boolean;
  containerRef?: React.RefObject<HTMLElement | null>;
  onSelectLayer: (id: string) => void;
  onAddLayer: () => void;
  onDeleteLayer: (id: string) => void;
  onToggleVisibility: (id: string) => void;
  onChangeOpacity: (id: string, opacity: number) => void;
  onClearLayer: (id: string) => void;
  onRenameLayer: (id: string, name: string) => void;
  onMoveLayer: (id: string, direction: 'up' | 'down') => void;
  onMergeDown: () => void;
  onClose: () => void;
}

export const LayerPanel: React.FC<LayerPanelProps> = ({
  layers,
  activeLayerId,
  canvasSize,
  canvasRefs,
  thumbnailVersions,
  overlayOnly = false,
  containerRef,
  onSelectLayer,
  onAddLayer,
  onDeleteLayer,
  onToggleVisibility,
  onChangeOpacity,
  onClearLayer,
  onRenameLayer,
  onMoveLayer,
  onMergeDown,
  onClose,
}) => {
  const shortcuts = useShortcutConfig();
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftName, setDraftName] = useState('');

  // 表示は最前面（配列末尾）が上、最背面（配列先頭）が下
  const displayLayers = [...layers].reverse();
  const activeIdx = layers.findIndex((l) => l.id === activeLayerId);
  const activeLayer = activeIdx >= 0 ? layers[activeIdx] : undefined;
  const lowerLayer = activeIdx > 0 ? layers[activeIdx - 1] : undefined;
  const canMergeDown = Boolean(
    activeLayer && lowerLayer && activeLayer.visible && lowerLayer.visible
  );
  const mergeDownTitle = !lowerLayer
    ? '最背面のレイヤーは下に結合できません'
    : !activeLayer?.visible || !lowerLayer.visible
    ? '非表示のレイヤーを含むため結合できません'
    : `「${activeLayer.name}」を「${lowerLayer.name}」へ結合`;

  const startRename = (layer: LayerMeta) => {
    setEditingId(layer.id);
    setDraftName(layer.name);
  };

  const commitRename = () => {
    if (editingId) {
      const trimmed = draftName.trim();
      if (trimmed) {
        onRenameLayer(editingId, trimmed);
      }
      setEditingId(null);
    }
  };

  return (
    <aside
      ref={containerRef}
      aria-label="レイヤーパネル"
      className={
        overlayOnly
          ? 'focus-overlay-drawer fixed top-0 right-0 bottom-0 z-50 flex w-[264px] max-w-[calc(100vw-24px)] shrink-0 flex-col border-l border-white/12 bg-[#252527]/95 shadow-2xl backdrop-blur-md'
          : 'safe-area-overlay-drawer absolute top-0 right-0 z-30 flex h-full w-[264px] shrink-0 flex-col border-l border-white/[0.08] bg-[#252527]/96 backdrop-blur-md lg:static lg:bg-[#252527]'
      }
    >
      {/* ヘッダー */}
      <div className="flex items-center justify-between border-b border-white/[0.08] px-3.5 py-2.5">
        <h2 className="text-xs font-semibold tracking-wide text-[#e5e5e5]">
          レイヤー
        </h2>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={onAddLayer}
            title="新規レイヤーを追加"
            className="flex h-8 items-center gap-1 rounded-md bg-white/[0.08] px-2.5 text-xs font-medium text-[#e5e5e5] transition-colors hover:bg-white/[0.14] whitespace-nowrap"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>追加</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            title="パネルを閉じる"
            aria-label="レイヤーパネルを閉じる"
            className="flex h-8 w-8 items-center justify-center rounded-md text-[#9e9e9e] transition-colors hover:bg-white/[0.08] hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* レイヤー結合操作バー */}
      <div className="border-b border-white/[0.08] px-2.5 py-2">
        <button
          type="button"
          disabled={!canMergeDown}
          onClick={onMergeDown}
          title={mergeDownTitle}
          aria-label="下のレイヤーと結合"
          className="flex h-8 w-full items-center justify-center gap-1.5 rounded-md border border-white/[0.08] bg-[#1e1e20] px-2.5 text-xs font-medium text-[#d4d4d8] transition-colors hover:border-white/16 hover:bg-white/[0.08] hover:text-white disabled:cursor-not-allowed disabled:opacity-35 disabled:hover:border-white/[0.08] disabled:hover:bg-[#1e1e20] disabled:hover:text-[#d4d4d8]"
        >
          <ArrowDownToLine className="h-3.5 w-3.5 shrink-0" />
          <span>下のレイヤーと結合</span>
        </button>
      </div>

      {/* レイヤー一覧 */}
      <div className="studio-scroll flex-1 space-y-1.5 overflow-y-auto p-2.5">
        {displayLayers.map((layer, displayIdx) => {
          const isActive = layer.id === activeLayerId;
          const isTop = displayIdx === 0;
          const isBottom = displayIdx === displayLayers.length - 1;

          return (
            <div
              key={layer.id}
              onClick={() => onSelectLayer(layer.id)}
              className={`rounded-lg border p-2 transition-colors ${
                isActive
                  ? 'border-[#4f8ef7]/55 bg-[#4f8ef7]/12'
                  : 'border-white/[0.06] bg-[#1e1e20] hover:border-white/14'
              }`}
            >
              {/* 上部：左サムネイル ＋ 右（表示切替・名前 / 操作ボタン） */}
              <div className="flex items-center gap-2.5">
                <LayerThumbnail
                  layerId={layer.id}
                  layerName={layer.name}
                  visible={layer.visible}
                  canvasSize={canvasSize}
                  canvasRefs={canvasRefs}
                  version={thumbnailVersions[layer.id] ?? 0}
                />

                <div className="min-w-0 flex-1 space-y-1">
                  {/* 1段目：表示切替・レイヤー名 */}
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onToggleVisibility(layer.id);
                      }}
                      title={
                        layer.visible ? 'レイヤーを非表示' : 'レイヤーを表示'
                      }
                      aria-label={
                        layer.visible
                          ? `${layer.name}を非表示`
                          : `${layer.name}を表示`
                      }
                      className={`flex h-6 w-6 shrink-0 items-center justify-center rounded transition-colors ${
                        layer.visible
                          ? 'text-[#d4d4d8] hover:bg-white/10'
                          : 'text-[#6c6c72] hover:bg-white/10 hover:text-[#b4b4b8]'
                      }`}
                    >
                      {layer.visible ? (
                        <Eye className="h-3.5 w-3.5" />
                      ) : (
                        <EyeOff className="h-3.5 w-3.5" />
                      )}
                    </button>

                    <div className="min-w-0 flex-1">
                      {editingId === layer.id ? (
                        <input
                          type="text"
                          value={draftName}
                          autoFocus
                          onClick={(e) => e.stopPropagation()}
                          onChange={(e) => setDraftName(e.target.value)}
                          onBlur={commitRename}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') commitRename();
                            if (e.key === 'Escape') setEditingId(null);
                          }}
                          className="w-full rounded border border-[#4f8ef7] bg-[#151517] px-1.5 py-0.5 text-xs text-white outline-none"
                        />
                      ) : (
                        <button
                          type="button"
                          onDoubleClick={(e) => {
                            e.stopPropagation();
                            startRename(layer);
                          }}
                          title="ダブルクリックでレイヤー名を変更"
                          className={`block w-full truncate text-left text-xs font-medium ${
                            layer.visible ? 'text-[#f0f0f2]' : 'text-[#7e7e85]'
                          }`}
                        >
                          {layer.name}
                        </button>
                      )}
                    </div>
                  </div>

                  {/* 2段目：順序・クリア・削除 */}
                  <div
                    className="flex items-center justify-end gap-0.5"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <button
                      type="button"
                      disabled={isTop}
                      onClick={() => onMoveLayer(layer.id, 'up')}
                      title="前面へ移動"
                      aria-label="前面へ移動"
                      className="flex h-6 w-6 items-center justify-center rounded text-[#8e8e93] hover:bg-white/10 hover:text-white disabled:opacity-25"
                    >
                      <ChevronUp className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={isBottom}
                      onClick={() => onMoveLayer(layer.id, 'down')}
                      title="背面へ移動"
                      aria-label="背面へ移動"
                      className="flex h-6 w-6 items-center justify-center rounded text-[#8e8e93] hover:bg-white/10 hover:text-white disabled:opacity-25"
                    >
                      <ChevronDown className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onClearLayer(layer.id)}
                      title="レイヤー内容をクリア"
                      aria-label={`${layer.name}の内容をクリア`}
                      className="flex h-6 w-6 items-center justify-center rounded text-[#8e8e93] hover:bg-white/10 hover:text-amber-300"
                    >
                      <Eraser className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={layers.length <= 1}
                      onClick={() => onDeleteLayer(layer.id)}
                      title="レイヤーを削除"
                      aria-label={`${layer.name}を削除`}
                      className="flex h-6 w-6 items-center justify-center rounded text-[#8e8e93] hover:bg-red-500/20 hover:text-red-300 disabled:cursor-not-allowed disabled:opacity-25"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </div>

              {/* 下段：不透明度スライダー（ドラッグ中はGPU直接合成・指離しで確定） */}
              <LayerOpacitySlider
                layerId={layer.id}
                layerName={layer.name}
                opacity={layer.opacity}
                visible={layer.visible}
                canvasRefs={canvasRefs}
                onCommitOpacity={onChangeOpacity}
              />
            </div>
          );
        })}
      </div>

      {/* フッター：キャンバス解像度・ショートカット案内 */}
      <div className="border-t border-white/[0.08] px-3.5 py-2.5 text-[11px] text-[#8e8e93]">
        <div className="flex items-center justify-between">
          <span>キャンバス</span>
          <span className="font-mono-num text-[#b4b4b8]">
            {canvasSize.width} × {canvasSize.height} px
          </span>
        </div>
        <div className="mt-1 flex items-center justify-between text-[10px] text-[#78787f]">
          <span>
            UI切替: {formatShortcutBinding(shortcuts.toggleFocusMode)}
          </span>
          <span>貼付: Ctrl/Cmd+V</span>
        </div>
      </div>
    </aside>
  );
};
