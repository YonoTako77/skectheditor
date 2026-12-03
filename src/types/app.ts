export type LayoutMode = 'horizontal' | 'vertical';
export type PaintToolType = 'pen' | 'watercolor' | 'oil';
export type DrawingToolType = PaintToolType | 'eraser';
export type ToolType = DrawingToolType | 'eyedropper';
export type ExportMode = 'drawing-only' | 'side-by-side';
export type CanvasResizeMode = 'crop' | 'fit' | 'clear';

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
  size: number;                  // px単位 (1〜100)
  opacity: number;               // 不透明度・濃さ (0.05〜1.0)
  stabilizer: number;            // 手ぶれ補正 (0〜10)
  pressureMinSize: number;       // 筆圧最小太さ比率 (0.05〜0.80)
  pressureSizeEnabled: boolean;  // 筆圧→太さ連動 ON/OFF
  pressureOpacityEnabled: boolean; // 筆圧→濃さ連動 ON/OFF
  mix?: number;                  // 油彩の混色率 (0.0〜1.0)
  watercolorEdge?: boolean;      // 水彩境界のにじみ表現 ON/OFF
  oilDryBrush?: boolean;         // 油彩のかすれ（絵の具の消費） ON/OFF
  oilCanvasTexture?: boolean;    // 油彩のキャンバス布目テクスチャ ON/OFF
}

export interface BrushConfig {
  tool: ToolType;
  color: string;                   // HEX形式 (例: '#141414')
  size: number;                    // px単位 (1〜100)
  opacity: number;                 // 不透明度・濃さ (0.05〜1.0)
  stabilizer: number;              // 手ぶれ補正 (0〜10・ツール別記憶)
  mix: number;                     // 油彩の混色率 (0.0〜1.0)
  watercolorEdge: boolean;         // 水彩境界 ON/OFF
  oilDryBrush: boolean;            // 油彩のかすれ ON/OFF
  oilCanvasTexture: boolean;       // 油彩のキャンバス布目 ON/OFF
  pressureEnabled: boolean;        // スタイラス筆圧連動 ON/OFF
  pressureCurve: number;           // 全ツール共通 筆圧カーブ (-1.0:柔らかめ 〜 0:標準 〜 +1.0:硬め)
  pressureMinSize: number;         // ツール別 最小太さ比率 (0.05〜0.80)
  pressureSizeEnabled: boolean;    // ツール別 筆圧→太さ連動
  pressureOpacityEnabled: boolean; // ツール別 筆圧→濃さ連動
  eraserPressureEnabled: boolean;  // 消しゴムへの筆圧連動 ON/OFF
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

export interface ReferenceTransform {
  scale: number;              // 資料画像の拡大率 (1.0 〜 5.0)
  offsetX: number;            // 資料枠幅に対する正規化Xオフセット
  offsetY: number;            // 資料枠高さに対する正規化Yオフセット
}

export interface ViewConfig {
  layout: LayoutMode;         // 'horizontal' | 'vertical'
  zoom: number;               // 表示倍率 (0.25 〜 2.0, 1.0 = 全体表示)
  panX: number;               // 100%超拡大時の同期パンX（ステージ幅に対する割合）
  panY: number;               // 100%超拡大時の同期パンY（ステージ高さに対する割合）
  isFlippedH: boolean;        // 全体（資料・描画）左右反転
  isDrawingFlippedH: boolean; // 描画キャンバス側のみの独立左右反転
  drawingRotation: number;    // 描画キャンバスの表示回転角 (-180 〜 180度)
  isGrayscale: boolean;       // グレースケール
  isUiHidden: boolean;        // フォーカスモード（UI非表示）
  isReferenceHidden: boolean; // 資料キャンバス非表示（描画キャンバスを空き領域へ拡大）
  referenceTransform: ReferenceTransform; // 資料キャンバス内の拡大・表示位置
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
  // 直近のレイヤーImageDataキャッシュ（pointerdown時の同期getImageDataを回避）
  layerSnapshots: Map<string, ImageData>;
  // Undo / Redo スタック
  undoStack: HistoryEntry[];
  redoStack: HistoryEntry[];
}

export interface PendingReferenceLoad {
  url: string;
  blob: Blob;
  naturalWidth: number;
  naturalHeight: number;
  nextCanvasSize: CanvasSize;
  hasDrawing: boolean;
}

export interface EyedropperSamplerHandle {
  sampleAtClientPoint: (clientX: number, clientY: number) => boolean;
  hideLoupe: () => void;
}
