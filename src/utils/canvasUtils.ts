import {
  CanvasSize,
  ExportMode,
  GridConfig,
  LayerMeta,
  ViewConfig,
} from '../types/app';
import { drawGridForExport } from './gridRenderer';
import {
  clampReferenceTransform,
  getNormalizedContainRect,
} from './referenceTransform';

export const MIN_CANVAS_SIDE = 256;
export const MAX_CANVAS_SIDE = 2000;
export const MAX_SIDE_BY_SIDE_WIDTH = 4000;
export const SIDE_BY_SIDE_DIVIDER_PX = 2;
const MIN_CANVAS_LONG_SIDE = 1000;

export function clampCanvasDimension(value: number): number {
  if (!Number.isFinite(value)) return MIN_CANVAS_SIDE;
  return Math.max(MIN_CANVAS_SIDE, Math.min(MAX_CANVAS_SIDE, Math.round(value)));
}

export function createCustomCanvasSize(
  width: number,
  height: number
): CanvasSize {
  const safeWidth = clampCanvasDimension(width);
  const safeHeight = clampCanvasDimension(height);
  return {
    width: safeWidth,
    height: safeHeight,
    aspectRatio: safeWidth / safeHeight,
  };
}

/**
 * 資料画像の自然解像度から、アスペクト比を維持しつつ
 * 長辺最大 2,000px に正規化した描画キャンバス内部解像度を算出する。
 */
export function normalizeCanvasSize(
  naturalWidth: number,
  naturalHeight: number,
  maxSide: number = MAX_CANVAS_SIDE
): CanvasSize {
  const safeW = Math.max(1, Math.round(naturalWidth));
  const safeH = Math.max(1, Math.round(naturalHeight));
  const aspectRatio = safeW / safeH;
  const longest = Math.max(safeW, safeH);

  let scale = 1;
  if (longest > maxSide) {
    scale = maxSide / longest;
  } else if (longest < MIN_CANVAS_LONG_SIDE) {
    scale = MIN_CANVAS_LONG_SIDE / longest;
  }

  const width = Math.max(1, Math.round(safeW * scale));
  const height = Math.max(1, Math.round(safeH * scale));

  return {
    width,
    height,
    aspectRatio,
  };
}

/**
 * ObjectURL の画像を読み込み naturalWidth / naturalHeight を取得する。
 */
export function loadImageDimensions(
  url: string
): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      resolve({
        width: img.naturalWidth,
        height: img.naturalHeight,
      });
    };
    img.onerror = () => {
      reject(new Error('画像の読み込みに失敗しました。'));
    };
    img.src = url;
  });
}

/**
 * いずれかのレイヤーに描画済みピクセル（alpha > 0）が存在するか判定する。
 */
export function hasAnyDrawingContent(
  layerCanvases: Map<string, HTMLCanvasElement>
): boolean {
  for (const canvas of layerCanvases.values()) {
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx || canvas.width === 0 || canvas.height === 0) continue;
    const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
    for (let i = 3; i < data.length; i += 4) {
      if (data[i] !== 0) {
        return true;
      }
    }
  }
  return false;
}

/**
 * キャンバスリサイズ前に各レイヤーの描画内容を一時オフスクリーンCanvasへ退避する。
 */
export function snapshotLayerCanvases(
  layerCanvases: Map<string, HTMLCanvasElement>
): Map<string, HTMLCanvasElement> {
  const snapshots = new Map<string, HTMLCanvasElement>();

  for (const [id, source] of layerCanvases.entries()) {
    if (source.width === 0 || source.height === 0) continue;
    const copy = document.createElement('canvas');
    copy.width = source.width;
    copy.height = source.height;
    const copyCtx = copy.getContext('2d');
    if (copyCtx) {
      copyCtx.drawImage(source, 0, 0);
      snapshots.set(id, copy);
    }
  }

  return snapshots;
}

/**
 * 退避しておいた各レイヤーの描画内容を、リサイズ後のCanvasへ再描画する。
 * - 'fit': アスペクト比を維持して新サイズ全体へフィット（拡大縮小）
 * - 'crop': 元のピクセルサイズ（線の太さ）を維持し、中央基準で余白の増減・切り抜き
 */
