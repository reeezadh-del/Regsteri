import React, {useEffect, useState} from 'react';
import QRCode from 'qrcode';
import {Check, Copy, QrCode, RefreshCw, Search, Smartphone, Wifi, X} from 'lucide-react';
import type {DeviceRole} from '../types/bridge';
import {normalizeDigits} from '../utils/formatters';

interface PairingSetupModalProps {
  open: boolean;
  onClose: () => void;
  roomCode: string;
  relayBaseUrl: string;
  isNativeApp?: boolean;
  isDiscoveringHost?: boolean;
  role: DeviceRole;
  deviceName: string;
  androidOnline: boolean;
  iphoneOnline: boolean;
  onSwitchRole: (role: DeviceRole) => void;
  onUpdateDeviceName: (name: string) => void;
  onJoinCode: (code: string) => Promise<boolean>;
  onCreateNewRoom: () => Promise<void>;
  onSetRelayServerUrl?: (rawInput: string) => Promise<boolean>;
  onDiscoverOfflineHost?: () => Promise<boolean>;
}

export const PairingSetupModal: React.FC<PairingSetupModalProps> = ({
  open,
  onClose,
  roomCode,
  relayBaseUrl,
  isNativeApp = false,
  isDiscoveringHost = false,
  role,
  deviceName,
  androidOnline,
  iphoneOnline,
  onSwitchRole,
  onUpdateDeviceName,
  onJoinCode,
  onCreateNewRoom,
  onSetRelayServerUrl,
  onDiscoverOfflineHost,
}) => {
  const [qrSvg, setQrSvg] = useState<string>('');
  const [inputCode, setInputCode] = useState('');
  const [joinError, setJoinError] = useState<string | null>(null);
  const [serverDraft, setServerDraft] = useState(relayBaseUrl);
  const [serverFeedback, setServerFeedback] = useState<{ok: boolean; text: string} | null>(null);
  const [connectingServer, setConnectingServer] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [nameDraft, setNameDraft] = useState(deviceName);

  useEffect(() => {
    setNameDraft(deviceName);
  }, [deviceName]);

  useEffect(() => {
    setServerDraft(relayBaseUrl);
  }, [relayBaseUrl]);

  const targetPartnerRole: DeviceRole = role === 'iphone' ? 'android' : 'iphone';
  const baseOrigin =
    relayBaseUrl ||
    (typeof window !== 'undefined' && window.location.protocol.startsWith('http')
      ? `${window.location.origin}${window.location.pathname}`
      : 'http://192.168.43.1:8765/');
  const partnerUrl = roomCode
    ? `${baseOrigin.replace(/\/+$/, '')}/?code=${roomCode}&role=${targetPartnerRole}`
    : '';

  useEffect(() => {
    if (!open || !partnerUrl) return;
    let cancelled = false;
    void QRCode.toDataURL(partnerUrl, {
      width: 220,
      margin: 2,
      color: {
        dark: '#0F172A',
        light: '#FFFFFF',
      },
    }).then((url) => {
      if (!cancelled) setQrSvg(url);
    });
    return () => {
      cancelled = true;
    };
  }, [open, partnerUrl]);

  if (!open) return null;

  const copyText = (key: string, text: string) => {
    void navigator.clipboard.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 2000);
  };

  const handleJoinSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = normalizeDigits(inputCode).replace(/\D/g, '');
    if (!/^\d{6}$/.test(cleaned)) {
      setJoinError('کد اتصال باید دقیقاً ۶ رقم باشد.');
      return;
    }
    setJoinError(null);
    const ok = await onJoinCode(cleaned);
    if (ok) {
      setInputCode('');
      onClose();
    } else {
      setJoinError('اتصال به این کد برقرار نشد.');
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-sm p-4 overflow-y-auto">
      <div className="w-full max-w-xl rounded-[24px] bg-white dark:bg-[#1C1C1E] border border-zinc-200/80 dark:border-zinc-800 shadow-2xl overflow-hidden my-auto">
        <div className="flex items-center justify-between px-6 py-4 border-b border-zinc-200/80 dark:border-zinc-800">
          <div className="flex items-center gap-2.5">
            <QrCode className="w-5 h-5 text-[#6D38FF]" />
            <h2 className="text-base font-bold text-zinc-900 dark:text-white">
              جفت‌سازی آیفون و اندروید (آفلاین)
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="بستن"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-6">
          {/* Device Role Switcher */}
          <div>
            <label className="block text-xs font-medium text-zinc-500 dark:text-zinc-400 mb-2">
              نقش این دستگاه در پل هم‌صدا
            </label>
            <div className="grid grid-cols-2 gap-1 p-1 rounded-[12px] bg-zinc-100 dark:bg-zinc-800">
              <button
                type="button"
                onClick={() => onSwitchRole('iphone')}
                className={`min-h-[42px] rounded-[9px] px-3 py-2 text-xs font-medium transition-all flex items-center justify-center gap-2 whitespace-nowrap ${
                  role === 'iphone'
                    ? 'bg-white dark:bg-[#2C2C2E] text-zinc-900 dark:text-white shadow-xs'
                    : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
                }`}
              >
                <Smartphone className="w-4 h-4" />
                <span>آیفون (گیرنده تماس و پیام)</span>
              </button>
              <button
                type="button"
                onClick={() => onSwitchRole('android')}
                className={`min-h-[42px] rounded-[9px] px-3 py-2 text-xs font-medium transition-all flex items-center justify-center gap-2 whitespace-nowrap ${
                  role === 'android'
                    ? 'bg-white dark:bg-[#2C2C2E] text-zinc-900 dark:text-white shadow-xs'
                    : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
                }`}
              >
                <Smartphone className="w-4 h-4" />
                <span>اندروید (میزبان سیم‌کارت)</span>
              </button>
            </div>
          </div>

          {/* Device Name */}
          <div className="flex items-end gap-2">
            <div className="flex-1">
              <label className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1.5">
                نام نمایشی این گوشی
              </label>
              <input
                type="text"
                value={nameDraft}
                onChange={(e) => setNameDraft(e.target.value)}
                className="w-full min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3.5 text-base text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#6D38FF]"
              />
            </div>
            <button
              type="button"
              onClick={() => onUpdateDeviceName(nameDraft)}
              className="min-h-[44px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              ذخیره نام
            </button>
          </div>

          {/* QR Code + Room Code */}
          <div className="grid grid-cols-1 sm:grid-cols-[180px_1fr] gap-5 items-center pt-4 border-t border-slate-100 dark:border-slate-800">
            <div className="flex flex-col items-center justify-center rounded-xl bg-white p-3 border border-slate-200 mx-auto sm:mx-0">
              {qrSvg ? (
                <img
                  src={qrSvg}
                  alt="کد QR اتصال سریع گوشی دوم"
                  referrerPolicy="no-referrer"
                  className="w-40 h-40 object-contain"
                />
              ) : (
                <div className="w-40 h-40 bg-slate-100 animate-pulse rounded-lg" />
              )}
            </div>

            <div className="space-y-3">
              <div>
                <div className="text-xs text-slate-500 dark:text-slate-400">
                  کد ۶ رقمی اتصال شما
                </div>
                <div className="mt-1 flex items-center gap-3">
                  <span
                    dir="ltr"
                    className="font-mono-tabular text-2xl font-bold tracking-[0.2em] text-slate-900 dark:text-slate-100"
                  >
                    {roomCode || '------'}
                  </span>
                  {roomCode && (
                    <button
                      type="button"
                      onClick={() => copyText('code', roomCode)}
                      className="min-h-[40px] px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1.5"
                    >
                      {copiedKey === 'code' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>{copiedKey === 'code' ? 'کپی شد' : 'کپی کد'}</span>
                    </button>
                  )}
                </div>
              </div>

              <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                دوربین{' '}
                {targetPartnerRole === 'android' ? 'گوشی اندروید' : 'آیفون'} خود را به سمت کد QR بگیرید یا لینک زیر را در شبکه وای‌فای / هات‌اسپات باز کنید تا دو گوشی به‌صورت آفلاین متصل شوند.
              </p>

              <div className="flex flex-wrap items-center gap-2">
                {partnerUrl && (
                  <button
                    type="button"
                    onClick={() => copyText('url', partnerUrl)}
                    className="min-h-[40px] px-3.5 rounded-lg bg-[#6D38FF] text-white text-xs font-medium hover:bg-[#5B2BE0] inline-flex items-center gap-1.5 whitespace-nowrap"
                  >
                    {copiedKey === 'url' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>
                      {copiedKey === 'url'
                        ? 'لینک کپی شد'
                        : `کپی لینک اتصال برای ${targetPartnerRole === 'android' ? 'اندروید' : 'آیفون'}`}
                    </span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void onCreateNewRoom()}
                  className="min-h-[40px] px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>ساخت کد جدید</span>
                </button>
              </div>

              <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-2 pt-1">
                <span>آیفون: {iphoneOnline ? 'متصل' : 'آفلاین'}</span>
                <span aria-hidden="true">·</span>
                <span>اندروید: {androidOnline ? 'متصل' : 'آفلاین'}</span>
              </div>
            </div>
          </div>

          {/* Offline Wi-Fi / Hotspot Server Address (Capacitor & Custom Local IP) */}
          {isNativeApp && onSetRelayServerUrl && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                setConnectingServer(true);
                setServerFeedback(null);
                void onSetRelayServerUrl(serverDraft).then((ok) => {
                  setConnectingServer(false);
                  setServerFeedback(
                    ok
                      ? {ok: true, text: 'اتصال به سرور آفلاین اندروید برقرار شد.'}
                      : {ok: false, text: 'پاسخی از این آدرس دریافت نشد. از یکسان بودن وای‌فای/هات‌اسپات مطمئن شوید.'}
                  );
                });
              }}
              className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-2.5"
            >
              <div className="flex items-center justify-between gap-2">
                <label className="text-xs font-medium text-slate-500 dark:text-slate-400 inline-flex items-center gap-1.5">
                  <Wifi className="w-3.5 h-3.5 text-[#6D38FF]" />
                  <span>آدرس سرور یا لینک اتصال اندروید</span>
                </label>
                {onDiscoverOfflineHost && (
                  <button
                    type="button"
                    disabled={isDiscoveringHost || connectingServer}
                    onClick={() => {
                      setServerFeedback(null);
                      void onDiscoverOfflineHost().then((found) => {
                        setServerFeedback(
                          found
                            ? {ok: true, text: 'گوشی اندروید روی هات‌اسپات پیدا و متصل شد.'}
                            : {ok: false, text: 'هات‌اسپات خودکار پیدا نشد؛ آدرس IP داخل برنامه اندروید را وارد کنید.'}
                        );
                      });
                    }}
                    className="text-xs font-medium text-[#6D38FF] dark:text-[#9D7BFF] inline-flex items-center gap-1 disabled:opacity-50"
                  >
                    <Search className={`w-3.5 h-3.5 ${isDiscoveringHost ? 'animate-pulse' : ''}`} />
                    <span>{isDiscoveringHost ? 'در حال جستجو...' : 'جستجوی خودکار'}</span>
                  </button>
                )}
              </div>

              <div className="flex items-center gap-2">
                <input
                  type="text"
                  dir="ltr"
                  placeholder="http://192.168.43.1:8765"
                  value={serverDraft}
                  onChange={(e) => setServerDraft(e.target.value)}
                  className="flex-1 min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3.5 text-base font-mono-tabular text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#6D38FF]"
                />
                <button
                  type="submit"
                  disabled={connectingServer || !serverDraft.trim()}
                  className="min-h-[44px] px-4 rounded-xl bg-[#6D38FF] text-white text-xs font-medium hover:bg-[#5B2BE0] disabled:opacity-50 whitespace-nowrap"
                >
                  {connectingServer ? 'بررسی...' : 'اتصال'}
                </button>
              </div>
              {serverFeedback && (
                <p className={`text-xs ${serverFeedback.ok ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'}`}>
                  {serverFeedback.text}
                </p>
              )}
            </form>
          )}

          {/* Manual Join Existing Room */}
          <form onSubmit={(e) => void handleJoinSubmit(e)} className="pt-4 border-t border-slate-100 dark:border-slate-800">
            <label className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-2">
              یا کد ۶ رقمی گوشی دیگر را وارد کنید:
            </label>
            <div className="flex items-center gap-2">
              <input
                type="text"
                dir="ltr"
                inputMode="numeric"
                maxLength={6}
                placeholder="492817"
                value={inputCode}
                onChange={(e) => setInputCode(e.target.value)}
                className="flex-1 min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-4 text-base font-mono-tabular tracking-widest text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#6D38FF]"
              />
              <button
                type="submit"
                className="min-h-[44px] px-5 rounded-xl bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-medium hover:opacity-90 whitespace-nowrap"
              >
                اتصال به کد
              </button>
            </div>
            {joinError && <p className="mt-2 text-xs text-red-600 dark:text-red-400">{joinError}</p>}
          </form>

          {/* Pure Offline Wi-Fi / Hotspot Guide */}
          <div className="rounded-2xl bg-[#F2F2F7] dark:bg-zinc-900 p-3.5 text-[11px] leading-relaxed text-zinc-700 dark:text-zinc-300 space-y-1.5">
            <div className="font-bold text-[#6D38FF] dark:text-[#9D7BFF]">
              اتصال کاملاً آفلاین بدون اینترنت (وای‌فای و هات‌اسپات)
            </div>
            <p>
              این برنامه بدون نیاز به سرور اینترنتی کار می‌کند. کافی است هات‌اسپات گوشی را روشن کنید یا هر دو گوشی را به یک وای‌فای مشترک وصل کنید، سپس در اپلیکیشن اندروید «شروع انتقال به آیفون» را بزنید و کد یا آدرس محلی را متصل کنید.
            </p>
            <p className="text-zinc-500 dark:text-zinc-400">
              آدرس معمول هات‌اسپات اندروید: <code dir="ltr" className="font-mono-tabular">http://192.168.43.1:8765</code> · هات‌اسپات آیفون: <code dir="ltr" className="font-mono-tabular">http://172.20.10.x:8765</code>
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};
