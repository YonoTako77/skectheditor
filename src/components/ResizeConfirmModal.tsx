import React from 'react';
import { AlertTriangle, X } from 'lucide-react';
import { CanvasSize, PendingReferenceLoad } from '../types/app';

interface ResizeConfirmModalProps {
  pending: PendingReferenceLoad | null;
  currentSize: CanvasSize;
  onKeepCanvasSize: () => void;
  onKeepAndResize: () => void;
  onClearAndResize: () => void;
  onCancel: () => void;
}

export const ResizeConfirmModal: React.FC<ResizeConfirmModalProps> = ({
  pending,
  currentSize,
  onKeepCanvasSize,
  onKeepAndResize,
  onClearAndResize,
  onCancel,
}) => {
  if (!pending) return null;

  const dimensionsChanged =
    pending.nextCanvasSize.width !== currentSize.width ||
    pending.nextCanvasSize.height !== currentSize.height;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="resize-dialog-title"
    >
      <div className="w-full max-w-md rounded-xl border border-white/12 bg-[#252527] p-6 text-[#e5e5e5] shadow-2xl">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <AlertTriangle className="h-5 w-5 shrink-0 text-amber-400" />
            <h2 id="resize-dialog-title" className="text-sm font-semibold">
              新しい資料画像を読み込みますか？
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
          {pending.hasDrawing
            ? 'キャンバスに描画中のデータがあります。現在のキャンバスサイズを維持したまま資料だけ読み込むか、資料画像の比率へ合わせるかを選択してください。'
            : '現在のキャンバスサイズ（カスタム設定）と新しい資料画像の比率が異なります。処理方法を選択してください。'}
        </p>

        <div className="mt-4 space-y-1.5 rounded-lg border border-white/[0.08] bg-[#1e1e1e] px-3.5 py-2.5 text-xs">
          <div className="flex items-center justify-between">
            <span className="text-[#9e9e9e]">現在のキャンバス</span>
            <span className="font-mono-num text-[#e5e5e5]">
              {currentSize.width} × {currentSize.height} px
            </span>
          </div>
          {dimensionsChanged && (
            <div className="flex items-center justify-between">
              <span className="text-[#9e9e9e]">資料画像の推奨サイズ</span>
              <span className="font-mono-num text-[#a8c7fa]">
                {pending.nextCanvasSize.width} × {pending.nextCanvasSize.height}{' '}
                px
              </span>
            </div>
          )}
        </div>

        <div className="mt-5 flex flex-col gap-2">
          <button
            type="button"
            onClick={onKeepCanvasSize}
            className="w-full rounded-lg bg-[#4f8ef7] px-4 py-2.5 text-xs font-medium text-white transition-colors hover:bg-[#3b7de8]"
          >
            現在のキャンバスサイズを維持して資料のみ読み込み
          </button>
          {dimensionsChanged && (
            <button
              type="button"
              onClick={onKeepAndResize}
              className="w-full rounded-lg border border-white/14 bg-[#2e2e32] px-4 py-2.5 text-xs font-medium text-[#e5e5e5] transition-colors hover:bg-[#3a3a40]"
            >
              {pending.hasDrawing
                ? '描画内容を保持して資料サイズへ合わせる'
                : '資料の比率に合わせてサイズを変更'}
            </button>
          )}
          {pending.hasDrawing && (
            <button
              type="button"
              onClick={onClearAndResize}
              className="w-full rounded-lg border border-red-500/30 bg-red-500/12 px-4 py-2.5 text-xs font-medium text-red-300 transition-colors hover:bg-red-500/20"
            >
              キャンバスを初期化して資料サイズへ合わせる
            </button>
          )}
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
