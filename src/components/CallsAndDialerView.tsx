import React, {useMemo, useState} from 'react';
import {
  Delete,
  MessageSquare,
  Phone,
  PhoneIncoming,
  PhoneMissed,
  PhoneOutgoing,
  Plus,
  Trash2,
  UserPlus,
} from 'lucide-react';
import type {BridgeContact, CallRecord} from '../types/bridge';
import {formatCallDuration, formatPersianDateTime, normalizeDigits} from '../utils/formatters';

interface CallsAndDialerViewProps {
  calls: CallRecord[];
  contacts: BridgeContact[];
  mode: 'calls' | 'contacts';
  onDialNumber: (number: string, contactName?: string) => void;
  onOpenSmsThread: (number: string) => void;
  onUpsertContact: (contact: {id?: string; name: string; number: string; notes?: string}) => void;
  onDeleteContact: (id: string) => void;
}

const DIAL_KEYS = [
  {digit: '1', sub: ''},
  {digit: '2', sub: 'ABC'},
  {digit: '3', sub: 'DEF'},
  {digit: '4', sub: 'GHI'},
  {digit: '5', sub: 'JKL'},
  {digit: '6', sub: 'MNO'},
  {digit: '7', sub: 'PQRS'},
  {digit: '8', sub: 'TUV'},
  {digit: '9', sub: 'WXYZ'},
  {digit: '*', sub: ''},
  {digit: '0', sub: '+'},
  {digit: '#', sub: ''},
];