export function restoreLayerSnapshots(
  snapshots: Map<string, HTMLCanvasElement>,
  layerCanvases: Map<string, HTMLCanvasElement>,
  mode: 'fit' | 'crop' = 'fit'
): void {
  for (const [id, snapshot] of snapshots.entries()) {
    const target = layerCanvases.get(id);
    if (!target || target.width === 0 || target.height === 0) continue;
    const ctx = target.getContext('2d', { willReadFrequently: true });
    if (!ctx) continue;

    ctx.clearRect(0, 0, target.width, target.height);

    ctx.save();
    if (mode === 'crop') {
      const offsetX = Math.round((target.width - snapshot.width) / 2);
      const offsetY = Math.round((target.height - snapshot.height) / 2);
      ctx.drawImage(snapshot, offsetX, offsetY);
    } else {
      // 歪みを防ぐため contain フィットで中央に転写
      const scale = Math.min(
        target.width / snapshot.width,
        target.height / snapshot.height
      );
      const drawW = snapshot.width * scale;
      const drawH = snapshot.height * scale;
      const offsetX = (target.width - drawW) / 2;
      const offsetY = (target.height - drawH) / 2;

      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(snapshot, offsetX, offsetY, drawW, drawH);
    }
    ctx.restore();
  }
}

/**
 * すべてのレイヤーCanvasを完全にクリアする。
 */
export function clearAllLayerCanvases(
  layerCanvases: Map<string, HTMLCanvasElement>
): void {
  for (const canvas of layerCanvases.values()) {
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (ctx) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    }
  }
}

/**
 * ImageData をオフスクリーンCanvasへ変換する（Undo復元時の同期転写用）。
 */
export function imageDataToOffscreenCanvas(
  imageData: ImageData
): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = imageData.width;
  canvas.height = imageData.height;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.putImageData(imageData, 0, 0);
  }
  return canvas;
}

/**
 * 上下2枚のレイヤーCanvasをそれぞれの不透明度で焼き込み合成し、
 * 見た目を完全に維持したオフスクリーンCanvasを生成する。
 */
export function mergeLayerCanvases(
  lowerCanvas: HTMLCanvasElement,
  lowerOpacity: number,
  upperCanvas: HTMLCanvasElement,
  upperOpacity: number
): HTMLCanvasElement {
  const width = lowerCanvas.width;
  const height = lowerCanvas.height;
  const merged = document.createElement('canvas');
  merged.width = width;
  merged.height = height;
  const ctx = merged.getContext('2d', { willReadFrequently: true });
  if (!ctx) return merged;

  ctx.save();
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = Math.max(0, Math.min(1, lowerOpacity));
  ctx.drawImage(lowerCanvas, 0, 0, width, height);

  ctx.globalAlpha = Math.max(0, Math.min(1, upperOpacity));
  ctx.drawImage(upperCanvas, 0, 0, width, height);
  ctx.restore();

  return merged;
}

export interface ExportPngOptions {
  mode: ExportMode;
  referenceUrl: string | null;
  view: ViewConfig;
  grid: GridConfig;
}

/**
 * 指定モードでの実際の出力解像度（px）を算出する。
 */
export function getExportDimensions(
  canvasSize: CanvasSize,
  mode: ExportMode
): { width: number; height: number; paneWidth: number; dividerWidth: number } {
  if (mode === 'drawing-only') {
    return {
      width: canvasSize.width,
      height: canvasSize.height,
      paneWidth: canvasSize.width,
      dividerWidth: 0,
    };
  }

  const dividerWidth = SIDE_BY_SIDE_DIVIDER_PX;
  const rawW = canvasSize.width * 2 + dividerWidth;
  const scale =
    rawW > MAX_SIDE_BY_SIDE_WIDTH
      ? (MAX_SIDE_BY_SIDE_WIDTH - dividerWidth) / (canvasSize.width * 2)
      : 1;

  const paneWidth = Math.max(1, Math.round(canvasSize.width * scale));
  const height = Math.max(1, Math.round(canvasSize.height * scale));

  return {
    width: paneWidth * 2 + dividerWidth,
    height,
    paneWidth,
    dividerWidth,
  };
}

function loadImageElement(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('資料画像の読み込みに失敗しました。'));
    img.src = url;
  });
}

/**
 * Safari/iPadOS含む全ブラウザで一貫したグレースケール出力を得るため、Rec. 709輝度式でピクセル変換する。
 */
function applyGrayscaleToCanvas(canvas: HTMLCanvasElement): void {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx || canvas.width === 0 || canvas.height === 0) return;

  const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const { data } = imageData;
  for (let i = 0; i < data.length; i += 4) {
    const lum = Math.round(
      0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]
    );
    data[i] = lum;
    data[i + 1] = lum;
    data[i + 2] = lum;
  }
  ctx.putImageData(imageData, 0, 0);
}

