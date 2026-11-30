import React, { useState } from 'react';
import { Download, Share, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

export const PWAInstallButton: React.FC = () => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => {
          void install();
        }}
        title="アプリとしてインストール（URLバー非表示）"
        aria-label="アプリとしてインストール"
        className="flex h-8 shrink-0 items-center gap-1.5 rounded-md border border-white/12 bg-white/[0.06] px-2 text-xs font-medium text-[#e5e5e5] transition-colors hover:bg-white/[0.12] sm:h-9 2xl:px-2.5 whitespace-nowrap"
      >
        <Download className="h-3.5 w-3.5 text-[#4f8ef7]" />
        <span className="hidden 2xl:inline">アプリ化</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          title="ホーム画面に追加して全画面で使用"
          aria-label="ホーム画面に追加"
          className="flex h-8 shrink-0 items-center gap-1.5 rounded-md border border-white/12 bg-white/[0.06] px-2 text-xs font-medium text-[#e5e5e5] transition-colors hover:bg-white/[0.12] sm:h-9 2xl:px-2.5 whitespace-nowrap"
        >
          <Share className="h-3.5 w-3.5 text-[#4f8ef7]" />
          <span className="hidden 2xl:inline">ホームに追加</span>
        </button>

        {showIOSGuide && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs"
            onClick={() => setShowIOSGuide(false)}
          >
            <div
              className="w-full max-w-sm rounded-xl border border-white/12 bg-[#252527] p-5 text-[#e5e5e5] shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold">ホーム画面に追加（iPad / iPhone）</h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  aria-label="閉じる"
                  className="flex h-8 w-8 items-center justify-center rounded-md text-[#9e9e9e] hover:bg-white/10 hover:text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <p className="mt-3 text-xs leading-relaxed text-[#b4b4b8]">
                SafariのURLバーを非表示にし、フルスクリーンで快適に模写できます。
              </p>
              <ol className="mt-3 space-y-2 text-xs leading-relaxed text-[#d4d4d8]">
                <li>1. ブラウザの「共有」アイコンをタップします。</li>
                <li>2. メニューから「ホーム画面に追加」を選択します。</li>
                <li>3. 追加されたアイコンから起動します。</li>
              </ol>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="mt-5 w-full rounded-lg bg-[#4f8ef7] py-2 text-xs font-medium text-white transition-colors hover:bg-[#3b7de8]"
              >
                閉じる
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};
