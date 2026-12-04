import React, {useState} from 'react';
import {
  Check,
  Copy,
  Download,
  PlusSquare,
  Share,
  Smartphone,
  WifiOff,
  X,
} from 'lucide-react';
import {useOnlineStatus} from '../hooks/useOnlineStatus';
import {usePWAInstall} from '../hooks/usePWAInstall';

interface IOSInstallGuideModalProps {
  open: boolean;
  onClose: () => void;
  roomCode?: string;
  isIOSSafari: boolean;
  isInAppBrowser: boolean;
}

const IOSInstallGuideModal: React.FC<IOSInstallGuideModalProps> = ({
  open,
  onClose,
  roomCode,
  isIOSSafari,
  isInAppBrowser,
}) => {
  const [copiedCode, setCopiedCode] = useState(false);

  if (!open) return null;

  const copyCode = async () => {
    if (!roomCode) return;
    try {
      await navigator.clipboard.writeText(roomCode);
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 1800);
    } catch {
      // Ignore clipboard failures
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-sm p-3 sm:p-4">
      <div className="w-full max-w-md rounded-[28px] bg-white dark:bg-[#1C1C1E] border border-zinc-200/80 dark:border-zinc-800 p-5 sm:p-6 shadow-2xl space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <img
              src="./apple-touch-icon.png"
              alt="آیکون هم‌صدا"
              className="w-11 h-11 rounded-2xl border border-zinc-200/70 dark:border-zinc-700 shadow-xs shrink-0"
            />
            <div>
              <h3 className="text-base font-bold text-zinc-900 dark:text-white">
                نصب هم‌صدا روی آیفون
              </h3>
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                اجرای تمام‌صفحه به‌صورت اپلیکیشن مستقل (PWA)
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="بستن"
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-full text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {(isInAppBrowser || !isIOSSafari) && (
          <div className="rounded-2xl bg-amber-500/12 border border-amber-500/30 px-3.5 py-2.5 text-xs text-amber-700 dark:text-amber-300 leading-relaxed">
            برای نصب روی صفحه اصلی آیفون، این صفحه را در مرورگر <strong>Safari</strong> باز کنید.
          </div>
        )}

        <div className="rounded-2xl bg-[#6D38FF]/8 border border-[#6D38FF]/20 px-3.5 py-2.5 text-[11px] text-zinc-700 dark:text-zinc-300 leading-relaxed">
          نکته مهم اتصال آفلاین: برای اینکه آیکون نصب‌شده روی آیفون به‌صورت آفلاین وصل شود، حتماً آدرس محلی نمایش‌داده‌شده در برنامه اندروید (مثل <span dir="ltr" className="font-mono-tabular font-semibold">http://192.168.43.1:8765</span>) را در سافاری باز کنید و سپس از همان صفحه <strong>Add to Home Screen</strong> را بزنید.
        </div>

        <ol className="space-y-3 text-xs sm:text-sm text-zinc-700 dark:text-zinc-200">
          <li className="flex items-start gap-3 rounded-2xl bg-[#F2F2F7] dark:bg-zinc-900 p-3">
            <span className="w-7 h-7 rounded-full bg-[#6D38FF] text-white text-xs font-bold flex items-center justify-center shrink-0">
              ۱
            </span>
            <div className="flex-1 leading-relaxed">
              در نوار پایین مرورگر سافاری روی آیکون{' '}
              <span className="inline-flex items-center gap-1 font-semibold text-[#6D38FF] dark:text-[#9D7BFF]">
                <Share className="w-4 h-4 inline" /> اشتراک‌گذاری (Share)
              </span>{' '}
              بزنید.
            </div>
          </li>

          <li className="flex items-start gap-3 rounded-2xl bg-[#F2F2F7] dark:bg-zinc-900 p-3">
            <span className="w-7 h-7 rounded-full bg-[#6D38FF] text-white text-xs font-bold flex items-center justify-center shrink-0">
              ۲
            </span>
            <div className="flex-1 leading-relaxed">
              منو را به بالا بکشید و گزینه{' '}
              <span className="inline-flex items-center gap-1 font-semibold text-zinc-900 dark:text-white">
                <PlusSquare className="w-4 h-4 inline text-[#6D38FF]" /> Add to Home Screen
              </span>{' '}
              (افزودن به صفحه اصلی) را بزنید.
            </div>
          </li>

          <li className="flex items-start gap-3 rounded-2xl bg-[#F2F2F7] dark:bg-zinc-900 p-3">
            <span className="w-7 h-7 rounded-full bg-[#6D38FF] text-white text-xs font-bold flex items-center justify-center shrink-0">
              ۳
            </span>
            <div className="flex-1 leading-relaxed">
              در بالا روی <strong>Add</strong> بزنید تا آیکون <strong>هم‌صدا</strong> کنار برنامه‌های آیفون شما نصب شود.
            </div>
          </li>
        </ol>

        {roomCode && /^\d{6}$/.test(roomCode) && (
          <div className="rounded-2xl border border-zinc-200/80 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/70 px-3.5 py-2.5 flex items-center justify-between gap-2">
            <div className="text-[11px] text-zinc-600 dark:text-zinc-300 leading-snug">
              اگر اپ نصب‌شده کد اتصال خواست، این کد را وارد کنید:
              <div dir="ltr" className="font-mono-tabular text-sm font-bold text-[#6D38FF] dark:text-[#9D7BFF] mt-0.5">
                {roomCode}
              </div>
            </div>
            <button
              type="button"
              onClick={() => void copyCode()}
              className="min-h-[36px] px-3 rounded-full bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 text-xs font-medium text-zinc-700 dark:text-zinc-200 inline-flex items-center gap-1.5 shrink-0"
            >
              {copiedCode ? <Check className="w-3.5 h-3.5 text-[#34C759]" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedCode ? 'کپی شد' : 'کپی کد'}</span>
            </button>
          </div>
        )}

        <button
          type="button"
          onClick={onClose}
          className="w-full min-h-[44px] rounded-full bg-[#6D38FF] hover:bg-[#5B2BE0] text-white text-sm font-semibold transition-colors"
        >
          متوجه شدم
        </button>
      </div>
    </div>
  );
};

export const PWAInstallButton: React.FC<{roomCode?: string}> = ({roomCode}) => {
  const {isInstallable, isInstalled, isIOS, isIOSSafari, isInAppBrowser, install} = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        className="inline-flex items-center gap-1.5 rounded-full bg-[#6D38FF] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#5B2BE0] transition-colors whitespace-nowrap shrink-0 min-h-[38px]"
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
          className="inline-flex items-center gap-1.5 rounded-full bg-[#6D38FF]/12 dark:bg-[#6D38FF]/20 px-3.5 py-2 text-xs font-semibold text-[#6D38FF] dark:text-[#9D7BFF] hover:bg-[#6D38FF]/20 transition-colors whitespace-nowrap shrink-0 min-h-[38px]"
        >
          <Share className="w-3.5 h-3.5 shrink-0" />
          <span>نصب روی آیفون</span>
        </button>

        <IOSInstallGuideModal
          open={showIOSGuide}
          onClose={() => setShowIOSGuide(false)}
          roomCode={roomCode}
          isIOSSafari={isIOSSafari}
          isInAppBrowser={isInAppBrowser}
        />
      </>
    );
  }

  return null;
};