function buildDrawingPaneCanvas(
  layers: LayerMeta[],
  layerCanvases: Map<string, HTMLCanvasElement>,
  width: number,
  height: number,
  view: ViewConfig,
  grid: GridConfig
): HTMLCanvasElement {
  const pane = document.createElement('canvas');
  pane.width = width;
  pane.height = height;
  const ctx = pane.getContext('2d', { willReadFrequently: true });
  if (!ctx) return pane;

  // 白背景を描画
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);

  // 描画キャンバス側の実反転状態（全体反転 XOR 描画独立反転）を反映
  const effectiveDrawingFlippedH = view.isFlippedH !== view.isDrawingFlippedH;

  ctx.save();
  if (effectiveDrawingFlippedH) {
    ctx.translate(width, 0);
    ctx.scale(-1, 1);
  }
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  // 背面（先頭）から前面（末尾）へ合成
  for (const layer of layers) {
    if (!layer.visible || layer.opacity <= 0) continue;
    const layerCanvas = layerCanvases.get(layer.id);
    if (!layerCanvas) continue;

    ctx.globalAlpha = Math.max(0, Math.min(1, layer.opacity));
    ctx.drawImage(layerCanvas, 0, 0, width, height);
  }
  ctx.restore();

  if (view.isGrayscale) {
    applyGrayscaleToCanvas(pane);
  }

  // 画面表示と同様、グレースケール表示中もグリッドは指定カラーのまま重ねる
  if (grid.visible) {
    drawGridForExport(
      ctx,
      width,
      height,
      grid.rows,
      grid.cols,
      'drawing',
      grid.drawingStyle
    );
  }

  return pane;
}

function buildReferencePaneCanvas(
  refImg: HTMLImageElement,
  width: number,
  height: number,
  view: ViewConfig,
  grid: GridConfig
): HTMLCanvasElement {
  const pane = document.createElement('canvas');
  pane.width = width;
  pane.height = height;
  const ctx = pane.getContext('2d', { willReadFrequently: true });
  if (!ctx) return pane;

  ctx.fillStyle = '#141416';
  ctx.fillRect(0, 0, width, height);

  const refTransform = clampReferenceTransform(view.referenceTransform);
  const contain = getNormalizedContainRect(
    refImg.naturalWidth || refImg.width,
    refImg.naturalHeight || refImg.height,
    width,
    height
  );

  ctx.save();
  if (view.isFlippedH) {
    ctx.translate(width, 0);
    ctx.scale(-1, 1);
  }
  ctx.translate(
    width * (0.5 + refTransform.offsetX),
    height * (0.5 + refTransform.offsetY)
  );
  ctx.scale(refTransform.scale, refTransform.scale);
  ctx.translate(-width * 0.5, -height * 0.5);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(
    refImg,
    contain.x * width,
    contain.y * height,
    contain.w * width,
    contain.h * height
  );
  ctx.restore();

  if (view.isGrayscale) {
    applyGrayscaleToCanvas(pane);
  }

  if (grid.visible) {
    drawGridForExport(
      ctx,
      width,
      height,
      grid.rows,
      grid.cols,
      'reference',
      grid.referenceStyle
    );
  }

  return pane;
}

/**
 * 現在の表示状態（左右反転・グレースケール・グリッド）を反映して、
 * 「描画キャンバスのみ」または「資料＋描画の横並び（余白なし・中央細線仕切り）」PNGを書き出す。
 */
export async function exportCompositePng(
  layers: LayerMeta[],
  layerCanvases: Map<string, HTMLCanvasElement>,
  canvasSize: CanvasSize,
  options: ExportPngOptions
): Promise<void> {
  const isSideBySide =
    options.mode === 'side-by-side' && Boolean(options.referenceUrl);
  const dims = getExportDimensions(
    canvasSize,
    isSideBySide ? 'side-by-side' : 'drawing-only'
  );

  let output: HTMLCanvasElement;

  if (!isSideBySide) {
    output = buildDrawingPaneCanvas(
      layers,
      layerCanvases,
      dims.width,
      dims.height,
      options.view,
      options.grid
    );
  } else {
    const refImg = await loadImageElement(options.referenceUrl!);
    const refPane = buildReferencePaneCanvas(
      refImg,
      dims.paneWidth,
      dims.height,
      options.view,
      options.grid
    );
    const drawPane = buildDrawingPaneCanvas(
      layers,
      layerCanvases,
      dims.paneWidth,
      dims.height,
      options.view,
      options.grid
    );

    output = document.createElement('canvas');
    output.width = dims.width;
    output.height = dims.height;
    const ctx = output.getContext('2d');
    if (!ctx) return;

    // 左：資料、中央：2px細仕切り線、右：描画
    ctx.drawImage(refPane, 0, 0);
    ctx.fillStyle = '#323238';
    ctx.fillRect(dims.paneWidth, 0, dims.dividerWidth, dims.height);
    ctx.drawImage(drawPane, dims.paneWidth + dims.dividerWidth, 0);
  }

  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(
    now.getDate()
  )}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  const prefix = isSideBySide ? 'etude-compare' : 'etude-sketch';
  const filename = `${prefix}-${stamp}.png`;

  output.toBlob((blob) => {
    if (!blob) return;
    const blobUrl = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = blobUrl;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);
  }, 'image/png');
}

