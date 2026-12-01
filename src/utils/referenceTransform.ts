import { ReferenceTransform } from '../types/app';

export const MIN_REFERENCE_SCALE = 1;
export const MAX_REFERENCE_SCALE = 5;
export const REFERENCE_ZOOM_STEP = 0.25;

export const DEFAULT_REFERENCE_TRANSFORM: ReferenceTransform = {
  scale: 1,
  offsetX: 0,
  offsetY: 0,
};

/**
 * 倍率に応じた最大正規化オフセット量（ステージ幅・高さに対する割合）。
 * 100%時は 0（移動不可）、拡大時は画像の端が枠の内側へ入り込まない範囲まで移動を許可する。
 */
export function getMaxReferenceOffset(scale: number): number {
  return Math.max(0, (scale - 1) / 2);
}

/**
 * ReferenceTransform を標準範囲（100%〜500%・枠外見失い防止クランプ）へ正規化する。
 */
export function clampReferenceTransform(
  input?: Partial<ReferenceTransform> | null
): ReferenceTransform {
  const rawScale =
    typeof input?.scale === 'number' && Number.isFinite(input.scale)
      ? input.scale
      : MIN_REFERENCE_SCALE;
  const scale =
    Math.round(
      Math.max(MIN_REFERENCE_SCALE, Math.min(MAX_REFERENCE_SCALE, rawScale)) *
        1000
    ) / 1000;

  const maxOffset = getMaxReferenceOffset(scale);
  if (maxOffset <= 0) {
    return { scale: MIN_REFERENCE_SCALE, offsetX: 0, offsetY: 0 };
  }

  const rawOffsetX =
    typeof input?.offsetX === 'number' && Number.isFinite(input.offsetX)
      ? input.offsetX
      : 0;
  const rawOffsetY =
    typeof input?.offsetY === 'number' && Number.isFinite(input.offsetY)
      ? input.offsetY
      : 0;

  return {
    scale,
    offsetX: Math.max(-maxOffset, Math.min(maxOffset, rawOffsetX)),
    offsetY: Math.max(-maxOffset, Math.min(maxOffset, rawOffsetY)),
  };
}

export function isDefaultReferenceTransform(
  transform?: Partial<ReferenceTransform> | null
): boolean {
  const safe = clampReferenceTransform(transform);
  return (
    Math.abs(safe.scale - MIN_REFERENCE_SCALE) < 0.001 &&
    Math.abs(safe.offsetX) < 0.0005 &&
    Math.abs(safe.offsetY) < 0.0005
  );
}

/**
 * 画面上のドラッグ移動量（ステージ幅・高さに対する割合）を適用する。
 * 左右反転中も視覚的なドラッグ方向と一致するよう水平符号を補正する。
 */
export function panReferenceTransform(
  current: ReferenceTransform,
  deltaStageX: number,
  deltaStageY: number,
  isFlippedH: boolean
): ReferenceTransform {
  const safe = clampReferenceTransform(current);
  if (safe.scale <= MIN_REFERENCE_SCALE) {
    return { ...DEFAULT_REFERENCE_TRANSFORM };
  }
  const signedDeltaX = isFlippedH ? -deltaStageX : deltaStageX;
  return clampReferenceTransform({
    scale: safe.scale,
    offsetX: safe.offsetX + signedDeltaX,
    offsetY: safe.offsetY + deltaStageY,
  });
}

/**
 * 画面上のステージ正規化座標 (anchorStageX, anchorStageY) ∈ [0, 1] を基準に拡大・縮小する。
 * ズーム前後で基準点直下の画像ピクセル位置を維持する。
 */
export function zoomReferenceTransformAt(
  current: ReferenceTransform,
  nextScale: number,
  anchorStageX: number,
  anchorStageY: number,
  isFlippedH: boolean
): ReferenceTransform {
  const safe = clampReferenceTransform(current);
  const clampedScale =
    Math.round(
      Math.max(MIN_REFERENCE_SCALE, Math.min(MAX_REFERENCE_SCALE, nextScale)) *
        1000
    ) / 1000;

  if (clampedScale <= MIN_REFERENCE_SCALE) {
    return { ...DEFAULT_REFERENCE_TRANSFORM };
  }

  const ratio = clampedScale / safe.scale;
  const qx = isFlippedH ? 1 - anchorStageX : anchorStageX;
  const qy = anchorStageY;

  const nextOffsetX = qx - 0.5 - ratio * (qx - 0.5 - safe.offsetX);
  const nextOffsetY = qy - 0.5 - ratio * (qy - 0.5 - safe.offsetY);

  return clampReferenceTransform({
    scale: clampedScale,
    offsetX: nextOffsetX,
    offsetY: nextOffsetY,
  });
}

export interface NormalizedContainRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * object-contain と同一の比率維持フィット矩形を、ステージ正規化座標 [0, 1] で返す。
 * 資料画像とキャンバスのアスペクト比が異なる場合のレターボックス余白計算に使用する。
 */
export function getNormalizedContainRect(
  imageWidth: number,
  imageHeight: number,
  stageWidth: number,
  stageHeight: number
): NormalizedContainRect {
  if (
    imageWidth <= 0 ||
    imageHeight <= 0 ||
    stageWidth <= 0 ||
    stageHeight <= 0
  ) {
    return { x: 0, y: 0, w: 1, h: 1 };
  }

  const imageRatio = imageWidth / imageHeight;
  const stageRatio = stageWidth / stageHeight;

  if (Math.abs(imageRatio - stageRatio) < 0.0001) {
    return { x: 0, y: 0, w: 1, h: 1 };
  }

  if (imageRatio > stageRatio) {
    const h = stageRatio / imageRatio;
    return { x: 0, y: (1 - h) / 2, w: 1, h };
  }

  const w = imageRatio / stageRatio;
  return { x: (1 - w) / 2, y: 0, w, h: 1 };
}

/**
 * 画面上のステージ正規化座標 (stageX, stageY) ∈ [0, 1] から
 * 元画像上の正規化座標 (u, v) ∈ [0, 1] へ逆変換する（スポイト色抽出用）。
 * アスペクト比差による余白（レターボックス）上をクリックした場合は null を返す。
 */
export function stagePointToReferenceImageUv(
  stageX: number,
  stageY: number,
  transform: ReferenceTransform,
  isFlippedH: boolean,
  containRect: NormalizedContainRect = { x: 0, y: 0, w: 1, h: 1 }
): { u: number; v: number } | null {
  const safe = clampReferenceTransform(transform);
  const qx = isFlippedH ? 1 - stageX : stageX;
  const qy = stageY;

  const innerX = 0.5 + (qx - 0.5 - safe.offsetX) / safe.scale;
  const innerY = 0.5 + (qy - 0.5 - safe.offsetY) / safe.scale;

  if (containRect.w <= 0 || containRect.h <= 0) return null;

  const u = (innerX - containRect.x) / containRect.w;
  const v = (innerY - containRect.y) / containRect.h;

  if (u < 0 || u > 1 || v < 0 || v > 1) {
    return null;
  }

  return { u, v };
}
