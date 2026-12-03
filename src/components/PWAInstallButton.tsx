import React, {useState} from 'react';
import {Download, Share, WifiOff, X} from 'lucide-react';
import {useOnlineStatus} from '../hooks/useOnlineStatus';
import {usePWAInstall} from '../hooks/usePWAInstall';

export const PWAInstallButton: React.FC = () => {
  const {isInstallable, isInstalled, isIOS, install} = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        className="inline-flex items-center gap-1.5 rounded-xl bg-[#007AFF] px-3 py-2 text-xs font-medium text-white hover:bg-[#0066D6] transition-colors whitespace-nowrap shrink-0 min-h-[38px]"
      >
        <Download className="w-3.5 h-3.5 shrink-0" />
        <span>نصب برنامه</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className="inline-flex items-center gap-1.5 rounded-xl bg-zinc-100 dark:bg-zinc-800 px-3 py-2 text-xs font-medium text-zinc-800 dark:text-zinc-200 hover:bg-zinc-200/70 dark:hover:bg-zinc-700 transition-colors whitespace-nowrap shrink-0 min-h-[38px]"
        >
          <Share className="w-3.5 h-3.5 text-[#007AFF] shrink-0" />
          <span>نصب روی آیفون</span>
        </button>

        {showIOSGuide && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
            <div className="w-full max-w-sm rounded-[24px] bg-white dark:bg-[#1C1C1E] border border-zinc-200/80 dark:border-zinc-800 p-6 shadow-2xl">
              <div className="flex items-center justify-between gap-4">
                <h3 className="text-base font-bold text-zinc-900 dark:text-white">
                  نصب هم‌صدا روی آیفون
                </h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  aria-label="بستن"
                  className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <ol className="mt-4 space-y-3 text-sm text-zinc-600 dark:text-zinc-300 leading-relaxed list-decimal list-inside">
                <li>
                  در نوار پایین مرورگر سافاری روی دکمه <strong>اشتراک‌گذاری (Share)</strong> بزنید.
                </li>
                <li>
                  منو را به بالا بکشید و گزینه <strong>Add to Home Screen</strong> را انتخاب کنید.
                </li>
                <li>
                  روی <strong>Add</strong> بزنید تا برنامه کنار اپ‌های آیفون ظاهر شود.
                </li>
              </ol>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="mt-6 w-full min-h-[44px] rounded-xl bg-[#007AFF] text-white text-sm font-medium hover:bg-[#0066D6] transition-colors"
              >
                متوجه شدم
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};

export const OfflineIndicator: React.FC<{wsConnected?: boolean}> = ({wsConnected = false}) => {
  const isOnline = useOnlineStatus();

  if (isOnline || wsConnected) return null;

  return (
    <div className="fixed bottom-20 md:bottom-4 right-4 z-50 flex items-center gap-2 rounded-xl bg-amber-600 px-3.5 py-2 text-xs font-medium text-white shadow-lg">
      <WifiOff className="w-4 h-4 shrink-0" />
      <span>حالت آفلاین — در حال انتظار برای اتصال محلی</span>
    </div>
  );
};