/**
 * 一意なレイヤーIDを生成する。
 */
export function createLayerId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `layer-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

let samplePixelCanvas: HTMLCanvasElement | null = null;

function getSamplePixelContext(): CanvasRenderingContext2D | null {
  if (!samplePixelCanvas) {
    samplePixelCanvas = document.createElement('canvas');
    samplePixelCanvas.width = 1;
    samplePixelCanvas.height = 1;
  }
  return samplePixelCanvas.getContext('2d', { willReadFrequently: true });
}

function rgbToHex(r: number, g: number, b: number, asGrayscale = false): string {
  let nr = r;
  let ng = g;
  let nb = b;

  if (asGrayscale) {
    // Rec. 709 輝度式によるグレースケール値へ変換
    const lum = Math.round(0.2126 * r + 0.7152 * g + 0.0722 * b);
    nr = lum;
    ng = lum;
    nb = lum;
  }

  const toHex = (v: number) =>
    Math.max(0, Math.min(255, Math.round(v)))
      .toString(16)
      .padStart(2, '0');

  return `#${toHex(nr)}${toHex(ng)}${toHex(nb)}`;
}

/**
 * 資料画像(ObjectURL)をピクセル参照用のオフスクリーンCanvasへ焼き込む。
 * メモリ保護のため長辺最大2000px以内に正規化する。
 */
export function createReferencePixelCanvas(
  url: string
): Promise<HTMLCanvasElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const natW = Math.max(1, img.naturalWidth);
      const natH = Math.max(1, img.naturalHeight);
      const scale =
        Math.max(natW, natH) > MAX_CANVAS_SIDE
          ? MAX_CANVAS_SIDE / Math.max(natW, natH)
          : 1;
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(natW * scale));
      canvas.height = Math.max(1, Math.round(natH * scale));
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) {
        reject(new Error('2Dコンテキストを取得できませんでした。'));
        return;
      }
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      resolve(canvas);
    };
    img.onerror = () => {
      reject(new Error('資料画像のCanvas展開に失敗しました。'));
    };
    img.src = url;
  });
}

/**
 * 資料用オフスクリーンCanvasの指定座標から1pxの色をHEXで抽出する。
 */
export function sampleReferenceColor(
  refCanvas: HTMLCanvasElement,
  x: number,
  y: number,
  asGrayscale = false
): string | null {
  const ctx = refCanvas.getContext('2d', { willReadFrequently: true });
  if (!ctx || refCanvas.width === 0 || refCanvas.height === 0) return null;

  const px = Math.max(0, Math.min(refCanvas.width - 1, Math.floor(x)));
  const py = Math.max(0, Math.min(refCanvas.height - 1, Math.floor(y)));
  const [r, g, b] = ctx.getImageData(px, py, 1, 1).data;
  return rgbToHex(r, g, b, asGrayscale);
}

/**
 * 描画キャンバス（白背景＋全表示レイヤーの不透明度合成）の指定座標から1pxの色をHEXで抽出する。
 */
export function sampleDrawingColor(
  layers: LayerMeta[],
  layerCanvases: Map<string, HTMLCanvasElement>,
  canvasSize: CanvasSize,
  x: number,
  y: number,
  asGrayscale = false
): string | null {
  const ctx = getSamplePixelContext();
  if (!ctx || canvasSize.width === 0 || canvasSize.height === 0) return null;

  const px = Math.max(0, Math.min(canvasSize.width - 1, Math.floor(x)));
  const py = Math.max(0, Math.min(canvasSize.height - 1, Math.floor(y)));

  ctx.globalAlpha = 1;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, 1, 1);

  for (const layer of layers) {
    if (!layer.visible || layer.opacity <= 0) continue;
    const src = layerCanvases.get(layer.id);
    if (!src || src.width === 0 || src.height === 0) continue;

    ctx.globalAlpha = Math.max(0, Math.min(1, layer.opacity));
    ctx.drawImage(src, px, py, 1, 1, 0, 0, 1, 1);
  }
  ctx.globalAlpha = 1;

  const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
  return rgbToHex(r, g, b, asGrayscale);
}

