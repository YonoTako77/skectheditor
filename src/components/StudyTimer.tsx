import React from 'react';
import {
  Bell,
  Pause,
  Play,
  RotateCcw,
  Timer,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  formatTimerDisplay,
  studyTimerActions,
  useStudyTimer,
} from '../hooks/useStudyTimer';
import { useShortcutConfig } from '../hooks/useShortcutConfig';
import { formatTooltipWithShortcut } from '../utils/shortcuts';

const TIMER_PRESETS: ReadonlyArray<{ label: string; seconds: number }> = [
  { label: '30秒', seconds: 30 },
  { label: '1分', seconds: 60 },
  { label: '2分', seconds: 120 },
  { label: '3分', seconds: 180 },
  { label: '5分', seconds: 300 },
  { label: '10分', seconds: 600 },
  { label: '15分', seconds: 900 },
  { label: '30分', seconds: 1800 },
];

interface StudyTimerTriggerProps {
  triggerRef: React.RefObject<HTMLDivElement | null>;
  isOpen: boolean;
  onToggle: () => void;
}

export const StudyTimerTrigger: React.FC<StudyTimerTriggerProps> = React.memo(
  ({ triggerRef, isOpen, onToggle }) => {
    const timer = useStudyTimer();
    const shortcuts = useShortcutConfig();
    const formatted = formatTimerDisplay(timer.displaySec);

    const trayRingClass =
      timer.isFinished || timer.isWarning
        ? 'ring-amber-400/50'
        : timer.isRunning || isOpen
          ? 'ring-[#4f8ef7]/45'
          : 'ring-white/[0.06]';

    const playPauseToneClass = timer.isFinished
      ? 'bg-amber-400/20 text-amber-200 hover:bg-amber-400/30'
      : timer.isWarning
        ? 'bg-amber-500/20 text-amber-300 hover:bg-amber-500/30'
        : timer.isRunning
          ? 'bg-[#4f8ef7]/22 text-[#7db2ff] hover:bg-[#4f8ef7]/32'
          : 'text-[#c8c8cc] hover:bg-white/[0.08] hover:text-white';

    const settingsToneClass = timer.isFinished
      ? 'bg-amber-400/18 text-amber-200 hover:bg-amber-400/26'
      : timer.isWarning
        ? 'bg-amber-500/16 text-amber-300 hover:bg-amber-500/24'
        : isOpen
          ? 'bg-[#4f8ef7]/20 text-[#7db2ff]'
          : timer.isRunning
            ? 'text-[#8ec0ff] hover:bg-white/[0.06] hover:text-[#b4d4ff]'
            : 'text-[#c8c8cc] hover:bg-white/[0.06] hover:text-white';

    const actionLabel = timer.isRunning
      ? 'タイマーを一時停止'
      : timer.isFinished
        ? 'タイマーをもう一度開始'
        : 'タイマーを開始';

    return (
      <div
        ref={triggerRef}
        role="group"
        aria-label="練習タイマー"
        className={`flex shrink-0 items-center gap-0.5 rounded-lg bg-[#1b1b1d] p-0.5 ring-1 transition-colors ${trayRingClass}`}
      >
        <button
          type="button"
          onClick={
            timer.isFinished
              ? studyTimerActions.restartCountdown
              : studyTimerActions.toggle
          }
          title={formatTooltipWithShortcut(actionLabel, shortcuts.toggleTimer)}
          aria-label={actionLabel}
          aria-pressed={timer.isRunning}
          className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-[5px] transition-colors sm:h-8 sm:w-7 xl:h-7.5 ${playPauseToneClass}`}
        >
          {timer.isRunning ? (
            <Pause className="h-3.5 w-3.5" />
          ) : (
            <Play className="h-3.5 w-3.5" />
          )}
        </button>

        <span
          className="h-4 w-px shrink-0 bg-white/10"
          aria-hidden="true"
        />

        <button
          type="button"
          onClick={onToggle}
          title={
            timer.mode === 'countdown'
              ? `タイマー設定を開く（${formatted} / カウントダウン）`
              : `タイマー設定を開く（${formatted} / ストップウォッチ）`
          }
          aria-label="タイマー設定を開く"
          aria-expanded={isOpen}
          className={`flex h-7 shrink-0 items-center gap-1 rounded-[5px] px-1.5 text-xs font-medium transition-colors sm:h-8 sm:gap-1.5 sm:px-2 xl:h-7.5 whitespace-nowrap ${settingsToneClass}`}
        >
          <Timer className="hidden h-3.5 w-3.5 sm:block" />
          <span className="font-mono-num text-[11px]">{formatted}</span>
        </button>
      </div>
    );
  }
);

StudyTimerTrigger.displayName = 'StudyTimerTrigger';

interface StudyTimerPopoverProps {
  popoverRef: React.RefObject<HTMLDivElement | null>;
}

export const StudyTimerPopover: React.FC<StudyTimerPopoverProps> = React.memo(
  ({ popoverRef }) => {
    const timer = useStudyTimer();
    const formatted = formatTimerDisplay(timer.displaySec);
    const customMinutes = Math.floor(timer.durationSec / 60);
    const customSeconds = timer.durationSec % 60;

    const handleMinutesChange = (raw: string) => {
      const parsed = Number.parseInt(raw, 10);
      const mins = Number.isNaN(parsed) ? 0 : Math.max(0, Math.min(180, parsed));
      studyTimerActions.setDurationSec(mins * 60 + customSeconds);
    };

    const handleSecondsChange = (raw: string) => {
      const parsed = Number.parseInt(raw, 10);
      const secs = Number.isNaN(parsed) ? 0 : Math.max(0, Math.min(59, parsed));
      studyTimerActions.setDurationSec(customMinutes * 60 + secs);
    };

    const isResettable =
      timer.mode === 'countdown'
        ? timer.isRunning ||
          timer.isFinished ||
          timer.displaySec !== timer.durationSec
        : timer.isRunning || timer.displaySec > 0;

    return (
      <div
        ref={popoverRef}
        className="studio-scroll toolbar-popover-bounds absolute top-full left-1/2 z-50 mt-1.5 w-72 -translate-x-1/2 overflow-y-auto rounded-xl border border-white/12 bg-[#252527] p-4 shadow-2xl sm:left-auto sm:right-44 sm:translate-x-0 xl:right-[230px]"
      >
        {/* ヘッダー */}
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold text-[#e5e5e5]">
            タイマー
          </span>
          <button
            type="button"
            onClick={studyTimerActions.toggleSound}
            title={
              timer.soundEnabled
                ? '終了音: ON（クリックで消音）'
                : '終了音: OFF（クリックで有効化）'
            }
            aria-label="終了音の切替"
            aria-pressed={timer.soundEnabled}
            className={`flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium transition-colors ${
              timer.soundEnabled
                ? 'bg-white/[0.06] text-[#d4d4d8] hover:bg-white/[0.12] hover:text-white'
                : 'text-[#7c7c82] hover:bg-white/[0.08] hover:text-[#b4b4b8]'
            }`}
          >
            {timer.soundEnabled ? (
              <>
                <Volume2 className="h-3.5 w-3.5 text-[#4f8ef7]" />
                <span>音 ON</span>
              </>
            ) : (
              <>
                <VolumeX className="h-3.5 w-3.5" />
                <span>消音</span>
              </>
            )}
          </button>
        </div>

        {/* モード切替（カウントダウン / ストップウォッチ） */}
        <div
          className="mt-3 grid grid-cols-2 gap-1 rounded-lg bg-[#1b1b1d] p-0.5"
          role="tablist"
          aria-label="タイマーモード"
        >
          <button
            type="button"
            role="tab"
            aria-selected={timer.mode === 'countdown'}
            onClick={() => studyTimerActions.setMode('countdown')}
            className={`rounded-md py-1.5 text-[11px] font-medium transition-colors ${
              timer.mode === 'countdown'
                ? 'bg-[#4f8ef7] text-white'
                : 'text-[#a1a1aa] hover:text-white'
            }`}
          >
            カウントダウン
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={timer.mode === 'stopwatch'}
            onClick={() => studyTimerActions.setMode('stopwatch')}
            className={`rounded-md py-1.5 text-[11px] font-medium transition-colors ${
              timer.mode === 'stopwatch'
                ? 'bg-[#4f8ef7] text-white'
                : 'text-[#a1a1aa] hover:text-white'
            }`}
          >
            ストップウォッチ
          </button>
        </div>

        {/* 時間表示＋進捗バー */}
        <div className="mt-3 rounded-lg border border-white/[0.08] bg-[#1b1b1d] px-3 py-3 text-center">
          <div
            className={`font-mono-num text-3xl font-semibold tracking-tight ${
              timer.isFinished
                ? 'text-amber-300'
                : timer.isWarning
                  ? 'text-amber-300'
                  : 'text-[#f4f4f6]'
            }`}
          >
            {formatted}
          </div>

          {timer.mode === 'countdown' && (
            <div className="mt-2.5 h-1 w-full overflow-hidden rounded-full bg-white/[0.08]">
              <div
                className={`h-full rounded-full transition-[width] duration-200 ${
                  timer.isWarning || timer.isFinished
                    ? 'bg-amber-400'
                    : 'bg-[#4f8ef7]'
                }`}
                style={{ width: `${Math.round(timer.progress * 100)}%` }}
              />
            </div>
          )}

          {timer.isFinished && (
            <div className="mt-2 text-[11px] font-medium text-amber-300">
              タイマーが終了しました
            </div>
          )}
        </div>

        {/* 開始・一時停止・リセット操作 */}
        <div className="mt-3 flex items-center gap-2">
          <button
            type="button"
            onClick={
              timer.isFinished
                ? studyTimerActions.restartCountdown
                : studyTimerActions.toggle
            }
            className={`flex h-9 flex-1 items-center justify-center gap-1.5 rounded-lg text-xs font-medium transition-colors ${
              timer.isRunning
                ? 'border border-white/14 bg-[#2e2e32] text-[#f0f0f2] hover:bg-[#3a3a40]'
                : 'bg-[#4f8ef7] text-white hover:bg-[#3b7de8]'
            }`}
          >
            {timer.isRunning ? (
              <>
                <Pause className="h-3.5 w-3.5" />
                <span>一時停止</span>
              </>
            ) : timer.isFinished ? (
              <>
                <Play className="h-3.5 w-3.5" />
                <span>もう一度</span>
              </>
            ) : (
              <>
                <Play className="h-3.5 w-3.5" />
                <span>開始</span>
              </>
            )}
          </button>
          <button
            type="button"
            disabled={!isResettable}
            onClick={studyTimerActions.reset}
            title="タイマーをリセット"
            aria-label="タイマーをリセット"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-[#1b1b1d] text-[#c4c4c8] transition-colors hover:bg-white/10 hover:text-white disabled:cursor-not-allowed disabled:opacity-35"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>
        </div>

        {/* カウントダウン専用：プリセット＆任意時間 */}
        {timer.mode === 'countdown' && (
          <div className="mt-3.5 border-t border-white/[0.08] pt-3">
            <div className="text-[11px] font-medium text-[#9e9e9e]">
              プリセット（クロッキー・模写）
            </div>
            <div className="mt-2 grid grid-cols-4 gap-1.5">
              {TIMER_PRESETS.map((preset) => {
                const active = timer.durationSec === preset.seconds;
                return (
                  <button
                    key={preset.seconds}
                    type="button"
                    onClick={() =>
                      studyTimerActions.setDurationSec(preset.seconds)
                    }
                    className={`font-mono-num rounded-md py-1.5 text-[11px] transition-colors ${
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

            <div className="mt-3 flex items-center justify-between gap-2">
              <span className="text-xs text-[#b4b4b8]">任意時間</span>
              <div className="flex items-center gap-1.5">
                <input
                  type="number"
                  min={0}
                  max={180}
                  value={customMinutes}
                  onChange={(e) => handleMinutesChange(e.target.value)}
                  aria-label="タイマーの分"
                  className="font-mono-num h-7 w-12 rounded-md border border-white/10 bg-[#1b1b1d] px-1.5 text-center text-xs text-[#e5e5e5] outline-none focus:border-[#4f8ef7]"
                />
                <span className="text-[11px] text-[#8e8e93]">分</span>
                <input
                  type="number"
                  min={0}
                  max={59}
                  value={customSeconds}
                  onChange={(e) => handleSecondsChange(e.target.value)}
                  aria-label="タイマーの秒"
                  className="font-mono-num h-7 w-12 rounded-md border border-white/10 bg-[#1b1b1d] px-1.5 text-center text-xs text-[#e5e5e5] outline-none focus:border-[#4f8ef7]"
                />
                <span className="text-[11px] text-[#8e8e93]">秒</span>
              </div>
            </div>
          </div>
        )}

        <div className="mt-3 border-t border-white/[0.08] pt-2.5 text-[11px] leading-relaxed text-[#8e8e93]">
          UI非表示中も動作時は画面左上に小さく表示されます
        </div>
      </div>
    );
  }
);

