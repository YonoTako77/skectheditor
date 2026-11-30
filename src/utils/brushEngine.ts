import { DrawingToolType, PaintToolType, ToolBrushPreset, ToolType } from '../types/app';

export interface RgbColor {
  r: number;
  g: number;
  b: number;
}

export interface StrokeBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

interface OilBristle {
  offsetNorm: number; // -1..1（筆幅に対する横位置）
  widthRatio: number; // 筆径に対する個別毛束の太さ比率
  shadeOffset: number; // 控えめな疑似インパスト明暗オフセット
  depletionRate: number; // 外側の毛束ほど早くかすれる係数
  color: RgbColor;
  load: number; // 絵の具の残量 (0..1)
  prevX: number;
  prevY: number;
}

export interface OilStrokeOptions {
  dryBrush: boolean;
  canvasTexture: boolean;
}

export interface OilStrokeState {
  baseColor: RgbColor;
  bodyColor: RgbColor;
  bristles: OilBristle[];
  startX: number;
  startY: number;
  lastCenterX: number;
  lastCenterY: number;
  lastAngle: number;
  hasAngle: boolean;
  bristlesInitialized: boolean;
  distanceSinceStart: number;
  distanceRemainder: number;
  bodyLoad: number;
}

export interface WatercolorStrokeState {
  distanceRemainder: number;
  bounds: StrokeBounds | null;
}

export const DEFAULT_TOOL_PRESETS: Record<DrawingToolType, ToolBrushPreset> = {
  pen: {
    size: 4,
    opacity: 1,
  },
  watercolor: {
    size: 28,
    opacity: 0.35,
    watercolorEdge: true,
  },
  oil: {
    size: 26,
    opacity: 0.9,
    mix: 0.6,
    oilDryBrush: true,
    oilCanvasTexture: true,
  },
  eraser: {
    size: 18,
    opacity: 1,
  },
};

export function isPaintTool(tool: ToolType): tool is PaintToolType {
  return tool === 'pen' || tool === 'watercolor' || tool === 'oil';
}

export function isDrawingTool(tool: ToolType): tool is DrawingToolType {
  return (
    tool === 'pen' ||
    tool === 'watercolor' ||
    tool === 'oil' ||
    tool === 'eraser'
  );
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function hexToRgb(hex: string): RgbColor {
  const cleaned = hex.replace('#', '').trim();
  if (cleaned.length === 3) {
    const r = Number.parseInt(cleaned[0] + cleaned[0], 16);
    const g = Number.parseInt(cleaned[1] + cleaned[1], 16);
    const b = Number.parseInt(cleaned[2] + cleaned[2], 16);
    if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) {
      return { r, g, b };
    }
  }
  if (cleaned.length === 6) {
    const r = Number.parseInt(cleaned.slice(0, 2), 16);
    const g = Number.parseInt(cleaned.slice(2, 4), 16);
    const b = Number.parseInt(cleaned.slice(4, 6), 16);
    if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) {
      return { r, g, b };
    }
  }
  return { r: 20, g: 20, b: 20 };
}

/**
 * 油絵具らしい発色を維持するガンマ補正＋簡易減法混色（青＋黄が灰色に沈みにくい）
 */