export const IOSInstallPromptBanner: React.FC<{roomCode?: string}> = ({roomCode}) => {
  const {isIOS, isInstalled, isIOSSafari, isInAppBrowser, bannerDismissed, dismissBanner} =
    usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (!isIOS || isInstalled || bannerDismissed) return null;

  return (
    <>
      <div className="md:hidden mx-4 mb-2 rounded-[20px] bg-[#F2F2F7]/90 dark:bg-[#1C1C1E]/95 border border-black/[0.06] dark:border-white/[0.1] px-3.5 py-2.5 flex items-center justify-between gap-2.5 shadow-xs">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-[#6D38FF]/12 text-[#6D38FF] dark:text-[#9D7BFF] flex items-center justify-center shrink-0">
            <Smartphone className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="text-xs font-bold text-zinc-900 dark:text-white truncate">
              نصب هم‌صدا روی صفحه اصلی آیفون
            </div>
            <div className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
              باز کردن تمام‌صفحه بدون نوار سافاری
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setShowIOSGuide(true)}
            className="min-h-[34px] px-3.5 rounded-full bg-[#6D38FF] hover:bg-[#5B2BE0] text-white text-xs font-semibold"
          >
            نصب
          </button>
          <button
            type="button"
            onClick={dismissBanner}
            aria-label="بستن پیشنهاد نصب"
            className="w-8 h-8 rounded-full flex items-center justify-center text-zinc-400 hover:bg-black/5 dark:hover:bg-white/10"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      <IOSInstallGuideModal
        open={showIOSGuide}
        onClose={() => setShowIOSGuide(false)}
        roomCode={roomCode}
        isIOSSafari={isIOSSafari}
        isInAppBrowser={isInAppBrowser}
      />
    </>
  );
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
