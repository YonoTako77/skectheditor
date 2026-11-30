export type LayoutMode = 'horizontal' | 'vertical';
export type PaintToolType = 'pen' | 'watercolor' | 'oil';
export type DrawingToolType = PaintToolType | 'eraser';
export type ToolType = DrawingToolType | 'eyedropper';
export type ExportMode = 'drawing-only' | 'side-by-side';

export interface CanvasSize {
  width: number;        // 内部解像度（長辺最大2000pxに正規化）
  height: number;       // 内部解像度
  aspectRatio: number;  // width / height（CSS aspect-ratio同期用）
}

export interface ReferenceImage {
  url: string | null;   // ObjectURL
  naturalWidth: number;
  naturalHeight: number;
}

export interface ToolBrushPreset {
  size: number;              // px単位 (1〜100)
  opacity: number;           // 不透明度・濃さ (0.05〜1.0)
  mix?: number;              // 油彩の混色率 (0.0〜1.0)
  watercolorEdge?: boolean;  // 水彩境界のにじみ表現 ON/OFF
  oilDryBrush?: boolean;     // 油彩のかすれ（絵の具の消費） ON/OFF
  oilCanvasTexture?: boolean; // 油彩のキャンバス布目テクスチャ ON/OFF
}

export interface BrushConfig {
  tool: ToolType;
  color: string;              // HEX形式 (例: '#141414')
  size: number;               // px単位 (1〜100)
  opacity: number;            // 不透明度・濃さ (0.05〜1.0)
  mix: number;                // 油彩の混色率 (0.0〜1.0)
  watercolorEdge: boolean;    // 水彩境界 ON/OFF
  oilDryBrush: boolean;       // 油彩のかすれ ON/OFF
  oilCanvasTexture: boolean;  // 油彩のキャンバス布目 ON/OFF
  pressureEnabled: boolean;   // スタイラス筆圧連動 ON/OFF
}

export interface LayerMeta {
  id: string;           // 一意ID (crypto.randomUUID等)
  name: string;         // 例: "レイヤー 1"
  visible: boolean;
  opacity: number;      // 0.0 〜 1.0
}

export interface GridStyle {
  color: string;        // HEX形式 (例: '#ffffff', '#4f8ef7')
  opacity: number;      // 0.0 〜 1.0
}

export interface GridConfig {
  visible: boolean;
  rows: number;         // 縦分割数 (デフォルト: 4)
  cols: number;         // 横分割数 (デフォルト: 4)
  referenceStyle: GridStyle;
  drawingStyle: GridStyle;
}

export interface ViewConfig {
  layout: LayoutMode;        // 'horizontal' | 'vertical'
  zoom: number;              // 表示倍率 (0.25 〜 1.0, 1.0 = 全体表示上限)
  isFlippedH: boolean;       // 全体（資料・描画）左右反転
  isDrawingFlippedH: boolean; // 描画キャンバス側のみの独立左右反転
  isGrayscale: boolean;      // グレースケール
  isUiHidden: boolean;       // フォーカスモード（UI非表示）
}

// React State（UI再レンダリング対象）
export interface AppState {
  canvasSize: CanvasSize;
  reference: ReferenceImage;
  brush: BrushConfig;
  layers: LayerMeta[];        // 配列の先頭が最背面、末尾が最前面
  activeLayerId: string;
  grid: GridConfig;
  view: ViewConfig;
  canUndo: boolean;
  canRedo: boolean;
}

// Ref管理対象（高頻度更新・大容量データのためStateに入れない）
export interface StrokeHistoryEntry {
  kind?: 'stroke';
  layerId: string;
  before: ImageData;
  after: ImageData;
}

export interface MergeDownHistoryEntry {
  kind: 'merge-down';
  upperLayer: LayerMeta;
  upperIndex: number;
  upperBefore: ImageData;
  lowerLayerBefore: LayerMeta;
  lowerLayerAfter: LayerMeta;
  lowerBefore: ImageData;
  lowerAfter: ImageData;
}

export type HistoryEntry = StrokeHistoryEntry | MergeDownHistoryEntry;

export interface CanvasRefs {
  // key: LayerMeta.id, value: 各レイヤーのCanvas要素
  layerCanvases: Map<string, HTMLCanvasElement>;
  // Undo / Redo スタック（上限25件）
  undoStack: HistoryEntry[];
  redoStack: HistoryEntry[];
}

export interface PendingReferenceLoad {
  url: string;
  blob: Blob;
  naturalWidth: number;
  naturalHeight: number;
  nextCanvasSize: CanvasSize;
}
