import {
  BrushConfig,
  CanvasSize,
  DrawingToolType,
  GridConfig,
  LayerMeta,
  PaintToolType,
  ToolBrushPreset,
  ViewConfig,
} from '../types/app';
import { MAX_CANVAS_SIDE } from './canvasUtils';

const DB_NAME = 'etude-workspace-db';
const DB_VERSION = 1;
const STORE_META = 'meta';
const STORE_LAYERS = 'layers';
const STORE_ASSETS = 'assets';
const META_KEY = 'current';
const REFERENCE_ASSET_KEY = 'reference';
const MAX_RAW_REFERENCE_BYTES = 5 * 1024 * 1024; // 5MB超は長辺2000pxへ圧縮保存

export interface PersistedWorkspaceMeta {
  id: typeof META_KEY;
  schemaVersion: number;
  updatedAt: number;
  canvasSize: CanvasSize;
  layers: LayerMeta[];
  activeLayerId: string;
  brush: BrushConfig;
  toolPresets: Record<DrawingToolType, ToolBrushPreset>;
  lastPaintTool: PaintToolType;
  grid: GridConfig;
  view: ViewConfig;
  referenceMeta: {
    naturalWidth: number;
    naturalHeight: number;
  } | null;
}

interface LayerBlobRecord {
  id: string;
  blob: Blob;
  updatedAt: number;
}

interface AssetBlobRecord {
  id: string;
  blob: Blob;
  updatedAt: number;
}

export interface RestoredWorkspace {
  meta: PersistedWorkspaceMeta;
  layerBlobs: Map<string, Blob>;
  referenceBlob: Blob | null;
}

export type ReferenceSaveAction =
  | { type: 'unchanged' }
  | { type: 'set'; blob: Blob }
  | { type: 'clear' };

export interface WorkspaceDiffPayload {
  meta: Omit<PersistedWorkspaceMeta, 'id' | 'schemaVersion' | 'updatedAt'>;
  dirtyLayerBlobs: Map<string, Blob>;
  removedLayerIds: string[];
  referenceAction: ReferenceSaveAction;
}

function isIndexedDbAvailable(): boolean {
  return typeof window !== 'undefined' && typeof window.indexedDB !== 'undefined';
}

function openWorkspaceDb(): Promise<IDBDatabase | null> {
  if (!isIndexedDbAvailable()) return Promise.resolve(null);

  return new Promise((resolve) => {
    try {
      const request = window.indexedDB.open(DB_NAME, DB_VERSION);

      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE_META)) {
          db.createObjectStore(STORE_META, { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains(STORE_LAYERS)) {
          db.createObjectStore(STORE_LAYERS, { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains(STORE_ASSETS)) {
          db.createObjectStore(STORE_ASSETS, { keyPath: 'id' });
        }
      };

      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
      request.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

function idbGet<T>(store: IDBObjectStore, key: IDBValidKey): Promise<T | undefined> {
  return new Promise((resolve) => {
    try {
      const req = store.get(key);
      req.onsuccess = () => resolve(req.result as T | undefined);
      req.onerror = () => resolve(undefined);
    } catch {
      resolve(undefined);
    }
  });
}

export function canvasToPngBlob(canvas: HTMLCanvasElement): Promise<Blob | null> {
  return new Promise((resolve) => {
    if (canvas.width <= 0 || canvas.height <= 0) {
      resolve(null);
      return;
    }
    try {
      canvas.toBlob((blob) => resolve(blob), 'image/png');
    } catch {
      resolve(null);
    }
  });
}

export function blobToOffscreenCanvas(
  blob: Blob,
  fallbackWidth: number,
  fallbackHeight: number
): Promise<HTMLCanvasElement | null> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, img.naturalWidth || fallbackWidth);
        canvas.height = Math.max(1, img.naturalHeight || fallbackHeight);
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          resolve(canvas);
        } else {
          resolve(null);
        }
      } catch {
        resolve(null);
      } finally {
        URL.revokeObjectURL(url);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(null);
    };
    img.src = url;
  });
}

/**
 * 巨大な資料画像（5MB超）を長辺2000px以内へ正規化してIndexedDB容量を節約する。
 * 5MB以下の画像は再エンコードせずそのまま保持する。
 */
export function prepareReferenceBlobForStorage(blob: Blob): Promise<Blob> {
  if (blob.size <= MAX_RAW_REFERENCE_BYTES) {
    return Promise.resolve(blob);
  }

  return new Promise((resolve) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      try {
        const natW = Math.max(1, img.naturalWidth);
        const natH = Math.max(1, img.naturalHeight);
        const longest = Math.max(natW, natH);
        const scale = longest > MAX_CANVAS_SIDE ? MAX_CANVAS_SIDE / longest : 1;

        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(natW * scale));
        canvas.height = Math.max(1, Math.round(natH * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(blob);
          return;
        }
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

        const mime = blob.type === 'image/png' ? 'image/png' : 'image/jpeg';
        canvas.toBlob(
          (compressed) => {
            resolve(compressed && compressed.size < blob.size ? compressed : blob);
          },
          mime,
          mime === 'image/jpeg' ? 0.92 : undefined
        );
      } catch {
        resolve(blob);
      } finally {
        URL.revokeObjectURL(url);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(blob);
    };
    img.src = url;
  });
}

