import React, { useMemo } from 'react';
import { RotateCcw } from 'lucide-react';
import { BrushConfig } from '../types/app';
import {
  applyPressureCurve,
  isDrawingTool,
  MAX_PRESSURE_CURVE,
  MAX_PRESSURE_MIN_SIZE,
  MIN_PRESSURE_CURVE,
  MIN_PRESSURE_MIN_SIZE,
  PRESSURE_CURVE_PRESETS,
} from '../utils/brushEngine';

interface PressurePopoverContentProps {
  brush: BrushConfig;
  onChangeBrush: (patch: Partial<BrushConfig>) => void;
  onResetPressure: () => void;
  compact?: boolean;
  hideMasterToggle?: boolean;
}

const TOOL_LABELS: Record<BrushConfig['tool'], string> = {
  pen: 'ペン',
  watercolor: '水彩',
  oil: '油彩',
  eraser: '消しゴム',
  eyedropper: 'スポイト',
};

const SVG_WIDTH = 180;
const SVG_HEIGHT = 86;
const PAD_LEFT = 16;
const PAD_RIGHT = 10;
const PAD_TOP = 10;
const PAD_BOTTOM = 16;
const PLOT_W = SVG_WIDTH - PAD_LEFT - PAD_RIGHT;
const PLOT_H = SVG_HEIGHT - PAD_TOP - PAD_BOTTOM;