StudyTimerPopover.displayName = 'StudyTimerPopover';

interface StudyTimerOverlayProps {
  isUiHidden: boolean;
}

/**
 * フォーカスモード時の極小タイマーバッジ ＆ 描画を邪魔しない控えめな終了通知
 */
export const StudyTimerOverlay: React.FC<StudyTimerOverlayProps> = React.memo(
  ({ isUiHidden }) => {
    const timer = useStudyTimer();
    const formatted = formatTimerDisplay(timer.displaySec);

    const showFocusBadge = isUiHidden && (timer.isRunning || timer.isFinished);

    return (
      <>
        {/* フォーカスモード時の動作中極小バッジ（左上：UI復帰ボタンと高さ・端寄せを統一） */}
        {showFocusBadge && (
          <div
            aria-label="動作中タイマー"
            className={`focus-corner-tl fixed z-40 flex h-8 items-center gap-1 rounded-md border px-2 shadow-md backdrop-blur-md transition-[opacity,background-color,border-color,color] duration-150 ${
              timer.isFinished || timer.isWarning
                ? 'border-amber-400/50 bg-[#252527]/92 text-amber-300 opacity-100'
                : 'border-white/14 bg-[#252527]/85 text-[#e5e5e5] opacity-55 hover:opacity-100 focus-within:opacity-100'
            }`}
          >
            <Timer
              className={`h-3 w-3 shrink-0 ${
                timer.isFinished || timer.isWarning
                  ? 'text-amber-300'
                  : 'text-[#4f8ef7]'
              }`}
            />
            <span className="font-mono-num text-[11px] font-medium">
              {formatted}
            </span>
            <button
              type="button"
              onClick={
                timer.isFinished
                  ? studyTimerActions.restartCountdown
                  : studyTimerActions.toggle
              }
              title={
                timer.isRunning
                  ? '一時停止'
                  : timer.isFinished
                    ? 'もう一度開始'
                    : '再開'
              }
              aria-label={
                timer.isRunning
                  ? 'タイマーを一時停止'
                  : timer.isFinished
                    ? 'タイマーをもう一度開始'
                    : 'タイマーを再開'
              }
              className="flex h-5 w-5 items-center justify-center rounded text-[#c4c4c8] transition-colors hover:bg-white/12 hover:text-white"
            >
              {timer.isRunning ? (
                <Pause className="h-2.5 w-2.5" />
              ) : (
                <Play className="h-2.5 w-2.5" />
              )}
            </button>
          </div>
        )}

        {/* カウントダウン終了時の控えめな視覚通知（描画操作を妨げない） */}
        {timer.isFinished && (
          <div
            role="status"
            aria-live="polite"
            className={`fixed left-1/2 z-40 flex max-w-[calc(100vw-16px)] -translate-x-1/2 items-center gap-2 rounded-xl border border-amber-400/40 bg-[#252527]/95 px-3 py-2 text-xs text-[#f4f4f6] shadow-2xl backdrop-blur-md whitespace-nowrap ${
              isUiHidden ? 'focus-top-center' : 'timer-toast-offset'
            }`}
          >
            <Bell className="h-3.5 w-3.5 shrink-0 text-amber-300" />
            <span className="font-medium">
              タイマー終了（
              <span className="font-mono-num">
                {formatTimerDisplay(timer.durationSec)}
              </span>
              ）
            </span>
            <button
              type="button"
              onClick={studyTimerActions.restartCountdown}
              className="rounded-md bg-[#4f8ef7] px-2.5 py-1 text-[11px] font-medium text-white transition-colors hover:bg-[#3b7de8]"
            >
              もう一度
            </button>
            <button
              type="button"
              onClick={studyTimerActions.dismissFinished}
              title="閉じる"
              aria-label="タイマー終了通知を閉じる"
              className="flex h-6 w-6 items-center justify-center rounded-md text-[#9e9e9e] transition-colors hover:bg-white/10 hover:text-white"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
      </>
    );
  }
);

StudyTimerOverlay.displayName = 'StudyTimerOverlay';