function mixPigmentRgb(a: RgbColor, b: RgbColor, t: number): RgbColor {
  const k = clamp(t, 0, 1);
  if (k <= 0.0005) return a;
  if (k >= 0.9995) return b;

  const ar = clamp(a.r / 255, 0, 1);
  const ag = clamp(a.g / 255, 0, 1);
  const ab = clamp(a.b / 255, 0, 1);

  const br = clamp(b.r / 255, 0, 1);
  const bg = clamp(b.g / 255, 0, 1);
  const bb = clamp(b.b / 255, 0, 1);

  // ガンマ補正付き線形混色（明度落ちを防ぐ）
  const linR = Math.sqrt(ar * ar * (1 - k) + br * br * k);
  const linG = Math.sqrt(ag * ag * (1 - k) + bg * bg * k);
  const linB = Math.sqrt(ab * ab * (1 - k) + bb * bb * k);

  // 幾何平均による簡易減法混色（彩度・色相の絵の具らしい変化を再現）
  const eps = 0.02;
  const subR = Math.exp(
    (1 - k) * Math.log(Math.max(eps, ar)) + k * Math.log(Math.max(eps, br))
  );
  const subG = Math.exp(
    (1 - k) * Math.log(Math.max(eps, ag)) + k * Math.log(Math.max(eps, bg))
  );
  const subB = Math.exp(
    (1 - k) * Math.log(Math.max(eps, ab)) + k * Math.log(Math.max(eps, bb))
  );

  // 両色の彩度が高いほど減法混色の比率を高め、白黒寄りでは滑らかなガンマ線形を優先
  const satA = Math.max(ar, ag, ab) - Math.min(ar, ag, ab);
  const satB = Math.max(br, bg, bb) - Math.min(br, bg, bb);
  const subWeight = clamp(0.18 + Math.min(satA, satB) * 0.44, 0.18, 0.56);

  return {
    r: clamp((linR * (1 - subWeight) + subR * subWeight) * 255, 0, 255),
    g: clamp((linG * (1 - subWeight) + subG * subWeight) * 255, 0, 255),
    b: clamp((linB * (1 - subWeight) + subB * subWeight) * 255, 0, 255),
  };
}

function lerpAngle(current: number, target: number, factor: number): number {
  let diff = target - current;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  return current + diff * factor;
}

/**
 * キャンバス座標に固定された微細な画布の織目（布目）パターン（0..1）
 */
function sampleCanvasWeave(x: number, y: number): number {
  const gx = Math.sin(x * 1.08 + Math.sin(y * 0.24) * 0.42);
  const gy = Math.sin(y * 1.08 + Math.sin(x * 0.24) * 0.42);
  const fine = Math.sin((x + y) * 0.62) * 0.12;
  return clamp(0.54 + 0.24 * (gx * gy) + 0.13 * (gx + gy) + fine, 0, 1);
}

// --- キャッシュ済みオフスクリーン水彩ブラシ先端 ---

const WATERCOLOR_TIP_SIZE = 64;

let cachedWatercolorMask: HTMLCanvasElement | null = null;
let cachedWatercolorTintCanvas: HTMLCanvasElement | null = null;
let cachedWatercolorColorKey = '';

function getWatercolorMaskCanvas(): HTMLCanvasElement {
  if (cachedWatercolorMask) return cachedWatercolorMask;

  const canvas = document.createElement('canvas');
  canvas.width = WATERCOLOR_TIP_SIZE;
  canvas.height = WATERCOLOR_TIP_SIZE;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const half = WATERCOLOR_TIP_SIZE / 2;

    // ベースのにじみラジアルグラデーション（外縁にかけて柔らかく減衰）
    const grad = ctx.createRadialGradient(half, half, 0, half, half, half);
    grad.addColorStop(0, 'rgba(255, 255, 255, 0.92)');
    grad.addColorStop(0.55, 'rgba(255, 255, 255, 0.86)');
    grad.addColorStop(0.82, 'rgba(255, 255, 255, 0.42)');
    grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, WATERCOLOR_TIP_SIZE, WATERCOLOR_TIP_SIZE);

    // わずかな紙目・有機的ゆらぎを付与（決定論的パターン）
    const img = ctx.getImageData(0, 0, WATERCOLOR_TIP_SIZE, WATERCOLOR_TIP_SIZE);
    const data = img.data;
    for (let y = 0; y < WATERCOLOR_TIP_SIZE; y++) {
      for (let x = 0; x < WATERCOLOR_TIP_SIZE; x++) {
        const idx = (y * WATERCOLOR_TIP_SIZE + x) * 4;
        const a = data[idx + 3];
        if (a === 0) continue;

        const dx = (x - half) / half;
        const dy = (y - half) / half;
        const angle = Math.atan2(dy, dx);
        const dist = Math.hypot(dx, dy);
        const organicWave =
          1 +
          0.055 * Math.sin(angle * 3 + 0.6) +
          0.04 * Math.cos(angle * 5 - 1.1);
        const grain = 0.9 + (((x * 43) ^ (y * 29)) & 15) / 150;
        const falloff =
          dist * organicWave > 0.96
            ? Math.max(0, 1 - (dist * organicWave - 0.96) * 14)
            : 1;
        data[idx + 3] = Math.round(clamp(a * grain * falloff, 0, 255));
      }
    }
    ctx.putImageData(img, 0, 0);
  }

  cachedWatercolorMask = canvas;
  return canvas;
}

