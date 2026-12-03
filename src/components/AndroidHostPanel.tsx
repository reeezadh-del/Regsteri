import React, {useMemo, useState} from 'react';
import {
  Check,
  Code2,
  Copy,
  ExternalLink,
  PhoneIncoming,
  Send,
  Smartphone,
  Webhook,
} from 'lucide-react';
import type {BridgeRoom, DeviceRole, PendingCommand} from '../types/bridge';
import {getKotlinBridgeFiles, getMacroDroidGuide} from '../utils/androidBridgeCode';
import {formatPersianTime, normalizeDigits} from '../utils/formatters';

interface AndroidHostPanelProps {
  room: BridgeRoom;
  role: DeviceRole;
  relayBaseUrl: string;
  androidOnline: boolean;
  iphoneOnline: boolean;
  onSwitchRole: (role: DeviceRole) => void;
  onAckCommand: (commandId: string, status?: 'acked' | 'failed') => void;
  onIngestSms: (from: string, body: string, contactName?: string) => void;
  onTriggerIncomingCall: (from: string, contactName?: string) => void;
}

export const AndroidHostPanel: React.FC<AndroidHostPanelProps> = ({
  room,
  role,
  relayBaseUrl,
  androidOnline,
  iphoneOnline,
  onSwitchRole,
  onAckCommand,
  onIngestSms,
  onTriggerIncomingCall,
}) => {
  const [setupTab, setSetupTab] = useState<'host' | 'macrodroid' | 'kotlin'>(
    role === 'android' ? 'host' : 'macrodroid'
  );
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Android Browser Bridge quick-forward form
  const [fromNumber, setFromNumber] = useState('');
  const [fromName, setFromName] = useState('');
  const [smsText, setSmsText] = useState('');

  const origin = relayBaseUrl || (typeof window !== 'undefined' ? window.location.origin : '');
  const macroGuide = useMemo(
    () => getMacroDroidGuide(origin, room.code, room.bridgeToken),
    [origin, room.code, room.bridgeToken]
  );
  const kotlinFiles = useMemo(
    () => getKotlinBridgeFiles(origin, room.code, room.bridgeToken),
    [origin, room.code, room.bridgeToken]
  );

  const pendingCommands = useMemo(
    () => room.commands.filter((c) => c.status === 'pending'),
    [room.commands]
  );

  const copy = (key: string, value: string) => {
    void navigator.clipboard.writeText(value);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 2000);
  };

  const handleForwardSms = (e: React.FormEvent) => {
    e.preventDefault();
    const num = normalizeDigits(fromNumber).replace(/[^\d+]/g, '');
    if (!num || !smsText.trim()) return;
    onIngestSms(num, smsText.trim(), fromName.trim() || undefined);
    setSmsText('');
  };

  const handleForwardCall = () => {
    const num = normalizeDigits(fromNumber).replace(/[^\d+]/g, '');
    if (!num) return;
    onTriggerIncomingCall(num, fromName.trim() || undefined);
  };

  const renderCommandAction = (cmd: PendingCommand) => {
    if (cmd.type === 'send_sms' && cmd.payload.to && cmd.payload.body) {
      const smsIntent = `sms:${cmd.payload.to}?body=${encodeURIComponent(cmd.payload.body)}`;
      return (
        <div className="flex flex-wrap items-center gap-2 mt-3">
          <a
            href={smsIntent}
            className="min-h-[40px] px-3.5 rounded-lg bg-blue-600 text-white text-xs font-medium inline-flex items-center gap-1.5 hover:bg-blue-700"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            <span>باز کردن در پیام‌رسان سیم‌کارت</span>
          </a>
          <button
            type="button"
            onClick={() => onAckCommand(cmd.id, 'acked')}
            className="min-h-[40px] px-3.5 rounded-lg border border-emerald-600/30 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300 text-xs font-medium hover:bg-emerald-100"
          >
            ارسال شد (تایید)
          </button>
        </div>
      );
    }

    if (cmd.type === 'dial_call' && cmd.payload.to) {
      return (
        <div className="flex flex-wrap items-center gap-2 mt-3">
          <a
            href={`tel:${cmd.payload.to}`}
            className="min-h-[40px] px-3.5 rounded-lg bg-emerald-600 text-white text-xs font-medium inline-flex items-center gap-1.5 hover:bg-emerald-700"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            <span>شماره‌گیری با سیم‌کارت اندروید</span>
          </a>
          <button
            type="button"
            onClick={() => onAckCommand(cmd.id, 'acked')}
            className="min-h-[40px] px-3.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200"
          >
            ثبت انجام
          </button>
        </div>
      );
    }

    return (
      <button
        type="button"
        onClick={() => onAckCommand(cmd.id, 'acked')}
        className="mt-3 min-h-[38px] px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium"
      >
        تایید دریافت فرمان
      </button>
    );
  };

  return (
    <div className="space-y-6">
      {/* Standalone Android APK Notice */}
      <div className="rounded-[22px] bg-white dark:bg-[#1C1C1E] border border-zinc-200/80 dark:border-zinc-800 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-xs">
        <div>
          <h3 className="text-sm font-bold text-zinc-900 dark:text-white">
            اپلیکیشن مستقل اندروید (فایل نصبی APK)
          </h3>
          <p className="mt-1 text-xs leading-relaxed text-zinc-500 dark:text-zinc-400">
            پروژه بومی اندروید در پوشه <code dir="ltr" className="font-mono-tabular text-[#007AFF]">android-app/</code> قرار دارد و با پوش روی گیت‌هاب، فایل <code dir="ltr" className="font-mono-tabular">app-debug.apk</code> به‌صورت خودکار در بخش <strong>Actions → Build Android APK</strong> ساخته می‌شود. کد اتصال شما: <span dir="ltr" className="font-mono-tabular font-semibold text-zinc-900 dark:text-white">{room.code}</span>
          </p>
        </div>
        <button
          type="button"
          onClick={() => copy('roomCodeBanner', room.code)}
          className="min-h-[40px] px-4 rounded-xl bg-[#007AFF] hover:bg-[#0066D6] text-white text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
        >
          {copiedKey === 'roomCodeBanner' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
          <span>{copiedKey === 'roomCodeBanner' ? 'کد کپی شد' : 'کپی کد برای اپ اندروید'}</span>
        </button>
      </div>

      {/* Architecture Overview & Method Selector */}
      <div className="rounded-[22px] bg-white dark:bg-[#1C1C1E] border border-zinc-200/80 dark:border-zinc-800 p-6 shadow-xs">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-5 border-b border-zinc-100 dark:border-zinc-800">
          <div>
            <h2 className="text-lg font-bold text-zinc-900 dark:text-white">
              راه‌اندازی گوشی اندروید (میزبان سیم‌کارت)
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-zinc-500 dark:text-zinc-400">
              برای انتقال خودکار تماس و پیامک سیم‌کارت به آیفون، از اپلیکیشن مستقل اندروید یا یکی از روش‌های زیر استفاده کنید.
            </p>
          </div>
          <div className="text-xs text-zinc-500 dark:text-zinc-400 flex items-center gap-2 shrink-0">
            <span>اندروید: {androidOnline ? 'متصل' : 'آفلاین'}</span>
            <span aria-hidden="true">·</span>
            <span>آیفون: {iphoneOnline ? 'متصل' : 'آفلاین'}</span>
          </div>
        </div>

        <div className="mt-5 grid grid-cols-1 sm:grid-cols-3 gap-1 p-1 rounded-[12px] bg-zinc-100 dark:bg-zinc-800">
          <button
            type="button"
            onClick={() => setSetupTab('host')}
            className={`min-h-[42px] rounded-[9px] px-3 text-xs font-medium inline-flex items-center justify-center gap-2 transition-all ${
              setupTab === 'host'
                ? 'bg-white dark:bg-[#2C2C2E] text-zinc-900 dark:text-white shadow-xs'
                : 'text-zinc-600 dark:text-zinc-400'
            }`}
          >
            <Smartphone className="w-4 h-4" />
            <span>حالت میزبان مرورگر / PWA</span>
          </button>
          <button
            type="button"
            onClick={() => setSetupTab('macrodroid')}
            className={`min-h-[42px] rounded-[9px] px-3 text-xs font-medium inline-flex items-center justify-center gap-2 transition-all ${
              setupTab === 'macrodroid'
                ? 'bg-white dark:bg-[#2C2C2E] text-zinc-900 dark:text-white shadow-xs'
                : 'text-zinc-600 dark:text-zinc-400'
            }`}
          >
            <Webhook className="w-4 h-4" />
            <span>اتصال خودکار با MacroDroid</span>
          </button>
          <button
            type="button"
            onClick={() => setSetupTab('kotlin')}
            className={`min-h-[42px] rounded-[9px] px-3 text-xs font-medium inline-flex items-center justify-center gap-2 transition-all ${
              setupTab === 'kotlin'
                ? 'bg-white dark:bg-[#2C2C2E] text-zinc-900 dark:text-white shadow-xs'
                : 'text-zinc-600 dark:text-zinc-400'
            }`}
          >
            <Code2 className="w-4 h-4" />
            <span>سورس اپلیکیشن بومی کاتلین</span>
          </button>
        </div>

        {/* Tab 1: Live Web Host Mode */}
        {setupTab === 'host' && (
          <div className="mt-6 grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  صف فرمان‌های ارسالی از آیفون ({pendingCommands.length})
                </h3>
                {role !== 'android' && (
                  <button
                    type="button"
                    onClick={() => onSwitchRole('android')}
                    className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline"
                  >
                    تغییر نقش این دستگاه به اندروید
                  </button>
                )}
              </div>

              {pendingCommands.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-200 dark:border-slate-700 p-6 text-center text-xs text-slate-500 dark:text-slate-400">
                  وقتی از روی آیفون پیامکی ارسال کنید یا شماره‌ای بگیرید، فرمان آن در اینجا برای اجرا روی سیم‌کارت اندروید ظاهر می‌شود.
                </div>
              ) : (
                <div className="space-y-3">
                  {pendingCommands.map((cmd) => (
                    <div
                      key={cmd.id}
                      className="rounded-xl border border-slate-200 dark:border-slate-700 p-4 bg-slate-50 dark:bg-slate-950"
                    >
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-slate-900 dark:text-slate-100">
                          {cmd.type === 'send_sms'
                            ? 'ارسال پیامک'
                            : cmd.type === 'dial_call'
                              ? 'برقراری تماس'
                              : cmd.type}
                        </span>
                        <span className="text-slate-400 tabular-nums">
                          {formatPersianTime(cmd.createdAt)}
                        </span>
                      </div>
                      {cmd.payload.to && (
                        <div dir="ltr" className="mt-1 text-xs font-mono-tabular text-slate-600 dark:text-slate-300">
                          {cmd.payload.to}
                        </div>
                      )}
                      {cmd.payload.body && (
                        <p className="mt-2 text-xs text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 p-2.5 rounded-lg border border-slate-100 dark:border-slate-800">
                          {cmd.payload.body}
                        </p>
                      )}
                      {renderCommandAction(cmd)}
                    </div>
                  ))}
                </div>
              )}
            </div>

            <form
              onSubmit={handleForwardSms}
              className="rounded-xl border border-slate-200 dark:border-slate-700 p-5 space-y-4 bg-slate-50/60 dark:bg-slate-950/60"
            >
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  ارسال دستی رویداد از اندروید به آیفون
                </h3>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  می‌توانید تماس ورودی یا پیامک دریافت‌شده روی اندروید را مستقیماً به آیفون بفرستید و صدای زنده WebRTC را برقرار کنید.
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  type="tel"
                  dir="ltr"
                  required
                  value={fromNumber}
                  onChange={(e) => setFromNumber(e.target.value)}
                  placeholder="09123456789"
                  className="min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-xs font-mono-tabular text-slate-900 dark:text-slate-100"
                />
                <input
                  type="text"
                  value={fromName}
                  onChange={(e) => setFromName(e.target.value)}
                  placeholder="نام مخاطب (اختیاری)"
                  className="min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-xs text-slate-900 dark:text-slate-100"
                />
              </div>
              <textarea
                rows={3}
                value={smsText}
                onChange={(e) => setSmsText(e.target.value)}
                placeholder="متن پیامک دریافت‌شده..."
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-3 text-xs text-slate-900 dark:text-slate-100"
              />
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="submit"
                  className="min-h-[42px] px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium inline-flex items-center gap-1.5"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>انتقال پیامک به آیفون</span>
                </button>
                <button
                  type="button"
                  onClick={handleForwardCall}
                  className="min-h-[42px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-medium inline-flex items-center gap-1.5"
                >
                  <PhoneIncoming className="w-3.5 h-3.5" />
                  <span>زنگ تماس ورودی روی آیفون</span>
                </button>
              </div>
            </form>
          </div>
        )}

        {/* Tab 2: MacroDroid / Tasker Zero-Code Webhook */}
        {setupTab === 'macrodroid' && (
          <div className="mt-6 space-y-5">
            <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
              بدون نیاز به برنامه‌نویسی، اپلیکیشن <strong>MacroDroid</strong> یا <strong>Tasker</strong> را روی گوشی اندروید نصب کنید و در بخش <strong>HTTP Request (POST)</strong> آدرس‌ها و کلید امنیتی زیر را قرار دهید تا تمام پیامک‌ها و تماس‌های سیم‌کارت در پس‌زمینه به آیفون منتقل شوند:
            </p>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="rounded-xl border border-slate-200 dark:border-slate-700 p-4 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    وب‌هوک دریافت پیامک (SMS Received)
                  </span>
                  <button
                    type="button"
                    onClick={() => copy('smsUrl', macroGuide.smsWebhookUrl)}
                    className="text-xs text-blue-600 dark:text-blue-400 inline-flex items-center gap-1"
                  >
                    {copiedKey === 'smsUrl' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedKey === 'smsUrl' ? 'کپی شد' : 'کپی آدرس'}</span>
                  </button>
                </div>
                <pre dir="ltr" className="text-[11px] font-mono-tabular bg-slate-50 dark:bg-slate-950 p-2.5 rounded-lg overflow-x-auto text-slate-700 dark:text-slate-300">
                  {macroGuide.smsWebhookUrl}
                </pre>
                <div className="flex items-center justify-between pt-1">
                  <span className="text-[11px] text-slate-500">بدنه JSON (Content-Type: application/json)</span>
                  <button
                    type="button"
                    onClick={() => copy('smsBody', macroGuide.smsJsonBody)}
                    className="text-[11px] text-blue-600 dark:text-blue-400"
                  >
                    {copiedKey === 'smsBody' ? 'کپی شد' : 'کپی JSON'}
                  </button>
                </div>
                <pre dir="ltr" className="text-[11px] font-mono-tabular bg-slate-50 dark:bg-slate-950 p-2.5 rounded-lg overflow-x-auto text-slate-700 dark:text-slate-300">
                  {macroGuide.smsJsonBody}
                </pre>
              </div>

              <div className="rounded-xl border border-slate-200 dark:border-slate-700 p-4 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    وب‌هوک زنگ تماس ورودی (Call Incoming)
                  </span>
                  <button
                    type="button"
                    onClick={() => copy('callUrl', macroGuide.callWebhookUrl)}
                    className="text-xs text-blue-600 dark:text-blue-400 inline-flex items-center gap-1"
                  >
                    {copiedKey === 'callUrl' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedKey === 'callUrl' ? 'کپی شد' : 'کپی آدرس'}</span>
                  </button>
                </div>
                <pre dir="ltr" className="text-[11px] font-mono-tabular bg-slate-50 dark:bg-slate-950 p-2.5 rounded-lg overflow-x-auto text-slate-700 dark:text-slate-300">
                  {macroGuide.callWebhookUrl}
                </pre>
                <div className="flex items-center justify-between pt-1">
                  <span className="text-[11px] text-slate-500">بدنه JSON برای ارسال خودکار فرمان‌های آیفون (GET)</span>
                  <button
                    type="button"
                    onClick={() => copy('pollUrl', macroGuide.commandsPollUrl)}
                    className="text-[11px] text-blue-600 dark:text-blue-400"
                  >
                    {copiedKey === 'pollUrl' ? 'کپی شد' : 'کپی آدرس دریافت'}
                  </button>
                </div>
                <pre dir="ltr" className="text-[11px] font-mono-tabular bg-slate-50 dark:bg-slate-950 p-2.5 rounded-lg overflow-x-auto text-slate-700 dark:text-slate-300">
                  {macroGuide.callRingingJsonBody}
                </pre>
              </div>
            </div>
          </div>
        )}

        {/* Tab 3: Kotlin Android Studio Companion Source */}
        {setupTab === 'kotlin' && (
          <div className="mt-6 space-y-4">
            <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
              کدهای کامل اندروید با کاتلین و دسترسی‌های واقعی `SmsReceiver`، `CallStateReceiver` و `WebSocket BridgeService` با کد اتاق و توکن اختصاصی شما آماده شده است:
            </p>
            {[
              {id: 'manifest', title: 'AndroidManifest.xml', code: kotlinFiles.manifestXml},
              {id: 'sms', title: 'SmsReceiver.kt', code: kotlinFiles.smsReceiverKt},
              {id: 'call', title: 'CallStateReceiver.kt', code: kotlinFiles.callReceiverKt},
              {id: 'service', title: 'BridgeService.kt', code: kotlinFiles.bridgeServiceKt},
            ].map((file) => (
              <div
                key={file.id}
                className="rounded-xl border border-slate-200 dark:border-slate-700 overflow-hidden"
              >
                <div className="px-4 py-2.5 bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                  <span dir="ltr" className="text-xs font-mono-tabular font-semibold text-slate-800 dark:text-slate-200">
                    {file.title}
                  </span>
                  <button
                    type="button"
                    onClick={() => copy(file.id, file.code)}
                    className="text-xs text-blue-600 dark:text-blue-400 inline-flex items-center gap-1"
                  >
                    {copiedKey === file.id ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedKey === file.id ? 'کپی شد' : 'کپی کد'}</span>
                  </button>
                </div>
                <pre
                  dir="ltr"
                  className="p-4 text-[11px] leading-relaxed font-mono-tabular bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 overflow-x-auto max-h-60"
                >
                  {file.code}
                </pre>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
