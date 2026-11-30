import React from 'react';
import { RotateCcw, X } from 'lucide-react';

interface ResetConfirmModalProps {
  open: boolean;
  hasReference: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export const ResetConfirmModal: React.FC<ResetConfirmModalProps> = ({
  open,
  hasReference,
  onConfirm,
  onCancel,
}) => {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="reset-dialog-title"
    >
      <div className="w-full max-w-md rounded-xl border border-white/12 bg-[#252527] p-6 text-[#e5e5e5] shadow-2xl">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <RotateCcw className="h-5 w-5 shrink-0 text-amber-400" />
            <h2 id="reset-dialog-title" className="text-sm font-semibold">
              新しいキャンバスで始めますか？
            </h2>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label="キャンセル"
            className="flex h-8 w-8 items-center justify-center rounded-md text-[#9e9e9e] transition-colors hover:bg-white/10 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <p className="mt-3 text-xs leading-relaxed text-[#b4b4b8]">
          {hasReference
            ? '現在の描画レイヤーと資料画像をクリアし、初期サイズ（1200 × 900 px）の新しいキャンバスへ初期化します。自動保存されている作業データもリセットされます。'
            : '現在の描画レイヤーをクリアし、初期サイズ（1200 × 900 px）の新しいキャンバスへ初期化します。自動保存されている作業データもリセットされます。'}
        </p>

        <div className="mt-3.5 rounded-lg border border-white/[0.08] bg-[#1e1e1e] px-3.5 py-2.5 text-[11px] leading-relaxed text-[#9e9e9e]">
          ブラシの太さ・濃さやグリッド・レイアウトなどの環境設定はそのまま保持されます。
        </div>

        <div className="mt-5 flex flex-col gap-2">
          <button
            type="button"
            onClick={onConfirm}
            className="w-full rounded-lg border border-red-500/30 bg-red-500/15 px-4 py-2.5 text-xs font-medium text-red-300 transition-colors hover:bg-red-500/25"
          >
            初期化して新しく始める
          </button>
          <button
            type="button"
            onClick={onCancel}
            className="w-full rounded-lg border border-white/10 bg-transparent px-4 py-2 text-xs font-medium text-[#b4b4b8] transition-colors hover:bg-white/[0.06] hover:text-white"
          >
            キャンセル
          </button>
        </div>
      </div>
    </div>
  );
};