export function getTintedWatercolorTip(color: string): HTMLCanvasElement {
  const key = color.toLowerCase();
  if (!cachedWatercolorTintCanvas) {
    cachedWatercolorTintCanvas = document.createElement('canvas');
    cachedWatercolorTintCanvas.width = WATERCOLOR_TIP_SIZE;
    cachedWatercolorTintCanvas.height = WATERCOLOR_TIP_SIZE;
  }

  if (cachedWatercolorColorKey !== key) {
    const ctx = cachedWatercolorTintCanvas.getContext('2d');
    if (ctx) {
      ctx.globalCompositeOperation = 'copy';
      ctx.drawImage(getWatercolorMaskCanvas(), 0, 0);
      ctx.globalCompositeOperation = 'source-in';
      ctx.fillStyle = color;
      ctx.fillRect(0, 0, WATERCOLOR_TIP_SIZE, WATERCOLOR_TIP_SIZE);
      ctx.globalCompositeOperation = 'source-over';
    }
    cachedWatercolorColorKey = key;
  }

  return cachedWatercolorTintCanvas;
}

// --- バウンディングボックス更新 ---

export function expandStrokeBounds(
  bounds: StrokeBounds | null,
  x: number,
  y: number,
  radius: number,
  canvasWidth: number,
  canvasHeight: number
): StrokeBounds {
  const pad = Math.ceil(radius) + 4;
  const minX = Math.max(0, Math.floor(x - pad));
  const minY = Math.max(0, Math.floor(y - pad));
  const maxX = Math.min(canvasWidth, Math.ceil(x + pad));
  const maxY = Math.min(canvasHeight, Math.ceil(y + pad));

  if (!bounds) {
    return { minX, minY, maxX, maxY };
  }

  return {
    minX: Math.min(bounds.minX, minX),
    minY: Math.min(bounds.minY, minY),
    maxX: Math.max(bounds.maxX, maxX),
    maxY: Math.max(bounds.maxY, maxY),
  };
}

// --- 水彩スタンプ描画 ---

export function stampWatercolorDot(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  diameter: number,
  color: string,
  flowAlpha: number,
  state: WatercolorStrokeState,
  canvasWidth: number,
  canvasHeight: number
): void {
  const tip = getTintedWatercolorTip(color);
  const d = Math.max(2, diameter);
  const half = d / 2;

  ctx.save();
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = clamp(flowAlpha, 0.08, 0.92);
  ctx.drawImage(tip, x - half, y - half, d, d);
  ctx.restore();

  state.bounds = expandStrokeBounds(
    state.bounds,
    x,
    y,
    half,
    canvasWidth,
    canvasHeight
  );
}

export function stampWatercolorSegment(
  ctx: CanvasRenderingContext2D,
  fromX: number,
  fromY: number,
  toX: number,
  toY: number,
  diameter: number,
  color: string,
  flowAlpha: number,
  state: WatercolorStrokeState,
  canvasWidth: number,
  canvasHeight: number
): void {
  const dx = toX - fromX;
  const dy = toY - fromY;
  const dist = Math.hypot(dx, dy);
  if (dist < 0.01) return;

  const d = Math.max(2, diameter);
  const half = d / 2;
  const spacing = Math.max(1.5, d * 0.18);
  const tip = getTintedWatercolorTip(color);

  ctx.save();
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = clamp(flowAlpha, 0.08, 0.92);

  let traveled = state.distanceRemainder;
  while (traveled <= dist) {
    const t = traveled / dist;
    const px = fromX + dx * t;
    const py = fromY + dy * t;
    ctx.drawImage(tip, px - half, py - half, d, d);
    state.bounds = expandStrokeBounds(
      state.bounds,
      px,
      py,
      half,
      canvasWidth,
      canvasHeight
    );
    traveled += spacing;
  }

  state.distanceRemainder = traveled - dist;
  ctx.restore();
}