export const CallsAndDialerView: React.FC<CallsAndDialerViewProps> = ({
  calls,
  contacts,
  mode,
  onDialNumber,
  onOpenSmsThread,
  onUpsertContact,
  onDeleteContact,
}) => {
  const [dialInput, setDialInput] = useState('');
  const [callFilter, setCallFilter] = useState<'all' | 'missed'>('all');
  const [contactName, setContactName] = useState('');
  const [contactNumber, setContactNumber] = useState('');

  const matchedContact = useMemo(() => {
    const clean = normalizeDigits(dialInput).replace(/[^\d+]/g, '');
    if (!clean) return undefined;
    return contacts.find((c) => c.number === clean);
  }, [dialInput, contacts]);

  const filteredCalls = useMemo(() => {
    if (callFilter === 'missed') {
      return calls.filter((c) => c.status === 'missed' || c.status === 'rejected');
    }
    return calls;
  }, [calls, callFilter]);

  const handleDialSubmit = () => {
    const clean = normalizeDigits(dialInput).replace(/[^\d+*#]/g, '');
    if (!clean) return;
    onDialNumber(clean, matchedContact?.name);
  };

  const handleAddContact = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanNum = normalizeDigits(contactNumber).replace(/[^\d+]/g, '');
    if (!contactName.trim() || !cleanNum) return;
    onUpsertContact({name: contactName.trim(), number: cleanNum});
    setContactName('');
    setContactNumber('');
  };

  if (mode === 'contacts') {
    return (
      <div className="grid grid-cols-1 lg:grid-cols-[360px_1fr] gap-6 items-start">
        <form
          onSubmit={handleAddContact}
          className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-4"
        >
          <div className="flex items-center gap-2">
            <UserPlus className="w-5 h-5 text-blue-600 dark:text-blue-400" />
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
              افزودن مخاطب همگام‌سازی‌شده
            </h2>
          </div>
          <p className="text-xs leading-relaxed text-slate-500 dark:text-slate-400">
            نام مخاطبان در هر دو گوشی ذخیره می‌شود تا هنگام تماس یا پیامک، نام کامل نمایش داده شود.
          </p>
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
              نام و نام خانوادگی
            </label>
            <input
              type="text"
              required
              value={contactName}
              onChange={(e) => setContactName(e.target.value)}
              placeholder="مثلاً: علیرضا محمدی"
              className="w-full min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3.5 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
              شماره تماس
            </label>
            <input
              type="tel"
              dir="ltr"
              required
              value={contactNumber}
              onChange={(e) => setContactNumber(e.target.value)}
              placeholder="09123456789"
              className="w-full min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3.5 text-sm font-mono-tabular text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>
          <button
            type="submit"
            className="w-full min-h-[46px] rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium inline-flex items-center justify-center gap-2"
          >
            <Plus className="w-4 h-4" />
            <span>ذخیره مخاطب</span>
          </button>
        </form>

        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
            <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
              فهرست مخاطبین
            </h3>
            <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              {contacts.length} مخاطب
            </span>
          </div>

          {contacts.length === 0 ? (
            <div className="p-10 text-center text-xs text-slate-500 dark:text-slate-400">
              هنوز مخاطبی اضافه نکرده‌اید. از فرم کنار می‌توانید شماره‌های پرکاربرد خود را ثبت کنید.
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {contacts.map((c) => (
                <div
                  key={c.id}
                  className="px-6 py-3.5 flex items-center justify-between gap-4 hover:bg-slate-50/70 dark:hover:bg-slate-800/40"
                >
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {c.name}
                    </div>
                    <div dir="ltr" className="text-xs font-mono-tabular text-slate-500 dark:text-slate-400 mt-0.5">
                      {c.number}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => onDialNumber(c.number, c.name)}
                      className="min-h-[44px] min-w-[44px] rounded-xl flex items-center justify-center text-emerald-600 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/40"
                      aria-label="تماس"
                    >
                      <Phone className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onOpenSmsThread(c.number)}
                      className="min-h-[44px] min-w-[44px] rounded-xl flex items-center justify-center text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/40"
                      aria-label="پیامک"
                    >
                      <MessageSquare className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteContact(c.id)}
                      className="min-h-[44px] min-w-[44px] rounded-xl flex items-center justify-center text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30"
                      aria-label="حذف"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[380px_1fr] gap-6 items-start">
      {/* Tactile Dialpad */}
      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6">
        <div className="text-center pb-5 border-b border-slate-100 dark:border-slate-800">
          <input
            type="tel"
            dir="ltr"
            value={dialInput}
            onChange={(e) => setDialInput(e.target.value)}
            placeholder="شماره تلفن..."
            className="w-full text-center text-2xl font-bold font-mono-tabular tracking-wider bg-transparent text-slate-900 dark:text-slate-100 placeholder:text-slate-300 dark:placeholder:text-slate-600 focus:outline-none"
          />
          <div className="mt-1 h-4 text-xs text-blue-600 dark:text-blue-400 font-medium">
            {matchedContact ? matchedContact.name : ''}
          </div>
        </div>

        <div dir="ltr" className="mt-5 grid grid-cols-3 gap-3 max-w-[280px] mx-auto">
          {DIAL_KEYS.map((k) => (
            <button
              key={k.digit}
              type="button"
              onClick={() => setDialInput((prev) => prev + k.digit)}
              className="min-h-[58px] rounded-2xl bg-slate-50 dark:bg-slate-800/80 hover:bg-slate-100 dark:hover:bg-slate-800 active:scale-95 transition-transform flex flex-col items-center justify-center border border-slate-200/70 dark:border-slate-700/70"
            >
              <span className="text-xl font-semibold font-mono-tabular text-slate-900 dark:text-slate-100">
                {k.digit}
              </span>
              {k.sub && (
                <span className="text-[10px] tracking-widest text-slate-400 font-medium">
                  {k.sub}
                </span>
              )}
            </button>
          ))}
        </div>

        <div className="mt-5 flex items-center justify-center gap-3 max-w-[280px] mx-auto">
          <button
            type="button"
            disabled={!dialInput}
            onClick={() => {
              const clean = normalizeDigits(dialInput).replace(/[^\d+]/g, '');
              if (clean) onOpenSmsThread(clean);
            }}
            className="min-h-[52px] min-w-[52px] rounded-2xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 flex items-center justify-center"
            aria-label="ارسال پیامک به این شماره"
          >
            <MessageSquare className="w-5 h-5" />
          </button>

          <button
            type="button"
            disabled={!dialInput}
            onClick={handleDialSubmit}
            className="flex-1 min-h-[52px] rounded-2xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 shadow-sm transition-colors"
          >
            <Phone className="w-5 h-5" />
            <span>تماس از اندروید</span>
          </button>

          <button
            type="button"
            disabled={!dialInput}
            onClick={() => setDialInput((prev) => prev.slice(0, -1))}
            className="min-h-[52px] min-w-[52px] rounded-2xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 flex items-center justify-center"
            aria-label="پاک کردن رقم"
          >
            <Delete className="w-5 h-5" />
          </button>
        </div>
      </div>

      {/* Call History */}
      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
            تاریخچه تماس‌ها
          </h2>

          <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800">
            <button
              type="button"
              onClick={() => setCallFilter('all')}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                callFilter === 'all'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              همه تماس‌ها
            </button>
            <button
              type="button"
              onClick={() => setCallFilter('missed')}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                callFilter === 'missed'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              بی‌پاسخ
            </button>
          </div>
        </div>

        {filteredCalls.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
              تماسی ثبت نشده است
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              شماره مورد نظر را با صفحه‌کلید بگیرید یا منتظر انتقال تماس ورودی از گوشی اندروید باشید.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {filteredCalls.map((call) => {
              const isMissed = call.status === 'missed' || call.status === 'rejected';
              return (
                <div
                  key={call.id}
                  className="px-6 py-3.5 flex items-center justify-between gap-4 hover:bg-slate-50/70 dark:hover:bg-slate-800/40"
                >
                  <div className="flex items-center gap-3.5 min-w-0">
                    <div
                      className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 ${
                        isMissed
                          ? 'bg-red-50 dark:bg-red-950/40 text-red-600 dark:text-red-400'
                          : call.direction === 'incoming'
                            ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400'
                            : 'bg-blue-50 dark:bg-blue-950/40 text-blue-600 dark:text-blue-400'
                      }`}
                    >
                      {isMissed ? (
                        <PhoneMissed className="w-4 h-4" />
                      ) : call.direction === 'incoming' ? (
                        <PhoneIncoming className="w-4 h-4" />
                      ) : (
                        <PhoneOutgoing className="w-4 h-4" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <div
                        className={`text-sm font-semibold truncate ${
                          isMissed
                            ? 'text-red-600 dark:text-red-400'
                            : 'text-slate-900 dark:text-slate-100'
                        }`}
                      >
                        {call.contactName || call.number}
                      </div>
                      <div className="mt-0.5 flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                        <span>{formatPersianDateTime(call.startedAt)}</span>
                        {call.durationSec > 0 && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span dir="ltr">{formatCallDuration(call.durationSec)}</span>
                          </>
                        )}
                        {isMissed && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>{call.status === 'rejected' ? 'رد شده' : 'بی‌پاسخ'}</span>
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => onDialNumber(call.number, call.contactName)}
                      className="min-h-[44px] min-w-[44px] rounded-xl flex items-center justify-center text-emerald-600 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/40"
                      aria-label="تماس مجدد"
                    >
                      <Phone className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onOpenSmsThread(call.number)}
                      className="min-h-[44px] min-w-[44px] rounded-xl flex items-center justify-center text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/40"
                      aria-label="ارسال پیامک"
                    >
                      <MessageSquare className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
