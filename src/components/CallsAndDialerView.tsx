import React, {useMemo, useState} from 'react';
import {
  Delete,
  MessageCircle,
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
          className="rounded-[22px] bg-white dark:bg-[#1C1C1E] border border-zinc-200/80 dark:border-zinc-800 p-6 space-y-4 shadow-xs"
        >
          <div className="flex items-center gap-2">
            <UserPlus className="w-5 h-5 text-[#007AFF]" />
            <h2 className="text-base font-bold text-zinc-900 dark:text-white">
              افزودن مخاطب
            </h2>
          </div>
          <p className="text-xs leading-relaxed text-zinc-500 dark:text-zinc-400">
            مخاطبان بین آیفون و اندروید همگام‌سازی می‌شوند تا هنگام تماس یا پیامک، نام کامل نمایش داده شود.
          </p>
          <div>
            <label className="block text-xs font-medium text-zinc-500 dark:text-zinc-400 mb-1.5">
              نام و نام خانوادگی
            </label>
            <input
              type="text"
              required
              value={contactName}
              onChange={(e) => setContactName(e.target.value)}
              placeholder="مثلاً: علیرضا محمدی"
              className="w-full min-h-[44px] rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-900 px-3.5 text-sm text-zinc-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#007AFF]"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-zinc-500 dark:text-zinc-400 mb-1.5">
              شماره تلفن
            </label>
            <input
              type="tel"
              dir="ltr"
              required
              value={contactNumber}
              onChange={(e) => setContactNumber(e.target.value)}
              placeholder="09123456789"
              className="w-full min-h-[44px] rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-900 px-3.5 text-sm font-mono-tabular text-zinc-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#007AFF]"
            />
          </div>
          <button
            type="submit"
            className="w-full min-h-[46px] rounded-xl bg-[#007AFF] hover:bg-[#0066D6] text-white text-xs font-medium inline-flex items-center justify-center gap-2"
          >
            <Plus className="w-4 h-4" />
            <span>ذخیره در مخاطبین</span>
          </button>
        </form>

        <div className="rounded-[22px] bg-white dark:bg-[#1C1C1E] border border-zinc-200/80 dark:border-zinc-800 overflow-hidden shadow-xs">
          <div className="px-6 py-4 border-b border-zinc-100 dark:border-zinc-800 flex items-center justify-between">
            <h3 className="text-xl font-bold text-zinc-900 dark:text-white">
              مخاطبین
            </h3>
            <span className="text-xs text-zinc-500 dark:text-zinc-400 tabular-nums">
              {contacts.length} نفر
            </span>
          </div>

          {contacts.length === 0 ? (
            <div className="p-10 text-center text-xs text-zinc-500 dark:text-zinc-400">
              هنوز مخاطبی اضافه نکرده‌اید. از فرم کنار می‌توانید شماره‌های پرکاربرد خود را ثبت کنید.
            </div>
          ) : (
            <div className="divide-y divide-zinc-100 dark:divide-zinc-800">
              {contacts.map((c) => (
                <div
                  key={c.id}
                  className="px-6 py-3.5 flex items-center justify-between gap-4 hover:bg-zinc-50/80 dark:hover:bg-zinc-800/40"
                >
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-zinc-900 dark:text-white truncate">
                      {c.name}
                    </div>
                    <div dir="ltr" className="text-xs font-mono-tabular text-zinc-500 dark:text-zinc-400 mt-0.5">
                      {c.number}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => onDialNumber(c.number, c.name)}
                      className="min-h-[44px] min-w-[44px] rounded-full flex items-center justify-center text-[#34C759] hover:bg-[#34C759]/10"
                      aria-label="تماس"
                    >
                      <Phone className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onOpenSmsThread(c.number)}
                      className="min-h-[44px] min-w-[44px] rounded-full flex items-center justify-center text-[#007AFF] hover:bg-[#007AFF]/10"
                      aria-label="پیامک"
                    >
                      <MessageCircle className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteContact(c.id)}
                      className="min-h-[44px] min-w-[44px] rounded-full flex items-center justify-center text-zinc-400 hover:text-[#FF3B30] hover:bg-[#FF3B30]/10"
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
      {/* Authentic iPhone Circular Keypad */}
      <div className="rounded-[24px] bg-white dark:bg-[#1C1C1E] border border-zinc-200/80 dark:border-zinc-800 p-6 shadow-xs">
        <div className="text-center pb-4 min-h-[72px] flex flex-col justify-center">
          <input
            type="tel"
            dir="ltr"
            value={dialInput}
            onChange={(e) => setDialInput(e.target.value)}
            placeholder="شماره تلفن"
            className="w-full text-center text-3xl font-normal font-mono-tabular tracking-wider bg-transparent text-zinc-900 dark:text-white placeholder:text-zinc-300 dark:placeholder:text-zinc-700 focus:outline-none"
          />
          <div className="mt-1 h-4 text-xs text-[#007AFF] font-medium">
            {matchedContact ? matchedContact.name : ''}
          </div>
        </div>

        <div dir="ltr" className="mt-3 grid grid-cols-3 gap-y-4 gap-x-5 max-w-[260px] mx-auto justify-items-center">
          {DIAL_KEYS.map((k) => (
            <button
              key={k.digit}
              type="button"
              onClick={() => setDialInput((prev) => prev + k.digit)}
              className="w-[72px] h-[72px] rounded-full bg-zinc-200/75 dark:bg-[#2C2C2E] hover:bg-zinc-300/80 dark:hover:bg-[#3A3A3C] active:scale-95 transition-all flex flex-col items-center justify-center"
            >
              <span className="text-[28px] leading-none font-normal font-mono-tabular text-zinc-900 dark:text-white">
                {k.digit}
              </span>
              {k.sub && (
                <span className="mt-1 text-[9px] tracking-[0.16em] text-zinc-500 dark:text-zinc-400 font-semibold">
                  {k.sub}
                </span>
              )}
            </button>
          ))}
        </div>

        <div className="mt-6 grid grid-cols-3 gap-x-5 max-w-[260px] mx-auto items-center justify-items-center">
          <button
            type="button"
            disabled={!dialInput}
            onClick={() => {
              const clean = normalizeDigits(dialInput).replace(/[^\d+]/g, '');
              if (clean) onOpenSmsThread(clean);
            }}
            className="w-[56px] h-[56px] rounded-full text-[#007AFF] hover:bg-[#007AFF]/10 disabled:opacity-30 flex items-center justify-center transition-colors"
            aria-label="ارسال پیامک به این شماره"
          >
            <MessageCircle className="w-6 h-6" />
          </button>

          <button
            type="button"
            disabled={!dialInput}
            onClick={handleDialSubmit}
            className="w-[72px] h-[72px] rounded-full bg-[#34C759] hover:bg-[#2EB350] disabled:opacity-40 text-white flex items-center justify-center shadow-md active:scale-95 transition-all"
            aria-label="تماس از اندروید"
          >
            <Phone className="w-8 h-8" />
          </button>

          <button
            type="button"
            disabled={!dialInput}
            onClick={() => setDialInput((prev) => prev.slice(0, -1))}
            className="w-[56px] h-[56px] rounded-full text-zinc-500 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-25 flex items-center justify-center transition-colors"
            aria-label="پاک کردن رقم"
          >
            <Delete className="w-6 h-6" />
          </button>
        </div>
      </div>

      {/* iOS Recents Call History */}
      <div className="rounded-[22px] bg-white dark:bg-[#1C1C1E] border border-zinc-200/80 dark:border-zinc-800 overflow-hidden shadow-xs">
        <div className="px-6 py-4 border-b border-zinc-100 dark:border-zinc-800 flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-xl font-bold text-zinc-900 dark:text-white">
            تماس‌های اخیر
          </h2>

          <div className="flex items-center gap-1 p-0.5 rounded-[10px] bg-zinc-100 dark:bg-zinc-800">
            <button
              type="button"
              onClick={() => setCallFilter('all')}
              className={`px-3.5 py-1.5 rounded-[8px] text-xs font-medium transition-all ${
                callFilter === 'all'
                  ? 'bg-white dark:bg-[#2C2C2E] text-zinc-900 dark:text-white shadow-xs'
                  : 'text-zinc-600 dark:text-zinc-400'
              }`}
            >
              همه
            </button>
            <button
              type="button"
              onClick={() => setCallFilter('missed')}
              className={`px-3.5 py-1.5 rounded-[8px] text-xs font-medium transition-all ${
                callFilter === 'missed'
                  ? 'bg-white dark:bg-[#2C2C2E] text-zinc-900 dark:text-white shadow-xs'
                  : 'text-zinc-600 dark:text-zinc-400'
              }`}
            >
              بی‌پاسخ
            </button>
          </div>
        </div>

        {filteredCalls.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <p className="text-sm font-medium text-zinc-800 dark:text-zinc-200">
              تماس اخیری ثبت نشده است
            </p>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              شماره مورد نظر را با صفحه‌کلید بگیرید یا منتظر انتقال تماس ورودی از اندروید باشید.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-zinc-100 dark:divide-zinc-800">
            {filteredCalls.map((call) => {
              const isMissed = call.status === 'missed' || call.status === 'rejected';
              return (
                <div
                  key={call.id}
                  className="px-6 py-3.5 flex items-center justify-between gap-4 hover:bg-zinc-50/80 dark:hover:bg-zinc-800/40"
                >
                  <div className="flex items-center gap-3.5 min-w-0">
                    <div
                      className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 ${
                        isMissed
                          ? 'bg-[#FF3B30]/12 text-[#FF3B30]'
                          : call.direction === 'incoming'
                            ? 'bg-[#34C759]/12 text-[#248A3D] dark:text-[#34C759]'
                            : 'bg-[#007AFF]/12 text-[#007AFF]'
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
                            ? 'text-[#FF3B30]'
                            : 'text-zinc-900 dark:text-white'
                        }`}
                      >
                        {call.contactName || call.number}
                      </div>
                      <div className="mt-0.5 flex items-center gap-1.5 text-xs text-zinc-500 dark:text-zinc-400 tabular-nums">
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
                      className="min-h-[44px] min-w-[44px] rounded-full flex items-center justify-center text-[#34C759] hover:bg-[#34C759]/10"
                      aria-label="تماس مجدد"
                    >
                      <Phone className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onOpenSmsThread(call.number)}
                      className="min-h-[44px] min-w-[44px] rounded-full flex items-center justify-center text-[#007AFF] hover:bg-[#007AFF]/10"
                      aria-label="ارسال پیامک"
                    >
                      <MessageCircle className="w-4 h-4" />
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