/**
 * 水彩ストローク確定時に、描画済みバウンディングボックス内へ
 * 絵の具の溜まり（水彩境界エッジ）を軽量に適用する
 */
export function applyWatercolorEdgeEffect(
  bufferCtx: CanvasRenderingContext2D,
  bounds: StrokeBounds,
  brushSize: number
): void {
  const w = bounds.maxX - bounds.minX;
  const h = bounds.maxY - bounds.minY;
  if (w <= 2 || h <= 2) return;

  const img = bufferCtx.getImageData(bounds.minX, bounds.minY, w, h);
  const data = img.data;
  const alphaCopy = new Uint8Array(w * h);

  for (let i = 0, p = 3; i < alphaCopy.length; i++, p += 4) {
    alphaCopy[i] = data[p];
  }

  const step = Math.max(2, Math.min(5, Math.round(brushSize * 0.12)));

  for (let y = 0; y < h; y++) {
    const yUp = Math.max(0, y - step);
    const yDown = Math.min(h - 1, y + step);
    const rowOffset = y * w;

    for (let x = 0; x < w; x++) {
      const a = alphaCopy[rowOffset + x];
      if (a < 10) continue;

      const xLeft = Math.max(0, x - step);
      const xRight = Math.min(w - 1, x + step);

      const minNeighbor = Math.min(
        alphaCopy[yUp * w + x],
        alphaCopy[yDown * w + x],
        alphaCopy[rowOffset + xLeft],
        alphaCopy[rowOffset + xRight],
        alphaCopy[yUp * w + xLeft],
        alphaCopy[yDown * w + xRight]
      );

      const diff = a - minNeighbor;
      if (diff <= 14) continue;

      // 境界の強さ（0..1）に自然な紙目ゆらぎを少し乗せて輪郭の絵の具溜まりを表現
      const grain = 0.85 + (((x * 37) ^ (y * 17)) & 15) / 50;
      const rim = clamp((diff / 255) * grain, 0, 1);

      const idx = (rowOffset + x) * 4;
      const darken = 1 - rim * 0.28;
      data[idx] = Math.round(data[idx] * darken);
      data[idx + 1] = Math.round(data[idx + 1] * darken);
      data[idx + 2] = Math.round(data[idx + 2] * darken);
      data[idx + 3] = Math.min(255, Math.round(a + rim * 64));
    }
  }

  bufferCtx.putImageData(img, bounds.minX, bounds.minY);
}

// --- 油彩：なめらか混色・独立毛束リボンエンジン（B案） ---

const OIL_BRISTLE_COUNT = 14;

function samplePixelRam(
  source: ImageData,
  x: number,
  y: number
): { rgb: RgbColor; alphaRatio: number } | null {
  const { width, height, data } = source;
  const sx = Math.round(x);
  const sy = Math.round(y);
  if (sx < 0 || sy < 0 || sx >= width || sy >= height) return null;

  const idx = (sy * width + sx) * 4;
  const a = data[idx + 3];
  if (a <= 10) return null;

  return {
    rgb: {
      r: data[idx],
      g: data[idx + 1],
      b: data[idx + 2],
    },
    alphaRatio: a / 255,
  };
}

