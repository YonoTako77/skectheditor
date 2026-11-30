import { GridStyle } from '../types/app';

export type GridVariant = 'reference' | 'drawing';

function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const clean = hex.replace('#', '').trim();
  const normalized =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean.padEnd(6, '0').slice(0, 6);
  const parsed = Number.parseInt(normalized, 16);
  if (Number.isNaN(parsed)) {
    return { r: 79, g: 142, b: 247 };
  }
  return {
    r: (parsed >> 16) & 255,
    g: (parsed >> 8) & 255,
    b: parsed & 255,
  };
}

function drawGridLines(
  ctx: CanvasRenderingContext2D,
  pixelW: number,
  pixelH: number,
  rows: number,
  cols: number,
  variant: GridVariant,
  color: string,
  lineScale: number
): void {
  const safeRows = Math.max(1, Math.min(24, Math.floor(rows)));
  const safeCols = Math.max(1, Math.min(24, Math.floor(cols)));

  const drawLines = (strokeStyle: string, lineWidth: number, centerOnly = false) => {
    ctx.beginPath();
    ctx.strokeStyle = strokeStyle;
    ctx.lineWidth = lineWidth;

    for (let c = 1; c < safeCols; c++) {
      const isCenter = safeCols % 2 === 0 && c === safeCols / 2;
      if (centerOnly && !isCenter) continue;
      if (!centerOnly && isCenter) continue;
      const x = Math.round((pixelW * c) / safeCols) + 0.5;
      ctx.moveTo(x, 0);
      ctx.lineTo(x, pixelH);
    }

    for (let r = 1; r < safeRows; r++) {
      const isCenter = safeRows % 2 === 0 && r === safeRows / 2;
      if (centerOnly && !isCenter) continue;
      if (!centerOnly && isCenter) continue;
      const y = Math.round((pixelH * r) / safeRows) + 0.5;
      ctx.moveTo(0, y);
      ctx.lineTo(pixelW, y);
    }

    ctx.stroke();
  };

  const { r, g, b } = hexToRgb(color);
  const luminance = 0.299 * r + 0.587 * g + 0.114 * b;
  const normalStroke = `rgba(${r}, ${g}, ${b}, 0.78)`;
  const centerStroke = `rgba(${r}, ${g}, ${b}, 1)`;

  if (variant === 'reference') {
    // 選択色の明暗に応じて縁取り色を自動切替し、資料の明部・暗部双方で視認性を確保
    const halo =
      luminance > 128 ? 'rgba(0, 0, 0, 0.46)' : 'rgba(255, 255, 255, 0.52)';
    drawLines(halo, 2.2 * lineScale, false);
    drawLines(normalStroke, 1 * lineScale, false);
    drawLines(halo, 2.5 * lineScale, true);
    drawLines(centerStroke, 1.3 * lineScale, true);
  } else {
    // 白紙キャンバス上の製図ガイドライン
    drawLines(normalStroke, 1 * lineScale, false);
    drawLines(centerStroke, 1.3 * lineScale, true);
  }
}

/**
 * 均等比率分割グリッド（Rows x Cols）を指定カラー・高DPI対応でクリアに描画する。
 * 不透明度は呼び出し元のCanvas CSS opacityでゼロ遅延制御する。
 */
export function renderGrid(
  canvas: HTMLCanvasElement,
  rows: number,
  cols: number,
  variant: GridVariant,
  color: string
): void {
  const rect = canvas.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return;

  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const pixelW = Math.max(1, Math.round(rect.width * dpr));
  const pixelH = Math.max(1, Math.round(rect.height * dpr));

  if (canvas.width !== pixelW || canvas.height !== pixelH) {
    canvas.width = pixelW;
    canvas.height = pixelH;
  }

  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  ctx.clearRect(0, 0, pixelW, pixelH);
  drawGridLines(ctx, pixelW, pixelH, rows, cols, variant, color, dpr);
}

/**
 * PNG書き出し用に指定Canvasコンテキストへグリッドを合成する。
 * オフスクリーンに描画してから globalAlpha 適用することで、画面表示のCSS opacityと色味を完全一致させる。
 */
export function drawGridForExport(
  targetCtx: CanvasRenderingContext2D,
  width: number,
  height: number,
  rows: number,
  cols: number,
  variant: GridVariant,
  style: GridStyle
): void {
  const opacity = Math.max(0, Math.min(1, style.opacity));
  if (opacity <= 0 || width <= 0 || height <= 0) return;

  const gridCanvas = document.createElement('canvas');
  gridCanvas.width = width;
  gridCanvas.height = height;
  const gridCtx = gridCanvas.getContext('2d');
  if (!gridCtx) return;

  const lineScale = Math.max(1, Math.min(width, height) / 650);
  drawGridLines(gridCtx, width, height, rows, cols, variant, style.color, lineScale);

  targetCtx.save();
  targetCtx.globalAlpha = opacity;
  targetCtx.drawImage(gridCanvas, 0, 0, width, height);
  targetCtx.restore();
}
