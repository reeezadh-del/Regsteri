import React, {useMemo, useState} from 'react';
import {
  Check,
  Copy,
  ExternalLink,
  PhoneIncoming,
  Send,
} from 'lucide-react';
import type {BridgeRoom, DeviceRole, PendingCommand} from '../types/bridge';
import {formatPersianTime, normalizeDigits} from '../utils/formatters';

interface AndroidHostPanelProps {
  room: BridgeRoom;
  role: DeviceRole;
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
  androidOnline,
  iphoneOnline,
  onSwitchRole,
  onAckCommand,
  onIngestSms,
  onTriggerIncomingCall,
}) => {
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const [fromNumber, setFromNumber] = useState('');
  const [fromName, setFromName] = useState('');
  const [smsText, setSmsText] = useState('');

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
            className="min-h-[40px] px-3.5 rounded-lg bg-[#6D38FF] text-white text-xs font-medium inline-flex items-center gap-1.5 hover:bg-[#5B2BE0]"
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
            اپلیکیشن مستقل اندروید (اتصال آفلاین وای‌فای و هات‌اسپات)
          </h3>
          <p className="mt-1 text-xs leading-relaxed text-zinc-500 dark:text-zinc-400">
            برای انتقال خودکار تماس‌ها، کدهای دستوری و پیامک‌ها از اندروید به آیفون، اپلیکیشن اندروید را با حالت آفلاین وای‌فای / هات‌اسپات اجرا کنید. کد اتصال شما:{' '}
            <span dir="ltr" className="font-mono-tabular font-semibold text-zinc-900 dark:text-white">
              {room.code}
            </span>
          </p>
        </div>
        <button
          type="button"
          onClick={() => copy('roomCodeBanner', room.code)}
          className="min-h-[40px] px-4 rounded-xl bg-[#6D38FF] hover:bg-[#5B2BE0] text-white text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
        >
          {copiedKey === 'roomCodeBanner' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
          <span>{copiedKey === 'roomCodeBanner' ? 'کپی شد' : 'کپی کد اتصال'}</span>
        </button>
      </div>

      {/* Live Web Host Mode */}
      <div className="rounded-[22px] bg-white dark:bg-[#1C1C1E] border border-zinc-200/80 dark:border-zinc-800 p-6 shadow-xs">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-5 border-b border-zinc-100 dark:border-zinc-800">
          <div>
            <h2 className="text-lg font-bold text-zinc-900 dark:text-white">
              کنترل و وضعیت پل هم‌صدا
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-zinc-500 dark:text-zinc-400">
              مشاهده صف فرمان‌های ارسالی به گوشی اندروید و وضعیت اتصال دو دستگاه در شبکه محلی.
            </p>
          </div>
          <div className="text-xs text-zinc-500 dark:text-zinc-400 flex items-center gap-2 shrink-0">
            <span>اندروید: {androidOnline ? 'متصل' : 'آفلاین'}</span>
            <span aria-hidden="true">·</span>
            <span>آیفون: {iphoneOnline ? 'متصل' : 'آفلاین'}</span>
          </div>
        </div>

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
                  className="text-xs font-medium text-[#6D38FF] dark:text-[#9D7BFF] hover:underline"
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
                در صورت استفاده از مرورگر روی اندروید، می‌توانید تماس یا پیامک آزمایشی به آیفون بفرستید.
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
                className="min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-base font-mono-tabular text-slate-900 dark:text-slate-100"
              />
              <input
                type="text"
                value={fromName}
                onChange={(e) => setFromName(e.target.value)}
                placeholder="نام مخاطب (اختیاری)"
                className="min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-base text-slate-900 dark:text-slate-100"
              />
            </div>
            <textarea
              rows={3}
              value={smsText}
              onChange={(e) => setSmsText(e.target.value)}
              placeholder="متن پیامک دریافت‌شده..."
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-3 text-base text-slate-900 dark:text-slate-100"
            />
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="submit"
                className="min-h-[42px] px-4 rounded-xl bg-[#6D38FF] hover:bg-[#5B2BE0] text-white text-xs font-medium inline-flex items-center gap-1.5"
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
      </div>
    </div>
  );
};