function sampleAreaRam(
  source: ImageData,
  x: number,
  y: number,
  radius: number
): { rgb: RgbColor; alphaRatio: number } | null {
  const { width, height, data } = source;
  const cx = Math.round(x);
  const cy = Math.round(y);
  if (cx < 0 || cy < 0 || cx >= width || cy >= height) return null;

  const offset = Math.max(1, Math.round(radius * 0.3));
  const sampleOffsets: ReadonlyArray<readonly [number, number]> = [
    [0, 0],
    [-offset, 0],
    [offset, 0],
    [0, -offset],
    [0, offset],
  ];

  let rSum = 0;
  let gSum = 0;
  let bSum = 0;
  let aWeightSum = 0;
  let aTotal = 0;
  let validPoints = 0;

  for (const [ox, oy] of sampleOffsets) {
    const sx = cx + ox;
    const sy = cy + oy;
    if (sx < 0 || sy < 0 || sx >= width || sy >= height) continue;

    validPoints++;
    const idx = (sy * width + sx) * 4;
    const a = data[idx + 3];
    aTotal += a;
    if (a > 10) {
      rSum += data[idx] * a;
      gSum += data[idx + 1] * a;
      bSum += data[idx + 2] * a;
      aWeightSum += a;
    }
  }

  if (validPoints === 0 || aWeightSum <= 0) return null;

  return {
    rgb: {
      r: rSum / aWeightSum,
      g: gSum / aWeightSum,
      b: bSum / aWeightSum,
    },
    alphaRatio: aTotal / (validPoints * 255),
  };
}

function formatRgbWithShade(rgb: RgbColor, shadeOffset: number, alpha: number): string {
  const r = Math.round(clamp(rgb.r + shadeOffset, 0, 255));
  const g = Math.round(clamp(rgb.g + shadeOffset, 0, 255));
  const b = Math.round(clamp(rgb.b + shadeOffset, 0, 255));
  return `rgba(${r}, ${g}, ${b}, ${clamp(alpha, 0, 1).toFixed(3)})`;
}

export function createOilStrokeState(
  colorHex: string,
  sourceData: ImageData | null,
  startX: number,
  startY: number,
  diameter: number,
  mix: number
): OilStrokeState {
  const baseColor = hexToRgb(colorHex);
  let initialColor = baseColor;

  if (sourceData && mix > 0.01) {
    const sampled = sampleAreaRam(sourceData, startX, startY, diameter / 2);
    if (sampled && sampled.alphaRatio > 0.05) {
      const initialPickup = clamp(mix * sampled.alphaRatio * 0.52, 0, 0.84);
      initialColor = mixPigmentRgb(baseColor, sampled.rgb, initialPickup);
    }
  }

  // B案（なめらか混色・筆跡控えめ）：互いにわずかに重なり合う14本の独立毛束を生成
  const bristles: OilBristle[] = [];
  for (let i = 0; i < OIL_BRISTLE_COUNT; i++) {
    const t = i / (OIL_BRISTLE_COUNT - 1); // 0..1
    const baseNorm = (t - 0.5) * 1.92; // -0.96..0.96

    // 決定論的な微細ばらつき（不自然な規則線を防ぎつつ穏やかな筆致に）
    const hash1 = Math.sin(i * 19.31 + 0.7) * 43758.5453;
    const rand1 = hash1 - Math.floor(hash1);
    const hash2 = Math.sin(i * 47.17 + 2.1) * 43758.5453;
    const rand2 = hash2 - Math.floor(hash2);

    const offsetNorm = clamp(baseNorm + (rand1 - 0.5) * 0.09, -0.98, 0.98);
    const edgeFactor = Math.abs(offsetNorm);
    // 隣り合う毛束が滑らかに重なる太さ（中央はふっくら、端はやや繊細）
    const widthRatio = (0.165 + rand2 * 0.055) * (1 - edgeFactor * 0.28);
    // B案：ごく控えめな立体明暗（±3.5 RGB）で油絵具のしっとりした艶を表現
    const shadeOffset = (rand1 - 0.5) * 7.0;
    // 外側の毛束ほど先にかすれ始める自然な減衰率
    const depletionRate = 0.75 + edgeFactor * 1.05 + rand2 * 0.3;

    bristles.push({
      offsetNorm,
      widthRatio,
      shadeOffset,
      depletionRate,
      color: { ...initialColor },
      load: 1,
      prevX: startX,
      prevY: startY,
    });
  }

  return {
    baseColor,
    bodyColor: { ...initialColor },
    bristles,
    startX,
    startY,
    lastCenterX: startX,
    lastCenterY: startY,
    lastAngle: 0,
    hasAngle: false,
    bristlesInitialized: false,
    distanceSinceStart: 0,
    distanceRemainder: 0,
    bodyLoad: 1,
  };
}

