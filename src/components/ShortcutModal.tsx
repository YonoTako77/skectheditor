import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Keyboard,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';
import {
  shortcutConfigActions,
  useShortcutConfig,
} from '../hooks/useShortcutConfig';
import {
  eventToShortcutBinding,
  formatShortcutBinding,
  hasCustomShortcuts,
  isAltModifierEvent,
  isHoldShortcutAction,
  isShiftModifierEvent,
  SHORTCUT_CATEGORIES,
  SHORTCUT_DEFINITION_MAP,
  SHORTCUT_DEFINITIONS,
  ShortcutActionId,
  validateShortcutBinding,
} from '../utils/shortcuts';

interface ShortcutModalProps {
  open: boolean;
  onClose: () => void;
}

interface PendingConflict {
  targetActionId: ShortcutActionId;
  conflictActionId: ShortcutActionId;
  binding: string;
}

export const ShortcutModal: React.FC<ShortcutModalProps> = ({
  open,
  onClose,
}) => {
  const shortcuts = useShortcutConfig();
  const [recordingActionId, setRecordingActionId] =
    useState<ShortcutActionId | null>(null);
  const [pendingModifierRecording, setPendingModifierRecording] = useState<
    'alt' | 'shift' | null
  >(null);
  const pendingModifierRecordingRef = useRef<'alt' | 'shift' | null>(null);
  const [pendingConflict, setPendingConflict] =
    useState<PendingConflict | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [confirmResetAll, setConfirmResetAll] = useState(false);

  const isCustomized = useMemo(() => hasCustomShortcuts(shortcuts), [shortcuts]);

  const setPendingModifier = (value: 'alt' | 'shift' | null) => {
    pendingModifierRecordingRef.current = value;
    setPendingModifierRecording(value);
  };

  // モーダルを閉じたときに一時状態をリセット
  useEffect(() => {
    if (!open) {
      setRecordingActionId(null);
      setPendingModifier(null);
      setPendingConflict(null);
      setErrorMessage(null);
      setConfirmResetAll(false);
    }
  }, [open]);

  // キー入力待ち（録音）と Esc によるキャンセル・閉じる処理
  useEffect(() => {
    if (!open) return;

    const commitRecordedBinding = (
      targetActionId: ShortcutActionId,
      binding: string
    ) => {
      const validation = validateShortcutBinding(binding, targetActionId);
      if (!validation.valid) {
        setErrorMessage(validation.reason);
        return;
      }

      const conflictId = shortcutConfigActions.findConflict(
        binding,
        targetActionId
      );
      if (conflictId) {
        setPendingConflict({
          targetActionId,
          conflictActionId: conflictId,
          binding,
        });
        setRecordingActionId(null);
        setErrorMessage(null);
        return;
      }

      shortcutConfigActions.setBinding(targetActionId, binding);
      setRecordingActionId(null);
      setPendingConflict(null);
      setErrorMessage(null);
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (recordingActionId) {
        e.preventDefault();
        e.stopPropagation();

        if (e.key === 'Escape') {
          setPendingModifier(null);
          setRecordingActionId(null);
          setErrorMessage(null);
          return;
        }

        // Option / Alt 単体押下は「組み合わせ待ち」として保持し、他キー未押下で離したときに単体登録する
        if (
          isAltModifierEvent(e) &&
          !e.ctrlKey &&
          !e.metaKey &&
          !e.shiftKey
        ) {
          setPendingModifier('alt');
          setErrorMessage(null);
          return;
        }

        // Shift 単体押下はホールド専用ショートカット（直線固定）で単体登録可能にする
        if (
          isHoldShortcutAction(recordingActionId) &&
          isShiftModifierEvent(e) &&
          !e.ctrlKey &&
          !e.metaKey &&
          !e.altKey
        ) {
          setPendingModifier('shift');
          setErrorMessage(null);
          return;
        }

        const binding = eventToShortcutBinding(e);
        if (!binding) {
          // 他の修飾キーが併用された場合は単体待ちを解除
          if (pendingModifierRecordingRef.current) {
            setPendingModifier(null);
          }
          return;
        }

        setPendingModifier(null);
        commitRecordedBinding(recordingActionId, binding);
        return;
      }

      if (e.key === 'Escape') {
        e.preventDefault();
        if (pendingConflict) {
          setPendingConflict(null);
        } else if (confirmResetAll) {
          setConfirmResetAll(false);
        } else {
          onClose();
        }
      }
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      const pendingMod = pendingModifierRecordingRef.current;
      if (!recordingActionId || !pendingMod) {
        return;
      }
      if (pendingMod === 'alt' && isAltModifierEvent(e)) {
        e.preventDefault();
        e.stopPropagation();
        setPendingModifier(null);
        commitRecordedBinding(recordingActionId, 'alt');
        return;
      }
      if (pendingMod === 'shift' && isShiftModifierEvent(e)) {
        e.preventDefault();
        e.stopPropagation();
        setPendingModifier(null);
        commitRecordedBinding(recordingActionId, 'shift');
      }
    };

    const handleWindowBlur = () => {
      if (pendingModifierRecordingRef.current) {
        setPendingModifier(null);
      }
    };

    window.addEventListener('keydown', handleKeyDown, { capture: true });
    window.addEventListener('keyup', handleKeyUp, { capture: true });
    window.addEventListener('blur', handleWindowBlur);
    return () => {
      window.removeEventListener('keydown', handleKeyDown, { capture: true });
      window.removeEventListener('keyup', handleKeyUp, { capture: true });
      window.removeEventListener('blur', handleWindowBlur);
    };
  }, [open, recordingActionId, pendingConflict, confirmResetAll, onClose]);

  if (!open) return null;

  const handleStartRecording = (actionId: ShortcutActionId) => {
    setPendingModifier(null);
    setPendingConflict(null);
    setErrorMessage(null);
    setConfirmResetAll(false);
    setRecordingActionId((prev) => (prev === actionId ? null : actionId));
  };

  const handleConfirmOverwrite = () => {
    if (!pendingConflict) return;
    shortcutConfigActions.setBindingWithOverride(
      pendingConflict.targetActionId,
      pendingConflict.binding,
      pendingConflict.conflictActionId
    );
    setPendingConflict(null);
    setErrorMessage(null);
  };

  const handleResetSingle = (actionId: ShortcutActionId) => {
    setRecordingActionId(null);
    setErrorMessage(null);
    setConfirmResetAll(false);
    const result = shortcutConfigActions.resetAction(actionId);
    if (result.conflictActionId && result.defaultBinding) {
      setPendingConflict({
        targetActionId: actionId,
        conflictActionId: result.conflictActionId,
        binding: result.defaultBinding,
      });
    }
  };

  const handleClearSingle = (actionId: ShortcutActionId) => {
    setRecordingActionId(null);
    setPendingConflict(null);
    setErrorMessage(null);
    shortcutConfigActions.clearBinding(actionId);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-3 backdrop-blur-xs sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="shortcut-modal-title"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !recordingActionId) {
          onClose();
        }
      }}
    >
      <div className="flex max-h-[86dvh] w-full max-w-xl flex-col overflow-hidden rounded-xl border border-white/12 bg-[#252527] text-[#e5e5e5] shadow-2xl">
        {/* ヘッダー */}
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-white/[0.08] px-5 py-4">
          <div className="flex items-center gap-2.5">
            <Keyboard className="h-5 w-5 shrink-0 text-[#4f8ef7]" />
            <div>
              <h2
                id="shortcut-modal-title"
                className="text-sm font-semibold text-[#f0f0f2]"
              >
                キーボードショートカット設定
              </h2>
              <p className="mt-0.5 text-[11px] text-[#9e9e9e]">
                キー欄をクリックして割り当てたいキーを押してください（Option/Alt・直線固定のShift単体は押して離すと登録・Escでキャンセル）
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="閉じる"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-[#9e9e9e] transition-colors hover:bg-white/10 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* 重複確認バナー（確認して上書き） */}
        {pendingConflict && (
          <div
            role="alert"
            className="shrink-0 border-b border-amber-400/25 bg-amber-500/10 px-5 py-3"
          >
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
              <div className="min-w-0 flex-1">
                <p className="text-xs leading-relaxed text-[#f0f0f2]">
                  <span className="font-mono-num font-semibold text-amber-300">
                    {formatShortcutBinding(pendingConflict.binding)}
                  </span>{' '}
                  はすでに「
                  <span className="font-semibold">
                    {
                      SHORTCUT_DEFINITION_MAP[pendingConflict.conflictActionId]
                        .label
                    }
                  </span>
                  」に割り当てられています。
                </p>
                <p className="mt-0.5 text-[11px] text-[#c8c8cc]">
                  上書きすると「
                  {
                    SHORTCUT_DEFINITION_MAP[pendingConflict.targetActionId]
                      .label
                  }
                  」に割り当てられ、元の機能は未割当になります。
                </p>
                <div className="mt-2.5 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleConfirmOverwrite}
                    className="rounded-md bg-amber-500 px-3 py-1.5 text-xs font-medium text-[#141414] transition-colors hover:bg-amber-400 whitespace-nowrap"
                  >
                    上書きして割り当て
                  </button>
                  <button
                    type="button"
                    onClick={() => setPendingConflict(null)}
                    className="rounded-md border border-white/12 bg-transparent px-3 py-1.5 text-xs font-medium text-[#d4d4d8] transition-colors hover:bg-white/[0.08] whitespace-nowrap"
                  >
                    キャンセル
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* 予約キー等のエラー通知 */}
        {errorMessage && (
          <div
            role="alert"
            className="flex shrink-0 items-center justify-between gap-2 border-b border-red-400/25 bg-red-500/10 px-5 py-2.5 text-xs text-red-300"
          >
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0 text-red-400" />
              <span>{errorMessage}</span>
            </div>
            <button
              type="button"
              onClick={() => setErrorMessage(null)}
              aria-label="エラー表示を閉じる"
              className="rounded p-1 text-red-300/80 hover:bg-white/10 hover:text-red-200"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {/* ショートカット一覧 */}
        <div className="studio-scroll min-h-0 flex-1 overflow-y-auto px-5 py-4">
          <div className="space-y-6">
            {SHORTCUT_CATEGORIES.map((category) => {
              const items = SHORTCUT_DEFINITIONS.filter(
                (def) => def.category === category.id
              );
              return (
                <section key={category.id}>
                  <h3 className="mb-2 text-xs font-semibold text-[#9e9e9e]">
                    {category.label}
                  </h3>
                  <div className="divide-y divide-white/[0.06] rounded-lg border border-white/[0.08] bg-[#1e1e1e]">
                    {items.map((def) => {
                      const currentBinding = shortcuts[def.id];
                      const isRecording = recordingActionId === def.id;
                      const isModified = currentBinding !== def.defaultBinding;
                      const isConflictHighlight =
                        pendingConflict?.conflictActionId === def.id ||
                        pendingConflict?.targetActionId === def.id;

                      return (
                        <div
                          key={def.id}
                          className={`flex items-center justify-between gap-3 px-3.5 py-2.5 transition-colors ${
                            isRecording
                              ? 'bg-[#4f8ef7]/10'
                              : isConflictHighlight
                                ? 'bg-amber-500/[0.07]'
                                : ''
                          }`}
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex items-baseline gap-2">
                              <span className="truncate text-xs font-medium text-[#e5e5e5]">
                                {def.label}
                              </span>
                              {isModified && (
                                <span className="shrink-0 text-[10px] text-[#7db2ff]">
                                  変更済
                                </span>
                              )}
                            </div>
                          </div>

                          <div className="flex shrink-0 items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleStartRecording(def.id)}
                              aria-label={`${def.label}のショートカットを変更（現在: ${formatShortcutBinding(
                                currentBinding
                              )}）`}
                              aria-pressed={isRecording}
                              className={`font-mono-num flex h-8 min-w-[104px] items-center justify-center rounded-md border px-2.5 text-xs font-medium transition-colors whitespace-nowrap ${
                                isRecording
                                  ? 'border-[#4f8ef7] bg-[#4f8ef7]/20 text-[#9cc2ff]'
                                  : currentBinding
                                    ? 'border-white/12 bg-[#2a2a2e] text-[#f0f0f2] hover:border-white/25 hover:bg-[#343439]'
                                    : 'border-dashed border-white/14 bg-transparent text-[#78787f] hover:border-white/25 hover:text-[#b4b4b8]'
                              }`}
                            >
                              {isRecording
                                ? pendingModifierRecording
                                  ? '離して単体登録…'
                                  : 'キーを入力…'
                                : formatShortcutBinding(currentBinding)}
                            </button>

                            <button
                              type="button"
                              onClick={() => handleClearSingle(def.id)}
                              disabled={!currentBinding}
                              title="割り当てを解除"
                              aria-label={`${def.label}の割り当てを解除`}
                              className="flex h-8 w-8 items-center justify-center rounded-md text-[#8e8e93] transition-colors hover:bg-white/[0.08] hover:text-red-300 disabled:cursor-not-allowed disabled:opacity-25"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>

                            <button
                              type="button"
                              onClick={() => handleResetSingle(def.id)}
                              disabled={!isModified}
                              title={
                                def.defaultBinding
                                  ? `初期値（${formatShortcutBinding(
                                      def.defaultBinding
                                    )}）に戻す`
                                  : '初期値（未割当）に戻す'
                              }
                              aria-label={`${def.label}を初期値に戻す`}
                              className="flex h-8 w-8 items-center justify-center rounded-md text-[#8e8e93] transition-colors hover:bg-white/[0.08] hover:text-white disabled:cursor-not-allowed disabled:opacity-25"
                            >
                              <RotateCcw className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>
              );
            })}
          </div>

          <p className="mt-4 text-[11px] leading-relaxed text-[#7c7c82]">
            設定はブラウザに自動保存され、「新規キャンバス」で作業を初期化しても保持されます。入力欄の編集中は単一キーのショートカットが自動的に無効になります。
          </p>
        </div>

        {/* フッター */}
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-white/[0.08] bg-[#212124] px-5 py-3">
          {confirmResetAll ? (
            <div className="flex items-center gap-2">
              <span className="text-xs text-amber-300">
                すべて初期設定に戻しますか？
              </span>
              <button
                type="button"
                onClick={() => {
                  shortcutConfigActions.resetAll();
                  setConfirmResetAll(false);
                  setPendingConflict(null);
                  setRecordingActionId(null);
                  setErrorMessage(null);
                }}
                className="rounded-md bg-red-500/20 px-2.5 py-1.5 text-xs font-medium text-red-300 ring-1 ring-red-500/35 transition-colors hover:bg-red-500/30 whitespace-nowrap"
              >
                初期化する
              </button>
              <button
                type="button"
                onClick={() => setConfirmResetAll(false)}
                className="rounded-md px-2.5 py-1.5 text-xs text-[#b4b4b8] transition-colors hover:bg-white/[0.08] hover:text-white whitespace-nowrap"
              >
                キャンセル
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => {
                setRecordingActionId(null);
                setPendingConflict(null);
                setConfirmResetAll(true);
              }}
              disabled={!isCustomized}
              className="flex items-center gap-1.5 rounded-md border border-white/10 px-3 py-1.5 text-xs font-medium text-[#c4c4c8] transition-colors hover:bg-white/[0.08] hover:text-white disabled:cursor-not-allowed disabled:opacity-35 whitespace-nowrap"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>すべて初期設定に戻す</span>
            </button>
          )}

          <button
            type="button"
            onClick={onClose}
            className="ml-auto rounded-md bg-[#4f8ef7] px-4 py-1.5 text-xs font-medium text-white transition-colors hover:bg-[#3b7de8] whitespace-nowrap"
          >
            閉じる
          </button>
        </div>
      </div>
    </div>
  );
};
