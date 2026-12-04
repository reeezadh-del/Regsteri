import React, {useMemo, useState} from 'react';
import {
  Delete,
  Hash,
  MessageCircle,
  Phone,
  PhoneIncoming,
  PhoneMissed,
  PhoneOutgoing,
  Plus,
  RefreshCw,
  Search,
  Smartphone,
  Trash2,
  User,
  UserPlus,
  X,
} from 'lucide-react';
import type {
  BridgeContact,
  CallRecord,
  DeviceTelemetry,
  SimSlot,
  UssdResultPayload,
} from '../types/bridge';
import {
  formatCallDuration,
  formatPersianDateTime,
  getAvatarColorClass,
  getAvatarInitial,
  isUssdCode,
  normalizeDialTarget,
  normalizeDigits,
  samePhoneNumber,
} from '../utils/formatters';

interface CallsAndDialerViewProps {
  calls: CallRecord[];
  contacts: BridgeContact[];
  mode: 'calls' | 'contacts';
  androidDevice?: DeviceTelemetry;
  androidOnline?: boolean;
  syncingContacts?: boolean;
  syncingCalls?: boolean;
  lastUssdResult?: UssdResultPayload | null;
  onClearUssdResult?: () => void;
  onSyncContacts?: () => void;
  onSyncCalls?: () => void;
  onDialNumber: (number: string, contactName?: string, simSlot?: SimSlot) => void;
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
  androidDevice,
  androidOnline = false,
  syncingContacts = false,
  syncingCalls = false,
  lastUssdResult,
  onClearUssdResult,
  onSyncContacts,
  onSyncCalls,
  onDialNumber,
  onOpenSmsThread,
  onUpsertContact,
  onDeleteContact,
}) => {
  const [dialInput, setDialInput] = useState('');
  const [selectedSim, setSelectedSim] = useState<SimSlot>(1);
  const [callFilter, setCallFilter] = useState<'all' | 'missed'>('all');
  const [contactName, setContactName] = useState('');
  const [contactNumber, setContactNumber] = useState('');
  const [contactSearch, setContactSearch] = useState('');
  const [addContactOpen, setAddContactOpen] = useState(false);

  const sim1Info = androidDevice?.simCards?.find((s) => s.slot === 1);
  const sim2Info = androidDevice?.simCards?.find((s) => s.slot === 2);
  const sim1Label = sim1Info?.carrierName ? `سیم ۱ (${sim1Info.carrierName})` : 'سیم ۱';
  const sim2Label = sim2Info?.carrierName ? `سیم ۲ (${sim2Info.carrierName})` : 'سیم ۲';

  const cleanDialTarget = useMemo(() => normalizeDialTarget(dialInput), [dialInput]);
  const dialIsUssd = useMemo(() => isUssdCode(cleanDialTarget), [cleanDialTarget]);

  const matchedContact = useMemo(() => {
    if (!cleanDialTarget || dialIsUssd) return undefined;
    return contacts.find((c) => samePhoneNumber(c.number, cleanDialTarget));
  }, [cleanDialTarget, dialIsUssd, contacts]);

  const filteredCalls = useMemo(() => {
    if (callFilter === 'missed') {
      return calls.filter((c) => c.status === 'missed' || c.status === 'rejected');
    }
    return calls;
  }, [calls, callFilter]);

  const filteredContacts = useMemo(() => {
    const q = normalizeDigits(contactSearch).trim().toLowerCase();
    if (!q) return contacts;
    return contacts.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.number.toLowerCase().includes(q)
    );
  }, [contacts, contactSearch]);

  const handleDialSubmit = () => {
    if (!cleanDialTarget) return;
    onDialNumber(cleanDialTarget, matchedContact?.name, selectedSim);
  };

  const handleAddContact = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanNum = normalizeDigits(contactNumber).replace(/[^\d+]/g, '');
    if (!contactName.trim() || !cleanNum) return;
    onUpsertContact({name: contactName.trim(), number: cleanNum});
    setContactName('');
    setContactNumber('');
    setAddContactOpen(false);
  };

  const renderSimSelector = (compact = false) => (
    <div className="grid grid-cols-2 gap-1 p-1 rounded-full bg-[#F2F2F7] dark:bg-[#1C1C1E]">
      <button
        type="button"
        onClick={() => setSelectedSim(1)}
        className={`rounded-full font-medium transition-all truncate px-2.5 ${
          compact ? 'min-h-[34px] text-[11px]' : 'min-h-[38px] text-xs'
        } ${
          selectedSim === 1
            ? 'bg-white dark:bg-[#2C2C2E] text-[#6D38FF] dark:text-[#9D7BFF] shadow-xs font-semibold'
            : 'text-zinc-600 dark:text-zinc-400'
        }`}
      >
        {sim1Label}
      </button>
      <button
        type="button"
        onClick={() => setSelectedSim(2)}
        className={`rounded-full font-medium transition-all truncate px-2.5 ${
          compact ? 'min-h-[34px] text-[11px]' : 'min-h-[38px] text-xs'
        } ${
          selectedSim === 2
            ? 'bg-white dark:bg-[#2C2C2E] text-[#34C759] shadow-xs font-semibold'
            : 'text-zinc-600 dark:text-zinc-400'
        }`}
      >
        {sim2Label}
      </button>
    </div>
  );

  if (mode === 'contacts') {
    return (
      <div className="grid grid-cols-1 lg:grid-cols-[360px_1fr] gap-6 items-start pb-24 md:pb-6">
        <div className="hidden lg:block space-y-4">
          <form
            onSubmit={handleAddContact}
            className="rounded-[26px] bg-white dark:bg-[#1C1C1E] border border-zinc-200/80 dark:border-zinc-800 p-6 space-y-4"
          >
            <div className="flex items-center gap-2">
              <UserPlus className="w-5 h-5 text-[#6D38FF]" />
              <h2 className="text-base font-bold text-zinc-900 dark:text-white">
                افزودن مخاطب
              </h2>
            </div>
            <p className="text-xs leading-relaxed text-zinc-500 dark:text-zinc-400">
              مخاطبان گوشی اندروید به‌صورت خودکار یا با زدن دکمه همگام‌سازی بارگذاری می‌شوند و می‌توانید مخاطب جدید هم اضافه کنید.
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
                className="w-full min-h-[44px] rounded-2xl border border-zinc-200 dark:border-zinc-700 bg-[#F2F2F7] dark:bg-zinc-900 px-3.5 text-base text-zinc-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#6D38FF]"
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
                className="w-full min-h-[44px] rounded-2xl border border-zinc-200 dark:border-zinc-700 bg-[#F2F2F7] dark:bg-zinc-900 px-3.5 text-base font-mono-tabular text-zinc-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#6D38FF]"
              />
            </div>
            <button
              type="submit"
              className="w-full min-h-[46px] rounded-full bg-[#6D38FF] hover:bg-[#5B2BE0] text-white text-xs font-medium inline-flex items-center justify-center gap-2"
            >
              <Plus className="w-4 h-4" />
              <span>ذخیره در مخاطبین</span>
            </button>
          </form>

          <div className="rounded-[26px] bg-white dark:bg-[#1C1C1E] border border-zinc-200/80 dark:border-zinc-800 p-5 space-y-3">
            <div className="text-xs font-semibold text-zinc-800 dark:text-zinc-200">
              سیم‌کارت پیش‌فرض برای تماس
            </div>
            {renderSimSelector(true)}
          </div>
        </div>

        <div className="bg-white dark:bg-black md:dark:bg-[#1C1C1E] md:rounded-[26px] md:border md:border-zinc-200/80 md:dark:border-zinc-800 overflow-hidden">
          <div className="px-4 md:px-6 pt-2 pb-3 md:py-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <h3 className="text-xl font-bold text-zinc-900 dark:text-white">
                  مخاطبین
                </h3>
                <span className="text-xs text-zinc-500 dark:text-zinc-400 tabular-nums">
                  {filteredContacts.length} نفر
                </span>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setAddContactOpen(true)}
                  className="lg:hidden min-h-[38px] px-3 rounded-full bg-[#F2F2F7] dark:bg-[#1C1C1E] text-[#6D38FF] text-xs font-medium inline-flex items-center gap-1"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>جدید</span>
                </button>
                {onSyncContacts && (
                  <button
                    type="button"
                    disabled={!androidOnline || syncingContacts}
                    onClick={onSyncContacts}
                    className="min-h-[38px] px-3.5 rounded-full bg-[#6D38FF]/10 hover:bg-[#6D38FF]/20 disabled:opacity-50 text-[#6D38FF] dark:text-[#9D7BFF] text-xs font-medium inline-flex items-center gap-1.5 transition-colors"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${syncingContacts ? 'animate-spin' : ''}`} />
                    <span>{syncingContacts ? 'دریافت...' : 'بارگذاری از اندروید'}</span>
                  </button>
                )}
              </div>
            </div>

            <div className="lg:hidden">{renderSimSelector(true)}</div>

            <div className="relative">
              <Search className="w-4 h-4 text-zinc-500 absolute right-4 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={contactSearch}
                onChange={(e) => setContactSearch(e.target.value)}
                placeholder="جستجوی نام یا شماره مخاطب"
                className="w-full min-h-[44px] rounded-full bg-[#F2F2F7] dark:bg-[#1C1C1E] pr-11 pl-4 text-base text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-[#6D38FF]/40"
              />
            </div>
          </div>

          {filteredContacts.length === 0 ? (
            <div className="p-10 text-center space-y-3">
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                {contacts.length === 0
                  ? 'هنوز مخاطبی بارگذاری نشده است. پس از اتصال گوشی اندروید، دکمه «بارگذاری از اندروید» را بزنید.'
                  : 'مخاطبی با این مشخصات پیدا نشد.'}
              </p>
              {contacts.length === 0 && onSyncContacts && (
                <button
                  type="button"
                  disabled={!androidOnline || syncingContacts}
                  onClick={onSyncContacts}
                  className="min-h-[44px] px-5 rounded-full bg-[#6D38FF] hover:bg-[#5B2BE0] disabled:opacity-50 text-white text-xs font-medium inline-flex items-center gap-1.5"
                >
                  <Smartphone className="w-4 h-4" />
                  <span>دریافت مخاطبین گوشی اندروید</span>
                </button>
              )}
            </div>
          ) : (
            <div className="max-h-[600px] overflow-y-auto">
              {filteredContacts.map((c) => {
                const initial = getAvatarInitial(c.name);
                const avatarBg = getAvatarColorClass(c.name);
                return (
                  <div
                    key={c.id}
                    className="px-4 md:px-6 py-3 flex items-center justify-between gap-3 hover:bg-zinc-50 dark:hover:bg-zinc-900/50"
                  >
                    <div className="flex items-center gap-3.5 min-w-0 flex-1">
                      <div
                        className={`w-11 h-11 rounded-full ${avatarBg} text-white flex items-center justify-center shrink-0 text-base font-semibold`}
                      >
                        {initial ? <span>{initial}</span> : <User className="w-5 h-5" />}
                      </div>
                      <div className="min-w-0 flex-1 border-b border-zinc-100 dark:border-zinc-900 pb-2.5">
                        <div className="text-[15px] font-semibold text-zinc-900 dark:text-white truncate">
                          {c.name}
                        </div>
                        <div className="flex items-center gap-2 mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
                          <span dir="ltr" className="font-mono-tabular">
                            {c.number}
                          </span>
                          {c.source === 'android' && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>اندروید</span>
                            </>
                          )}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => onDialNumber(c.number, c.name, selectedSim)}
                        className="min-h-[44px] min-w-[44px] rounded-full flex items-center justify-center text-[#34C759] hover:bg-[#34C759]/10"
                        aria-label="تماس"
                      >
                        <Phone className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onOpenSmsThread(c.number)}
                        className="min-h-[44px] min-w-[44px] rounded-full flex items-center justify-center text-[#6D38FF] hover:bg-[#6D38FF]/10"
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
                );
              })}
            </div>
          )}
        </div>

        {/* Mobile Add Contact Sheet */}
        {addContactOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
            <form
              onSubmit={handleAddContact}
              className="w-full max-w-md rounded-[26px] bg-white dark:bg-[#1C1C1E] border border-zinc-200/80 dark:border-zinc-800 p-6 space-y-4 shadow-2xl"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-base font-bold text-zinc-900 dark:text-white">
                  افزودن مخاطب جدید
                </h3>
                <button
                  type="button"
                  onClick={() => setAddContactOpen(false)}
                  className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full text-zinc-500"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <input
                type="text"
                required
                value={contactName}
                onChange={(e) => setContactName(e.target.value)}
                placeholder="نام و نام خانوادگی"
                className="w-full min-h-[44px] rounded-2xl border border-zinc-200 dark:border-zinc-700 bg-[#F2F2F7] dark:bg-zinc-900 px-3.5 text-base text-zinc-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#6D38FF]"
              />
              <input
                type="tel"
                dir="ltr"
                required
                value={contactNumber}
                onChange={(e) => setContactNumber(e.target.value)}
                placeholder="09123456789"
                className="w-full min-h-[44px] rounded-2xl border border-zinc-200 dark:border-zinc-700 bg-[#F2F2F7] dark:bg-zinc-900 px-3.5 text-base font-mono-tabular text-zinc-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#6D38FF]"
              />
              <button
                type="submit"
                className="w-full min-h-[46px] rounded-full bg-[#6D38FF] hover:bg-[#5B2BE0] text-white text-xs font-medium"
              >
                ذخیره مخاطب
              </button>
            </form>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[380px_1fr] gap-6 items-start pb-24 md:pb-6">
      {/* Authentic iPhone Circular Keypad with Dual SIM & USSD (*#) */}
      <div className="rounded-[28px] bg-white dark:bg-[#1C1C1E] md:border md:border-zinc-200/80 md:dark:border-zinc-800 px-4 py-4 md:p-6 space-y-4">
        {renderSimSelector()}

        <div className="text-center pb-1 min-h-[68px] flex flex-col justify-center">
          <input
            type="text"
            inputMode="tel"
            dir="ltr"
            value={dialInput}
            onChange={(e) => setDialInput(normalizeDialTarget(e.target.value))}
            placeholder="شماره یا کد *#"
            className="w-full text-center text-3xl font-normal font-mono-tabular tracking-wider bg-transparent text-zinc-900 dark:text-white placeholder:text-zinc-300 dark:placeholder:text-zinc-700 focus:outline-none"
          />
          <div className="mt-1 min-h-[18px] text-xs font-medium flex items-center justify-center gap-1.5">
            {dialIsUssd ? (
              <span className="text-[#34C759] inline-flex items-center gap-1">
                <Hash className="w-3.5 h-3.5" />
                <span>کد دستوری USSD روی سیم {selectedSim === 1 ? '۱' : '۲'}</span>
              </span>
            ) : matchedContact ? (
              <span className="text-[#6D38FF] dark:text-[#9D7BFF]">{matchedContact.name}</span>
            ) : null}
          </div>
        </div>

        <div dir="ltr" className="grid grid-cols-3 gap-y-3.5 gap-x-5 max-w-[260px] mx-auto justify-items-center">
          {DIAL_KEYS.map((k) => (
            <button
              key={k.digit}
              type="button"
              onClick={() => setDialInput((prev) => prev + k.digit)}
              className="w-[72px] h-[72px] rounded-full bg-[#F2F2F7] dark:bg-[#2C2C2E] hover:bg-zinc-200/80 dark:hover:bg-[#3A3A3C] active:scale-95 transition-all flex flex-col items-center justify-center"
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

        <div className="pt-1 grid grid-cols-3 gap-x-5 max-w-[260px] mx-auto items-center justify-items-center">
          <button
            type="button"
            disabled={!cleanDialTarget || dialIsUssd}
            onClick={() => {
              const clean = normalizeDigits(cleanDialTarget).replace(/[^\d+]/g, '');
              if (clean) onOpenSmsThread(clean);
            }}
            className="w-[56px] h-[56px] rounded-full text-[#6D38FF] hover:bg-[#6D38FF]/10 disabled:opacity-30 flex items-center justify-center transition-colors"
            aria-label="ارسال پیامک به این شماره"
          >
            <MessageCircle className="w-6 h-6" />
          </button>

          <button
            type="button"
            disabled={!cleanDialTarget}
            onClick={handleDialSubmit}
            className="w-[72px] h-[72px] rounded-full bg-[#34C759] hover:bg-[#2EB350] disabled:opacity-40 text-white flex flex-col items-center justify-center shadow-md active:scale-95 transition-all"
            aria-label={dialIsUssd ? 'اجرای کد دستوری' : 'تماس از اندروید'}
          >
            <Phone className="w-7 h-7" />
            <span className="text-[10px] font-bold mt-0.5 leading-none">
              سیم {selectedSim === 1 ? '۱' : '۲'}
            </span>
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

        {lastUssdResult && (
          <div
            className={`rounded-2xl border p-3.5 text-xs space-y-1.5 ${
              lastUssdResult.success
                ? 'border-[#34C759]/30 bg-[#34C759]/10 text-zinc-900 dark:text-zinc-100'
                : 'border-amber-500/30 bg-amber-500/10 text-zinc-900 dark:text-zinc-100'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-semibold">
                <span dir="ltr" className="font-mono-tabular text-[#6D38FF] dark:text-[#9D7BFF]">
                  {lastUssdResult.code}
                </span>
                <span className="text-zinc-500 dark:text-zinc-400">
                  · سیم {lastUssdResult.simSlot === 1 ? '۱' : '۲'}
                </span>
              </div>
              {onClearUssdResult && (
                <button
                  type="button"
                  onClick={onClearUssdResult}
                  className="p-1 rounded-full text-zinc-500 hover:bg-black/5 dark:hover:bg-white/10"
                  aria-label="بستن نتیجه کد دستوری"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
            <p className="leading-relaxed whitespace-pre-wrap">{lastUssdResult.message}</p>
          </div>
        )}
      </div>

      {/* iOS Recents Call History */}
      <div className="bg-white dark:bg-black md:dark:bg-[#1C1C1E] md:rounded-[26px] md:border md:border-zinc-200/80 md:dark:border-zinc-800 overflow-hidden">
        <div className="px-4 md:px-6 py-4 border-b border-zinc-100 dark:border-zinc-800 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <h2 className="text-xl font-bold text-zinc-900 dark:text-white">
              تماس‌های اخیر
            </h2>
            {filteredCalls.length > 0 && (
              <span className="text-xs text-zinc-500 dark:text-zinc-400 tabular-nums">
                ({filteredCalls.length})
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            {onSyncCalls && (
              <button
                type="button"
                disabled={!androidOnline || syncingCalls}
                onClick={onSyncCalls}
                className="min-h-[34px] px-3 rounded-full bg-[#6D38FF]/10 hover:bg-[#6D38FF]/20 disabled:opacity-45 text-[#6D38FF] dark:text-[#9D7BFF] text-xs font-medium inline-flex items-center gap-1.5 transition-colors"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${syncingCalls ? 'animate-spin' : ''}`} />
                <span>{syncingCalls ? 'دریافت...' : 'به‌روزرسانی'}</span>
              </button>
            )}

            <div className="flex items-center gap-1 p-0.5 rounded-full bg-[#F2F2F7] dark:bg-zinc-800">
              <button
                type="button"
                onClick={() => setCallFilter('all')}
                className={`px-3.5 py-1.5 rounded-full text-xs font-medium transition-all ${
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
                className={`px-3.5 py-1.5 rounded-full text-xs font-medium transition-all ${
                  callFilter === 'missed'
                    ? 'bg-white dark:bg-[#2C2C2E] text-[#FF3B30] shadow-xs'
                    : 'text-zinc-600 dark:text-zinc-400'
                }`}
              >
                بی‌پاسخ
              </button>
            </div>
          </div>
        </div>

        {filteredCalls.length === 0 ? (
          <div className="p-10 text-center space-y-3">
            <p className="text-sm font-medium text-zinc-800 dark:text-zinc-200">
              {callFilter === 'missed' ? 'تماس بی‌پاسخی ثبت نشده است' : 'تماس اخیری ثبت نشده است'}
            </p>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              پس از اتصال گوشی اندروید، تاریخچه تماس‌های اخیر به‌صورت خودکار بارگذاری می‌شود یا می‌توانید شماره یا کد دستوری (*#) بگیرید.
            </p>
            {onSyncCalls && (
              <button
                type="button"
                disabled={!androidOnline || syncingCalls}
                onClick={onSyncCalls}
                className="min-h-[42px] px-5 rounded-full bg-[#6D38FF] hover:bg-[#5B2BE0] disabled:opacity-50 text-white text-xs font-medium inline-flex items-center gap-1.5"
              >
                <RefreshCw className={`w-4 h-4 ${syncingCalls ? 'animate-spin' : ''}`} />
                <span>{syncingCalls ? 'در حال دریافت تماس‌ها...' : 'بارگذاری تماس‌های اخیر از اندروید'}</span>
              </button>
            )}
          </div>
        ) : (
          <div className="divide-y divide-zinc-100 dark:divide-zinc-900">
            {filteredCalls.map((call) => {
              const isMissed = call.status === 'missed' || call.status === 'rejected';
              const callIsUssd = isUssdCode(call.number);
              const contactMatch = !call.contactName && !callIsUssd
                ? contacts.find((c) => samePhoneNumber(c.number, call.number))
                : undefined;
              const displayName = call.contactName || contactMatch?.name;
              const displayTitle = displayName || call.number || 'شماره ناشناس';
              return (
                <div
                  key={call.id}
                  className="px-4 md:px-6 py-3.5 flex items-center justify-between gap-4 hover:bg-zinc-50/80 dark:hover:bg-zinc-800/40"
                >
                  <div className="flex items-center gap-3.5 min-w-0">
                    <div
                      className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 ${
                        isMissed
                          ? 'bg-[#FF3B30]/12 text-[#FF3B30]'
                          : callIsUssd
                            ? 'bg-amber-500/12 text-amber-600 dark:text-amber-400'
                            : call.direction === 'incoming'
                              ? 'bg-[#34C759]/12 text-[#248A3D] dark:text-[#34C759]'
                              : 'bg-[#6D38FF]/12 text-[#6D38FF] dark:text-[#9D7BFF]'
                      }`}
                    >
                      {isMissed ? (
                        <PhoneMissed className="w-4 h-4" />
                      ) : callIsUssd ? (
                        <Hash className="w-4 h-4" />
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
                        {displayTitle}
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-zinc-500 dark:text-zinc-400 tabular-nums">
                        {(callIsUssd || displayName) && call.number && (
                          <>
                            <span dir="ltr" className="font-mono-tabular">
                              {call.number}
                            </span>
                            <span aria-hidden="true">·</span>
                          </>
                        )}
                        <span>{formatPersianDateTime(call.startedAt)}</span>
                        {call.simSlot && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>سیم {call.simSlot === 1 ? '۱' : '۲'}</span>
                          </>
                        )}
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

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => onDialNumber(call.number, displayName, call.simSlot || selectedSim)}
                      className="min-h-[44px] min-w-[44px] rounded-full flex items-center justify-center text-[#34C759] hover:bg-[#34C759]/10"
                      aria-label="تماس مجدد"
                    >
                      <Phone className="w-4 h-4" />
                    </button>
                    {!callIsUssd && (
                      <button
                        type="button"
                        onClick={() => onOpenSmsThread(call.number)}
                        className="min-h-[44px] min-w-[44px] rounded-full flex items-center justify-center text-[#6D38FF] hover:bg-[#6D38FF]/10"
                        aria-label="ارسال پیامک"
                      >
                        <MessageCircle className="w-4 h-4" />
                      </button>
                    )}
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