/**
 * 描き始め（pointerdown）：不自然な角度の平筆角が出ないよう、
 * 柔らかく丸みのある絵の具の初期タッチだけを置く
 */
export function stampOilDot(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  diameter: number,
  opacity: number,
  state: OilStrokeState,
  options: OilStrokeOptions
): void {
  const radius = Math.max(1.2, diameter * 0.44);
  const weaveFactor = options.canvasTexture
    ? 0.84 + 0.16 * sampleCanvasWeave(x, y)
    : 1;
  const alpha = clamp(opacity * 0.62 * weaveFactor, 0.06, 0.82);

  const grad = ctx.createRadialGradient(x, y, radius * 0.15, x, y, radius);
  grad.addColorStop(0, formatRgbWithShade(state.bodyColor, 0, alpha));
  grad.addColorStop(0.75, formatRgbWithShade(state.bodyColor, 0, alpha * 0.82));
  grad.addColorStop(1, formatRgbWithShade(state.bodyColor, 0, 0));

  ctx.save();
  ctx.globalCompositeOperation = 'source-over';
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function initializeBristlePositions(
  state: OilStrokeState,
  anchorX: number,
  anchorY: number,
  angle: number,
  diameter: number,
  mix: number,
  sourceData: ImageData | null
): void {
  const halfWidth = Math.max(1, diameter * 0.46);
  const nx = -Math.sin(angle);
  const ny = Math.cos(angle);

  for (const bristle of state.bristles) {
    const bx = anchorX + nx * bristle.offsetNorm * halfWidth;
    const by = anchorY + ny * bristle.offsetNorm * halfWidth;
    bristle.prevX = bx;
    bristle.prevY = by;

    // 各毛束の開始位置にある下地色を個別にピックアップ
    if (sourceData && mix > 0.01) {
      const sampled = samplePixelRam(sourceData, bx, by);
      if (sampled && sampled.alphaRatio > 0.04) {
        const pickup = clamp(mix * sampled.alphaRatio * 0.56, 0, 0.86);
        bristle.color = mixPigmentRgb(state.baseColor, sampled.rgb, pickup);
      }
    }
  }

  state.lastCenterX = anchorX;
  state.lastCenterY = anchorY;
  state.bristlesInitialized = true;
}

export function stampOilSegment(
  ctx: CanvasRenderingContext2D,
  fromX: number,
  fromY: number,
  toX: number,
  toY: number,
  diameter: number,
  opacity: number,
  mix: number,
  sourceData: ImageData | null,
  state: OilStrokeState,
  options: OilStrokeOptions
): void {
  const dx = toX - fromX;
  const dy = toY - fromY;
  const dist = Math.hypot(dx, dy);
  if (dist < 0.05) return;

  const d = Math.max(2, diameter);

  // 描き始めの微小ブレで角度が暴れないよう、約2.2px以上移動してから進行角を確定
  if (!state.hasAngle) {
    const totalDx = toX - state.startX;
    const totalDy = toY - state.startY;
    const totalDist = Math.hypot(totalDx, totalDy);
    if (totalDist < 2.2) {
      return;
    }
    state.lastAngle = Math.atan2(totalDy, totalDx);
    state.hasAngle = true;
    initializeBristlePositions(
      state,
      state.startX,
      state.startY,
      state.lastAngle,
      d,
      mix,
      sourceData
    );
    // 開始点から現在点までの全区間を滑らかに補間描画する
    fromX = state.startX;
    fromY = state.startY;
  } else if (!state.bristlesInitialized) {
    // ストローク中の左右反転直後など、再アンカーが必要な場合
    if (dist >= 1.5) {
      state.lastAngle = Math.atan2(dy, dx);
    }
    initializeBristlePositions(
      state,
      fromX,
      fromY,
      state.lastAngle,
      d,
      mix,
      sourceData
    );
  }

  const segDx = toX - fromX;
  const segDy = toY - fromY;
  const segDist = Math.hypot(segDx, segDy);
  if (segDist < 0.05) return;

  const targetAngle = Math.atan2(segDy, segDx);
  const stepSize = Math.max(1.6, Math.min(4.5, d * 0.14));
  const halfWidth = d * 0.46;
  const mixClamped = clamp(mix, 0, 1);
  const opacityClamped = clamp(opacity, 0.05, 1);

  ctx.save();
  ctx.globalCompositeOperation = 'source-over';
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  let traveled = state.distanceRemainder;
  let prevAngle = state.lastAngle;

  while (traveled <= segDist) {
    const t = traveled / segDist;
    const px = fromX + segDx * t;
    const py = fromY + segDy * t;

    // 距離に応じた滑らかな角度追従（ゆっくり描いても筆がバタつかない）
    if (segDist >= 1.8) {
      const turnRate = clamp(stepSize / (d * 1.15), 0.05, 0.24);
      prevAngle = lerpAngle(prevAngle, targetAngle, turnRate);
    }

    const nx = -Math.sin(prevAngle);
    const ny = Math.cos(prevAngle);

    // --- 1. 絵の具の消費（かすれ）とキャンバス布目係数の算出 ---
    const weaveAtCenter = options.canvasTexture
      ? sampleCanvasWeave(px, py)
      : 1;

    if (options.dryBrush) {
      const baseDecay = stepSize / (d * 24 + 420);
      state.bodyLoad = Math.max(0.08, state.bodyLoad - baseDecay * 0.85);
    } else {
      state.bodyLoad = 1;
    }

    // --- 2. 下地色のピックアップ＆毛束間の横混色（B案のしっとり滑らかな溶け合い） ---
    let avgR = 0;
    let avgG = 0;
    let avgB = 0;

    const nextPositions: Array<{ x: number; y: number }> = [];
    for (let i = 0; i < state.bristles.length; i++) {
      const bristle = state.bristles[i];
      const bx = px + nx * bristle.offsetNorm * halfWidth;
      const by = py + ny * bristle.offsetNorm * halfWidth;
      nextPositions.push({ x: bx, y: by });

      let underAlpha = 0;
      if (sourceData && mixClamped > 0.01) {
        const sampled = samplePixelRam(sourceData, bx, by);
        if (sampled) {
          underAlpha = sampled.alphaRatio;
          const pickup = clamp(mixClamped * underAlpha * 0.22, 0, 0.65);
          bristle.color = mixPigmentRgb(bristle.color, sampled.rgb, pickup);
        }
      }

      // 混色率が低いほど選択色へ戻り、高いほど下地色を引き伸ばす
      const replenish =
        (1 - mixClamped) * 0.075 * (options.dryBrush ? bristle.load : 1);
      if (replenish > 0.001) {
        bristle.color = mixPigmentRgb(bristle.color, state.baseColor, replenish);
      } else if (mixClamped <= 0.01) {
        bristle.color = { ...state.baseColor };
      }

      // かすれ：ストローク距離で消費しつつ、濡れた下地絵の具の上では少し伸びが回復
      if (options.dryBrush) {
        const decay = (stepSize / (d * 22 + 360)) * bristle.depletionRate;
        const wetRefill = underAlpha * mixClamped * 0.032;
        bristle.load = clamp(bristle.load - decay + wetRefill, 0.04, 1);
      } else {
        bristle.load = 1;
      }

      avgR += bristle.color.r;
      avgG += bristle.color.g;
      avgB += bristle.color.b;
    }

    // 隣接毛束どうしの横方向ブレンド（スジを硬くせず、クリーミーに溶け合わせる）
    const lateralBlend = 0.08 + mixClamped * 0.08;
    const prevColors = state.bristles.map((b) => b.color);
    for (let i = 0; i < state.bristles.length; i++) {
      let blended = prevColors[i];
      if (i > 0) {
        blended = mixPigmentRgb(blended, prevColors[i - 1], lateralBlend * 0.5);
      }
      if (i < state.bristles.length - 1) {
        blended = mixPigmentRgb(blended, prevColors[i + 1], lateralBlend * 0.5);
      }
      state.bristles[i].color = blended;
    }

    state.bodyColor = {
      r: avgR / state.bristles.length,
      g: avgG / state.bristles.length,
      b: avgB / state.bristles.length,
    };

    // --- 3. なめらかなコア・ボディリボン（毛束の隙間を埋めて厚塗りの一体感を出す） ---
    const bodyTextureFactor = options.canvasTexture
      ? clamp(
          0.62 + weaveAtCenter * 0.48 - (1 - state.bodyLoad) * (1 - weaveAtCenter) * 0.55,
          0.12,
          1
        )
      : 1;
    const bodyAlpha = clamp(
      opacityClamped * 0.24 * state.bodyLoad * bodyTextureFactor,
      0.01,
      0.55
    );

    if (bodyAlpha > 0.015) {
      ctx.strokeStyle = formatRgbWithShade(state.bodyColor, 0, bodyAlpha);
      ctx.lineWidth = Math.max(1.5, d * 0.86);
      ctx.beginPath();
      ctx.moveTo(state.lastCenterX, state.lastCenterY);
      ctx.lineTo(px, py);
      ctx.stroke();
    }

    // --- 4. 独立毛束リボン描画（連続線で数珠感ゼロ＋自然な毛先かすれ＋布目） ---
    for (let i = 0; i < state.bristles.length; i++) {
      const bristle = state.bristles[i];
      const nextPos = nextPositions[i];

      let grainFactor = 1;
      if (options.canvasTexture) {
        const weave = sampleCanvasWeave(nextPos.x, nextPos.y);
        // 絵の具が十分あるときは穏やかに、かすれ・低濃度のときは布目の凸を強く拾う
        const toothThreshold = (1 - bristle.load * opacityClamped) * 0.58;
        grainFactor =
          weave < toothThreshold
            ? clamp((weave / Math.max(0.05, toothThreshold)) * 0.28, 0, 0.28)
            : clamp(0.68 + weave * 0.36, 0.45, 1);
      }

      // かすれによる毛束ごとの自然なフェードアウト
      const loadCurve = options.dryBrush
        ? Math.pow(bristle.load, 1.15)
        : 1;
      const edgeSoftness = 1 - Math.abs(bristle.offsetNorm) * 0.22;
      const bristleAlpha = clamp(
        opacityClamped * 0.34 * loadCurve * grainFactor * edgeSoftness,
        0,
        0.72
      );

      if (bristleAlpha > 0.018) {
        const bristleWidth = Math.max(
          1,
          d * bristle.widthRatio * (0.72 + 0.28 * loadCurve)
        );
        ctx.strokeStyle = formatRgbWithShade(
          bristle.color,
          bristle.shadeOffset,
          bristleAlpha
        );
        ctx.lineWidth = bristleWidth;
        ctx.beginPath();
        ctx.moveTo(bristle.prevX, bristle.prevY);
        ctx.lineTo(nextPos.x, nextPos.y);
        ctx.stroke();
      }

      bristle.prevX = nextPos.x;
      bristle.prevY = nextPos.y;
    }

    state.lastCenterX = px;
    state.lastCenterY = py;
    state.distanceSinceStart += stepSize;
    traveled += stepSize;
  }

  state.lastAngle = prevAngle;
  state.distanceRemainder = traveled - segDist;
  ctx.restore();
}