export const PressurePopoverContent: React.FC<PressurePopoverContentProps> = ({
  brush,
  onChangeBrush,
  onResetPressure,
  compact = false,
  hideMasterToggle = false,
}) => {
  const isDrawing = isDrawingTool(brush.tool);
  const isEraser = brush.tool === 'eraser';
  const minSizePercent = Math.round(brush.pressureMinSize * 100);
  const minSliderPct = Math.round(MIN_PRESSURE_MIN_SIZE * 100);
  const maxSliderPct = Math.round(MAX_PRESSURE_MIN_SIZE * 100);

  const curveSummary =
    brush.pressureCurve <= -0.15
      ? '柔らかめ'
      : brush.pressureCurve >= 0.15
        ? '硬め'
        : '標準';
  const curveFormatted =
    brush.pressureCurve > 0
      ? `+${brush.pressureCurve.toFixed(2)}`
      : brush.pressureCurve.toFixed(2);

  const { curvePoints, areaPoints, midPoint } = useMemo(() => {
    const samples = 24;
    const pts: string[] = [];
    for (let i = 0; i <= samples; i++) {
      const t = i / samples;
      const out = applyPressureCurve(t, brush.pressureCurve);
      const x = PAD_LEFT + t * PLOT_W;
      const y = PAD_TOP + (1 - out) * PLOT_H;
      pts.push(`${x.toFixed(1)},${y.toFixed(1)}`);
    }
    const bottomY = (PAD_TOP + PLOT_H).toFixed(1);
    const startX = PAD_LEFT.toFixed(1);
    const endX = (PAD_LEFT + PLOT_W).toFixed(1);
    const midOut = applyPressureCurve(0.5, brush.pressureCurve);
    return {
      curvePoints: pts.join(' '),
      areaPoints: `${startX},${bottomY} ${pts.join(' ')} ${endX},${bottomY}`,
      midPoint: {
        x: PAD_LEFT + 0.5 * PLOT_W,
        y: PAD_TOP + (1 - midOut) * PLOT_H,
      },
    };
  }, [brush.pressureCurve]);

  const controlsDimmed = !brush.pressureEnabled;
  const toolSettingsDimmed =
    controlsDimmed || (isEraser && !brush.eraserPressureEnabled);

  return (
    <div>
      {/* ヘッダー */}
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-[#e5e5e5]">
          {compact ? '筆圧詳細設定' : '筆圧調整'}
        </span>
        <button
          type="button"
          onClick={onResetPressure}
          title="筆圧カーブと現在ツールの筆圧設定を初期値に戻す"
          className="flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] text-[#9e9e9e] transition-colors hover:bg-white/[0.08] hover:text-white"
        >
          <RotateCcw className="h-3 w-3" />
          <span>初期化</span>
        </button>
      </div>

      {/* マスターON/OFF */}
      {!hideMasterToggle && (
        <div className="mt-2.5 flex items-center justify-between gap-2 rounded-lg border border-white/[0.08] bg-[#1b1b1d] px-2.5 py-2">
          <div>
            <div className="text-xs font-medium text-[#e5e5e5]">筆圧連動</div>
            <div className="mt-0.5 text-[10px] text-[#8e8e93]">
              スタイラス・ペンタブの筆圧を反映
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={brush.pressureEnabled}
            aria-label="筆圧連動のオン・オフ"
            onClick={() =>
              onChangeBrush({ pressureEnabled: !brush.pressureEnabled })
            }
            className={`flex h-6 w-11 shrink-0 items-center rounded-md border px-0.5 transition-colors ${
              brush.pressureEnabled
                ? 'justify-end border-[#4f8ef7]/60 bg-[#4f8ef7]/25'
                : 'justify-start border-white/12 bg-[#141416]'
            }`}
          >
            <span
              className={`h-4 w-4 rounded-[3px] transition-colors ${
                brush.pressureEnabled ? 'bg-[#4f8ef7]' : 'bg-[#6e6e73]'
              }`}
            />
          </button>
        </div>
      )}

      {/* 筆圧カーブ（全ツール共通） */}
      <div
        className={`mt-3 border-t border-white/[0.08] pt-3 transition-opacity ${
          controlsDimmed ? 'opacity-55' : 'opacity-100'
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-baseline gap-1.5">
            <span className="text-xs text-[#d4d4d8]">筆圧カーブ</span>
            <span className="text-[10px] text-[#8e8e93]">全ツール共通</span>
          </div>
          <span className="font-mono-num text-[11px] text-[#c4c4c8]">
            {curveSummary} ({curveFormatted})
          </span>
        </div>

        {/* SVG カーブグラフ */}
        <svg
          viewBox={`0 0 ${SVG_WIDTH} ${SVG_HEIGHT}`}
          role="img"
          aria-label={`筆圧カーブグラフ（${curveSummary} ${curveFormatted}）`}
          className="mt-2 h-[86px] w-full rounded-lg border border-white/[0.08] bg-[#161618]"
        >
          {/* 補助グリッド */}
          {[0.25, 0.5, 0.75].map((ratio) => {
            const x = PAD_LEFT + ratio * PLOT_W;
            const y = PAD_TOP + ratio * PLOT_H;
            return (
              <g key={ratio}>
                <line
                  x1={x}
                  y1={PAD_TOP}
                  x2={x}
                  y2={PAD_TOP + PLOT_H}
                  stroke="rgba(255,255,255,0.06)"
                  strokeWidth="1"
                />
                <line
                  x1={PAD_LEFT}
                  y1={y}
                  x2={PAD_LEFT + PLOT_W}
                  y2={y}
                  stroke="rgba(255,255,255,0.06)"
                  strokeWidth="1"
                />
              </g>
            );
          })}

          {/* 軸ライン */}
          <line
            x1={PAD_LEFT}
            y1={PAD_TOP}
            x2={PAD_LEFT}
            y2={PAD_TOP + PLOT_H}
            stroke="rgba(255,255,255,0.14)"
            strokeWidth="1"
          />
          <line
            x1={PAD_LEFT}
            y1={PAD_TOP + PLOT_H}
            x2={PAD_LEFT + PLOT_W}
            y2={PAD_TOP + PLOT_H}
            stroke="rgba(255,255,255,0.14)"
            strokeWidth="1"
          />

          {/* 標準（リニア）ガイド線 */}
          <line
            x1={PAD_LEFT}
            y1={PAD_TOP + PLOT_H}
            x2={PAD_LEFT + PLOT_W}
            y2={PAD_TOP}
            stroke="rgba(255,255,255,0.18)"
            strokeWidth="1"
            strokeDasharray="3 3"
          />

          {/* カーブ下の塗り */}
          <polygon points={areaPoints} fill="rgba(79,142,247,0.14)" />

          {/* 筆圧カーブ本体 */}
          <polyline
            points={curvePoints}
            fill="none"
            stroke="#4f8ef7"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />

          {/* 中間点マーカー */}
          <circle
            cx={midPoint.x}
            cy={midPoint.y}
            r="3"
            fill="#8ec0ff"
            stroke="#161618"
            strokeWidth="1.2"
          />

          {/* 軸ラベル */}
          <text
            x={PAD_LEFT + 2}
            y={SVG_HEIGHT - 4}
            fill="#7c7c82"
            fontSize="8.5"
          >
            弱い筆圧
          </text>
          <text
            x={PAD_LEFT + PLOT_W}
            y={SVG_HEIGHT - 4}
            fill="#7c7c82"
            fontSize="8.5"
            textAnchor="end"
          >
            強い筆圧
          </text>
        </svg>

        {/* 柔らかめ / 標準 / 硬め プリセット */}
        <div className="mt-2 grid grid-cols-3 gap-1.5">
          {PRESSURE_CURVE_PRESETS.map((preset) => {
            const active = Math.abs(brush.pressureCurve - preset.value) <= 0.04;
            return (
              <button
                key={preset.label}
                type="button"
                onClick={() => onChangeBrush({ pressureCurve: preset.value })}
                className={`rounded-md py-1 text-[11px] font-medium transition-colors ${
                  active
                    ? 'bg-[#4f8ef7] text-white'
                    : 'bg-[#1b1b1d] text-[#c4c4c8] hover:bg-white/10 hover:text-white'
                }`}
              >
                {preset.label}
              </button>
            );
          })}
        </div>

        <input
          type="range"
          min={MIN_PRESSURE_CURVE}
          max={MAX_PRESSURE_CURVE}
          step={0.05}
          value={brush.pressureCurve}
          onChange={(e) =>
            onChangeBrush({ pressureCurve: Number(e.target.value) })
          }
          aria-label="筆圧カーブスライダー"
          className="studio-slider mt-2 w-full"
        />
      </div>

      {/* ツール別筆圧設定 */}
      <div
        className={`mt-3 border-t border-white/[0.08] pt-3 transition-opacity ${
          controlsDimmed ? 'opacity-55' : 'opacity-100'
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-medium text-[#d4d4d8]">
            {TOOL_LABELS[brush.tool]}の筆圧設定
          </span>
          {isDrawing && (
            <span className="text-[10px] text-[#8e8e93]">ツール別記憶</span>
          )}
        </div>

        {!isDrawing ? (
          <p className="mt-1.5 text-[11px] leading-relaxed text-[#8e8e93]">
            ペン・水彩・油彩・消しゴム選択時に最小太さと影響先を個別調整できます。
          </p>
        ) : (
          <>
            {isEraser && (
              <div className="mt-2 flex items-center justify-between gap-2 rounded-lg border border-white/[0.08] bg-[#1b1b1d] px-2.5 py-2">
                <span className="text-xs text-[#d4d4d8]">
                  消しゴムにも筆圧を適用
                </span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={brush.eraserPressureEnabled}
                  aria-label="消しゴムへの筆圧適用"
                  onClick={() =>
                    onChangeBrush({
                      eraserPressureEnabled: !brush.eraserPressureEnabled,
                    })
                  }
                  className={`flex h-6 w-11 shrink-0 items-center rounded-md border px-0.5 transition-colors ${
                    brush.eraserPressureEnabled
                      ? 'justify-end border-[#4f8ef7]/60 bg-[#4f8ef7]/25'
                      : 'justify-start border-white/12 bg-[#141416]'
                  }`}
                >
                  <span
                    className={`h-4 w-4 rounded-[3px] transition-colors ${
                      brush.eraserPressureEnabled
                        ? 'bg-[#4f8ef7]'
                        : 'bg-[#6e6e73]'
                    }`}
                  />
                </button>
              </div>
            )}

            <div
              className={`mt-2.5 space-y-2.5 transition-opacity ${
                toolSettingsDimmed ? 'opacity-55' : 'opacity-100'
              }`}
            >
              {/* 最小太さ */}
              <div>
                <div className="flex items-center justify-between">
                  <span className="text-xs text-[#d4d4d8]">最小太さ</span>
                  <span className="font-mono-num text-[11px] text-[#c4c4c8]">
                    {minSizePercent}%
                  </span>
                </div>
                <input
                  type="range"
                  min={minSliderPct}
                  max={maxSliderPct}
                  step={1}
                  value={minSizePercent}
                  onChange={(e) =>
                    onChangeBrush({
                      pressureMinSize: Number(e.target.value) / 100,
                    })
                  }
                  aria-label="筆圧の最小太さ"
                  className="studio-slider mt-1.5 w-full"
                />
              </div>

              {/* 影響先（太さ / 濃さ） */}
              <div>
                <div className="flex items-center justify-between">
                  <span className="text-xs text-[#d4d4d8]">影響先</span>
                  <span className="text-[10px] text-[#8e8e93]">複数選択可</span>
                </div>
                <div className="mt-1.5 grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    aria-pressed={brush.pressureSizeEnabled}
                    onClick={() =>
                      onChangeBrush({
                        pressureSizeEnabled: !brush.pressureSizeEnabled,
                      })
                    }
                    className={`rounded-md border py-1.5 text-xs font-medium transition-colors ${
                      brush.pressureSizeEnabled
                        ? 'border-[#4f8ef7]/60 bg-[#4f8ef7]/20 text-[#7db2ff]'
                        : 'border-white/10 bg-[#1b1b1d] text-[#a0a0a6] hover:bg-white/[0.08] hover:text-white'
                    }`}
                  >
                    太さ {brush.pressureSizeEnabled ? 'ON' : 'OFF'}
                  </button>
                  <button
                    type="button"
                    aria-pressed={brush.pressureOpacityEnabled}
                    onClick={() =>
                      onChangeBrush({
                        pressureOpacityEnabled: !brush.pressureOpacityEnabled,
                      })
                    }
                    className={`rounded-md border py-1.5 text-xs font-medium transition-colors ${
                      brush.pressureOpacityEnabled
                        ? 'border-[#4f8ef7]/60 bg-[#4f8ef7]/20 text-[#7db2ff]'
                        : 'border-white/10 bg-[#1b1b1d] text-[#a0a0a6] hover:bg-white/[0.08] hover:text-white'
                    }`}
                  >
                    {isEraser ? '消し具合' : '濃さ'}{' '}
                    {brush.pressureOpacityEnabled ? 'ON' : 'OFF'}
                  </button>
                </div>
                {!brush.pressureSizeEnabled && !brush.pressureOpacityEnabled && (
                  <p className="mt-1.5 text-[10px] text-[#8e8e93]">
                    太さ・濃さともOFFのため、一定の太さ・濃さで描画します。
                  </p>
                )}
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
};