function isValidMeta(meta: unknown): meta is PersistedWorkspaceMeta {
  if (!meta || typeof meta !== 'object') return false;
  const record = meta as Partial<PersistedWorkspaceMeta>;
  if (
    !record.canvasSize ||
    typeof record.canvasSize.width !== 'number' ||
    typeof record.canvasSize.height !== 'number' ||
    record.canvasSize.width <= 0 ||
    record.canvasSize.height <= 0
  ) {
    return false;
  }
  if (!Array.isArray(record.layers) || record.layers.length === 0) {
    return false;
  }
  if (!record.brush || !record.grid || !record.view) {
    return false;
  }
  return true;
}

export async function loadWorkspace(): Promise<RestoredWorkspace | null> {
  const db = await openWorkspaceDb();
  if (!db) return null;

  try {
    const tx = db.transaction([STORE_META, STORE_LAYERS, STORE_ASSETS], 'readonly');
    const metaStore = tx.objectStore(STORE_META);
    const layerStore = tx.objectStore(STORE_LAYERS);
    const assetStore = tx.objectStore(STORE_ASSETS);

    const rawMeta = await idbGet<PersistedWorkspaceMeta>(metaStore, META_KEY);
    if (!isValidMeta(rawMeta)) {
      return null;
    }

    const layerBlobs = new Map<string, Blob>();
    await Promise.all(
      rawMeta.layers.map(async (layer) => {
        const rec = await idbGet<LayerBlobRecord>(layerStore, layer.id);
        if (rec?.blob instanceof Blob) {
          layerBlobs.set(layer.id, rec.blob);
        }
      })
    );

    const refAsset = await idbGet<AssetBlobRecord>(assetStore, REFERENCE_ASSET_KEY);
    const referenceBlob = refAsset?.blob instanceof Blob ? refAsset.blob : null;

    return {
      meta: {
        ...rawMeta,
        // 起動時にUIや資料欄を見失わないようフォーカスモード・資料非表示・回転角は常に初期状態へ復帰
        view: {
          ...rawMeta.view,
          panX: 0,
          panY: 0,
          isUiHidden: false,
          isReferenceHidden: false,
          drawingRotation: 0,
        },
      },
      layerBlobs,
      referenceBlob,
    };
  } catch {
    return null;
  } finally {
    db.close();
  }
}

export async function saveWorkspaceDiff(
  payload: WorkspaceDiffPayload
): Promise<boolean> {
  const db = await openWorkspaceDb();
  if (!db) return false;

  const now = Date.now();
  const fullMeta: PersistedWorkspaceMeta = {
    id: META_KEY,
    schemaVersion: 1,
    updatedAt: now,
    ...payload.meta,
  };

  try {
    return await new Promise<boolean>((resolve) => {
      try {
        const tx = db.transaction(
          [STORE_META, STORE_LAYERS, STORE_ASSETS],
          'readwrite'
        );
        const metaStore = tx.objectStore(STORE_META);
        const layerStore = tx.objectStore(STORE_LAYERS);
        const assetStore = tx.objectStore(STORE_ASSETS);

        metaStore.put(fullMeta);

        for (const [layerId, blob] of payload.dirtyLayerBlobs.entries()) {
          const rec: LayerBlobRecord = { id: layerId, blob, updatedAt: now };
          layerStore.put(rec);
        }

        for (const removedId of payload.removedLayerIds) {
          layerStore.delete(removedId);
        }

        if (payload.referenceAction.type === 'set') {
          const assetRec: AssetBlobRecord = {
            id: REFERENCE_ASSET_KEY,
            blob: payload.referenceAction.blob,
            updatedAt: now,
          };
          assetStore.put(assetRec);
        } else if (payload.referenceAction.type === 'clear') {
          assetStore.delete(REFERENCE_ASSET_KEY);
        }

        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
        tx.onabort = () => resolve(false);
      } catch {
        resolve(false);
      }
    });
  } finally {
    db.close();
  }
}

export async function clearWorkspaceStorage(): Promise<void> {
  const db = await openWorkspaceDb();
  if (!db) return;

  try {
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(
          [STORE_META, STORE_LAYERS, STORE_ASSETS],
          'readwrite'
        );
        tx.objectStore(STORE_META).clear();
        tx.objectStore(STORE_LAYERS).clear();
        tx.objectStore(STORE_ASSETS).clear();
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
        tx.onabort = () => resolve();
      } catch {
        resolve();
      }
    });
  } finally {
    db.close();
  }
}
