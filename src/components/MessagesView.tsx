import React, {useEffect, useMemo, useRef, useState} from 'react';
import {
  ArrowUp,
  Bell,
  Check,
  ChevronLeft,
  ChevronRight,
  CircleEllipsis,
  Copy,
  Phone,
  RefreshCw,
  Search,
  Smartphone,
  SquarePen,
  User,
  X,
} from 'lucide-react';
import type {BridgeContact, SimCardInfo, SimSlot, SmsMessage} from '../types/bridge';
import {
  formatCompactThreadTime,
  formatPersianTime,
  getAvatarColorClass,
  getAvatarInitial,
  normalizeDigits,
  samePhoneNumber,
} from '../utils/formatters';

interface MessagesViewProps {
  messages: SmsMessage[];
  contacts: BridgeContact[];
  androidSimCards?: SimCardInfo[];
  androidOnline?: boolean;
  syncingMessages?: boolean;
  hasMoreAndroidMessages?: boolean;
  initialSelectedNumber?: string | null;
  composeSignal?: number;
  notifPermission?: NotificationPermission | 'unsupported';
  onRequestNotificationPermission?: () => void;
  onClearInitialSelected?: () => void;
  onThreadOpenChange?: (isOpen: boolean) => void;
  onSendSms: (to: string, body: string, contactName?: string, simSlot?: SimSlot) => void;
  onMarkRead: (threadNumber: string) => void;
  onDialNumber: (number: string, contactName?: string, simSlot?: SimSlot) => void;
  onSyncMessages?: (loadMore?: boolean) => void;
}

function SimBadgeIcon({
  slot,
  size = 'sm',
  tinted = false,
}: {
  slot: SimSlot;
  size?: 'sm' | 'md';
  tinted?: boolean;
}) {
  const width = size === 'md' ? 16 : 11;
  const height = size === 'md' ? 19 : 13;
  const colorClass = tinted
    ? slot === 2
      ? 'text-[#34C759]'
      : 'text-[#8B6BFF]'
    : 'text-zinc-500 dark:text-zinc-400';

  return (
    <span className={`inline-flex items-center gap-0.5 shrink-0 ${colorClass}`} dir="ltr">
      <svg
        width={width}
        height={height}
        viewBox="0 0 14 17"
        fill="none"
        aria-hidden="true"
        className="shrink-0"
      >
        <path
          d="M4.5 1H11.5C12.6 1 13.5 1.9 13.5 3V14C13.5 15.1 12.6 16 11.5 16H2.5C1.4 16 0.5 15.1 0.5 14V5L4.5 1Z"
          fill="currentColor"
          fillOpacity={tinted ? 0.95 : 0.85}
        />
        <rect x="3" y="7" width="8" height="6" rx="1" fill="white" fillOpacity="0.22" />
      </svg>
      <span className={`${size === 'md' ? 'text-[13px] font-bold' : 'text-[11px] font-medium'} tabular-nums`}>
        {slot}
      </span>
    </span>
  );
}

interface ThreadSummary {
  threadNumber: string;
  contactName?: string;
  lastMessage: SmsMessage;
  unreadCount: number;
  messages: SmsMessage[];
}

export const MessagesView: React.FC<MessagesViewProps> = ({
  messages,
  contacts,
  androidSimCards,
  androidOnline = false,
  syncingMessages = false,
  hasMoreAndroidMessages = true,
  initialSelectedNumber,
  composeSignal = 0,
  notifPermission,
  onRequestNotificationPermission,
  onClearInitialSelected,
  onThreadOpenChange,
  onSendSms,
  onMarkRead,
  onDialNumber,
  onSyncMessages,
}) => {
  const [filter, setFilter] = useState<'all' | 'unread'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedNumber, setSelectedNumber] = useState<string | null>(initialSelectedNumber || null);
  const [selectedSim, setSelectedSim] = useState<SimSlot>(1);
  const [replyText, setReplyText] = useState('');
  const [composeOpen, setComposeOpen] = useState(false);
  const [composeTo, setComposeTo] = useState('');
  const [composeBody, setComposeBody] = useState('');
  const [threadMenuOpen, setThreadMenuOpen] = useState(false);
  const [copiedNumber, setCopiedNumber] = useState(false);

  const bottomRef = useRef<HTMLDivElement | null>(null);

  const sim1Info = androidSimCards?.find((s) => s.slot === 1);
  const sim2Info = androidSimCards?.find((s) => s.slot === 2);
  const sim1Short = sim1Info?.carrierName ? `سیم ۱ (${sim1Info.carrierName})` : 'سیم ۱';
  const sim2Short = sim2Info?.carrierName ? `سیم ۲ (${sim2Info.carrierName})` : 'سیم ۲';

  useEffect(() => {
    if (initialSelectedNumber) {
      setSelectedNumber(initialSelectedNumber);
      onClearInitialSelected?.();
    }
  }, [initialSelectedNumber, onClearInitialSelected]);

  useEffect(() => {
    if (composeSignal > 0) {
      setComposeOpen(true);
    }
  }, [composeSignal]);

  useEffect(() => {
    onThreadOpenChange?.(Boolean(selectedNumber));
    setThreadMenuOpen(false);
    setCopiedNumber(false);
  }, [selectedNumber, onThreadOpenChange]);

  const threads = useMemo<ThreadSummary[]>(() => {
    const map = new Map<string, SmsMessage[]>();
    for (const msg of messages) {
      const list = map.get(msg.threadNumber) || [];
      list.push(msg);
      map.set(msg.threadNumber, list);
    }

    const result: ThreadSummary[] = [];
    for (const [threadNumber, list] of map.entries()) {
      const sorted = [...list].sort(
        (a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime()
      );
      const lastMessage = sorted[sorted.length - 1];
      const contactMatch = contacts.find((c) => samePhoneNumber(c.number, threadNumber));
      const contactName =
        contactMatch?.name ||
        [...sorted].reverse().find((m) => m.contactName)?.contactName;
      const unreadCount = sorted.filter((m) => m.direction === 'incoming' && !m.read).length;
      result.push({
        threadNumber,
        contactName,
        lastMessage,
        unreadCount,
        messages: sorted,
      });
    }

    return result.sort(
      (a, b) =>
        new Date(b.lastMessage.timestamp).getTime() - new Date(a.lastMessage.timestamp).getTime()
    );
  }, [messages, contacts]);

  const filteredThreads = useMemo(() => {
    const q = normalizeDigits(searchQuery).trim().toLowerCase();
    return threads.filter((t) => {
      if (filter === 'unread' && t.unreadCount === 0) return false;
      if (!q) return true;
      return (
        t.threadNumber.toLowerCase().includes(q) ||
        (t.contactName && t.contactName.toLowerCase().includes(q)) ||
        t.lastMessage.body.toLowerCase().includes(q)
      );
    });
  }, [threads, filter, searchQuery]);

  const activeThread = useMemo(() => {
    if (!selectedNumber) return null;
    const found =
      threads.find((t) => t.threadNumber === selectedNumber) ||
      threads.find((t) => samePhoneNumber(t.threadNumber, selectedNumber));
    if (found) return found;
    const contactMatch = contacts.find((c) => samePhoneNumber(c.number, selectedNumber));
    return {
      threadNumber: selectedNumber,
      contactName: contactMatch?.name,
      lastMessage: {
        id: 'empty',
        threadNumber: selectedNumber,
        body: '',
        direction: 'outgoing' as const,
        status: 'sent' as const,
        timestamp: new Date().toISOString(),
        read: true,
      },
      unreadCount: 0,
      messages: [],
    };
  }, [selectedNumber, threads, contacts]);

  useEffect(() => {
    if (activeThread && activeThread.unreadCount > 0) {
      onMarkRead(activeThread.threadNumber);
    }
  }, [activeThread, onMarkRead]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({behavior: 'smooth'});
  }, [activeThread?.messages.length]);

  const handleReplySubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeThread || !replyText.trim()) return;
    onSendSms(activeThread.threadNumber, replyText.trim(), activeThread.contactName, selectedSim);
    setReplyText('');
  };

  const handleComposeSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanedNumber = normalizeDigits(composeTo).replace(/[^\d+]/g, '');
    if (!cleanedNumber || !composeBody.trim()) return;
    const contact = contacts.find((c) => samePhoneNumber(c.number, cleanedNumber));
    onSendSms(cleanedNumber, composeBody.trim(), contact?.name, selectedSim);
    setSelectedNumber(cleanedNumber);
    setComposeTo('');
    setComposeBody('');
    setComposeOpen(false);
  };

  const outgoingStatusText = (msg: SmsMessage) => {
    if (msg.status === 'queued') return 'در صف ارسال';
    if (msg.status === 'failed') return 'ناموفق';
    return 'ارسال شد';
  };

  const handleCopyThreadNumber = async (num: string) => {
    try {
      await navigator.clipboard.writeText(num);
      setCopiedNumber(true);
      setTimeout(() => setCopiedNumber(false), 1800);
    } catch {
      // Ignore clipboard failures
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[380px_1fr] bg-white dark:bg-black md:border md:border-zinc-200/80 md:dark:border-zinc-800 md:rounded-[26px] overflow-hidden min-h-[calc(100vh-145px)] lg:h-[calc(100vh-175px)]">
      {/* iOS 26 Messages Thread List */}
      <div
        className={`flex flex-col md:border-l md:border-zinc-200/80 md:dark:border-zinc-800 bg-white dark:bg-black ${
          selectedNumber ? 'hidden lg:flex' : 'flex'
        }`}
      >
        <div className="px-4 pt-2 pb-3 space-y-2.5 bg-white dark:bg-black">
          <div className="hidden md:flex items-center justify-between gap-2 pt-2">
            <h2 className="text-2xl font-bold tracking-tight text-zinc-900 dark:text-white">
              پیام‌ها
            </h2>
            <div className="flex items-center gap-1">
              {onSyncMessages && (
                <button
                  type="button"
                  disabled={!androidOnline || syncingMessages}
                  onClick={() => onSyncMessages(false)}
                  aria-label="بارگذاری پیام‌ها از اندروید"
                  title="بارگذاری پیام‌ها از اندروید"
                  className="min-h-[40px] min-w-[40px] rounded-full flex items-center justify-center text-[#6D38FF] hover:bg-[#6D38FF]/10 disabled:opacity-40 transition-colors"
                >
                  <RefreshCw className={`w-4 h-4 ${syncingMessages ? 'animate-spin' : ''}`} />
                </button>
              )}
              <button
                type="button"
                onClick={() => setComposeOpen(true)}
                aria-label="پیامک جدید"
                className="min-h-[40px] min-w-[40px] rounded-full flex items-center justify-center text-[#6D38FF] hover:bg-[#6D38FF]/10 transition-colors"
              >
                <SquarePen className="w-5 h-5" />
              </button>
            </div>
          </div>

          {/* Capsule Search Input matching screenshot */}
          <div className="relative">
            <Search className="w-4 h-4 text-zinc-500 absolute right-4 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="جستجو"
              className="w-full min-h-[44px] rounded-full bg-[#F2F2F7] dark:bg-[#1C1C1E] pr-11 pl-4 text-base text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-[#6D38FF]/40"
            />
          </div>

          {/* Clean filter tabs */}
          <div className="flex items-center justify-between gap-2 pt-0.5">
            <div className="inline-flex items-center gap-1 p-0.5 rounded-full bg-[#F2F2F7] dark:bg-[#1C1C1E]">
              <button
                type="button"
                onClick={() => setFilter('all')}
                className={`min-h-[32px] px-3.5 rounded-full text-xs font-medium transition-all whitespace-nowrap ${
                  filter === 'all'
                    ? 'bg-white dark:bg-[#2C2C2E] text-zinc-900 dark:text-white shadow-xs'
                    : 'text-zinc-600 dark:text-zinc-400'
                }`}
              >
                همه پیام‌ها
              </button>
              <button
                type="button"
                onClick={() => setFilter('unread')}
                className={`min-h-[32px] px-3.5 rounded-full text-xs font-medium transition-all whitespace-nowrap ${
                  filter === 'unread'
                    ? 'bg-white dark:bg-[#2C2C2E] text-[#6D38FF] dark:text-[#9D7BFF] shadow-xs'
                    : 'text-zinc-600 dark:text-zinc-400'
                }`}
              >
                خوانده‌نشده
              </button>
            </div>

            <div className="flex items-center gap-1.5">
              {notifPermission === 'default' && onRequestNotificationPermission && (
                <button
                  type="button"
                  onClick={onRequestNotificationPermission}
                  className="text-xs font-medium text-[#6D38FF] dark:text-[#9D7BFF] inline-flex items-center gap-1 py-1 px-2.5 rounded-full bg-[#6D38FF]/10 hover:bg-[#6D38FF]/15 whitespace-nowrap"
                >
                  <Bell className="w-3.5 h-3.5" />
                  <span>اعلان پیام</span>
                </button>
              )}

              {onSyncMessages && (
                <button
                  type="button"
                  disabled={!androidOnline || syncingMessages}
                  onClick={() => onSyncMessages(false)}
                  className="text-xs font-medium text-[#6D38FF] dark:text-[#9D7BFF] disabled:opacity-40 inline-flex items-center gap-1 py-1 px-2 rounded-lg hover:bg-[#6D38FF]/10 whitespace-nowrap"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${syncingMessages ? 'animate-spin' : ''}`} />
                  <span>بارگذاری</span>
                </button>
              )}
            </div>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto pb-24 md:pb-4">
          {filteredThreads.length === 0 ? (
            <div className="p-8 text-center space-y-3">
              <p className="text-sm font-semibold text-zinc-800 dark:text-zinc-200">
                صندوق پیام‌ها خالی است
              </p>
              <p className="text-xs leading-relaxed text-zinc-500 dark:text-zinc-400">
                پیامک‌های گوشی اندروید پس از اتصال همگام می‌شوند یا با دکمه زیر می‌توانید پیام‌ها را بارگذاری کنید.
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                {onSyncMessages && (
                  <button
                    type="button"
                    disabled={!androidOnline || syncingMessages}
                    onClick={() => onSyncMessages(false)}
                    className="min-h-[44px] px-4 rounded-full bg-[#F2F2F7] dark:bg-[#1C1C1E] text-zinc-900 dark:text-zinc-100 disabled:opacity-50 text-xs font-medium hover:bg-zinc-200 dark:hover:bg-zinc-800 inline-flex items-center gap-1.5"
                  >
                    <Smartphone className="w-4 h-4 text-[#6D38FF]" />
                    <span>{syncingMessages ? 'در حال دریافت...' : 'بارگذاری از اندروید'}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setComposeOpen(true)}
                  className="min-h-[44px] px-5 rounded-full bg-[#6D38FF] text-white text-xs font-medium hover:bg-[#5B2BE0]"
                >
                  نوشتن پیامک جدید
                </button>
              </div>
            </div>
          ) : (
            <>
              {filteredThreads.map((t) => {
                const isSelected = t.threadNumber === selectedNumber;
                const displayLabel = t.contactName || t.threadNumber;
                const initial = getAvatarInitial(displayLabel);
                const avatarBg = getAvatarColorClass(displayLabel);

                return (
                  <button
                    key={t.threadNumber}
                    type="button"
                    onClick={() => setSelectedNumber(t.threadNumber)}
                    className={`w-full text-right px-4 py-3 transition-colors flex items-start gap-3.5 min-h-[78px] ${
                      isSelected
                        ? 'bg-[#6D38FF]/10 dark:bg-[#6D38FF]/20'
                        : 'hover:bg-zinc-50 dark:hover:bg-zinc-900/60 active:bg-zinc-100 dark:active:bg-zinc-900'
                    }`}
                  >
                    {/* Colorful Circular Letter Avatar */}
                    <div
                      className={`w-12 h-12 rounded-full ${avatarBg} text-white flex items-center justify-center shrink-0 text-lg font-semibold mt-0.5`}
                    >
                      {initial ? (
                        <span>{initial}</span>
                      ) : (
                        <User className="w-5 h-5" />
                      )}
                    </div>

                    <div className="min-w-0 flex-1 pb-3 border-b border-zinc-100 dark:border-zinc-900">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[15px] font-bold text-zinc-900 dark:text-white truncate">
                          {displayLabel}
                        </span>
                        <div className="flex items-center gap-1 text-xs text-zinc-400 tabular-nums shrink-0">
                          <span>{formatPersianTime(t.lastMessage.timestamp)}</span>
                          <ChevronLeft className="w-4 h-4 text-zinc-300 dark:text-zinc-600" />
                        </div>
                      </div>

                      <div className="mt-1 flex items-center justify-between gap-2">
                        <p className="text-[13px] text-zinc-500 dark:text-zinc-400 line-clamp-2 leading-snug">
                          {t.lastMessage.direction === 'outgoing' ? 'شما: ' : ''}
                          {t.lastMessage.body}
                        </p>
                        {t.unreadCount > 0 && (
                          <span
                            className="w-2.5 h-2.5 rounded-full bg-[#6D38FF] shrink-0"
                            aria-label="خوانده‌نشده"
                          />
                        )}
                      </div>
                    </div>
                  </button>
                );
              })}

              {onSyncMessages && hasMoreAndroidMessages && (
                <div className="p-4 text-center">
                  <button
                    type="button"
                    disabled={!androidOnline || syncingMessages}
                    onClick={() => onSyncMessages(true)}
                    className="w-full min-h-[44px] rounded-full bg-[#F2F2F7] dark:bg-[#1C1C1E] hover:bg-zinc-200/70 dark:hover:bg-zinc-800 disabled:opacity-50 text-xs font-medium text-[#6D38FF] dark:text-[#9D7BFF] inline-flex items-center justify-center gap-1.5"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${syncingMessages ? 'animate-spin' : ''}`} />
                    <span>
                      {syncingMessages ? 'در حال بارگذاری...' : 'بارگذاری پیام‌های قدیمی‌تر'}
                    </span>
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      </div>

      {/* iOS 26 Messages Active Conversation (Matched to Dark/Light Liquid Glass Screenshot) */}
      <div
        className={`relative flex flex-col bg-white dark:bg-black overflow-hidden ${
          selectedNumber ? 'flex h-[100dvh] lg:h-full' : 'hidden lg:flex h-full'
        }`}
      >
        {activeThread ? (
          <>
            {/* Floating Frosted Glass Header */}
            <div className="absolute top-0 inset-x-0 z-20 px-3.5 sm:px-5 pt-3 pb-5 bg-gradient-to-b from-white/95 via-white/80 to-transparent dark:from-black/95 dark:via-black/75 dark:to-transparent backdrop-blur-[10px] pointer-events-none">
              <div className="flex items-center justify-between gap-2">
                {/* Circular Frosted Back Button */}
                <button
                  type="button"
                  onClick={() => setSelectedNumber(null)}
                  className="pointer-events-auto lg:invisible w-11 h-11 rounded-full bg-[#F2F2F7]/85 dark:bg-white/[0.12] backdrop-blur-2xl border border-black/[0.06] dark:border-white/[0.12] shadow-[0_6px_20px_rgba(0,0,0,0.12)] flex items-center justify-center text-zinc-900 dark:text-white active:scale-95 transition-transform shrink-0"
                  aria-label="بازگشت به پیام‌ها"
                >
                  <ChevronRight className="w-5 h-5" />
                </button>

                {/* Centered Contact Title */}
                <button
                  type="button"
                  onClick={() => setThreadMenuOpen((v) => !v)}
                  className="pointer-events-auto min-w-0 px-2 py-1 rounded-full text-center hover:bg-black/5 dark:hover:bg-white/5 transition-colors"
                >
                  <h3 className="text-base font-bold text-zinc-900 dark:text-white truncate max-w-[200px] sm:max-w-[300px]">
                    {activeThread.contactName || activeThread.threadNumber}
                  </h3>
                </button>

                {/* Twin Frosted Action Capsule (Call + More) */}
                <div className="pointer-events-auto relative h-11 px-1.5 rounded-full bg-[#F2F2F7]/85 dark:bg-white/[0.12] backdrop-blur-2xl border border-black/[0.06] dark:border-white/[0.12] shadow-[0_6px_20px_rgba(0,0,0,0.12)] flex items-center gap-0.5 shrink-0">
                  <button
                    type="button"
                    onClick={() =>
                      onDialNumber(activeThread.threadNumber, activeThread.contactName, selectedSim)
                    }
                    aria-label={`تماس با سیم ${selectedSim === 1 ? '۱' : '۲'}`}
                    className="w-9 h-9 rounded-full flex items-center justify-center text-[#6D38FF] dark:text-[#9D7BFF] hover:bg-black/5 dark:hover:bg-white/10 active:scale-95 transition-all"
                  >
                    <Phone className="w-[18px] h-[18px]" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setThreadMenuOpen((v) => !v)}
                    aria-label="گزینه‌های گفتگو"
                    className="w-9 h-9 rounded-full flex items-center justify-center text-[#6D38FF] dark:text-[#9D7BFF] hover:bg-black/5 dark:hover:bg-white/10 active:scale-95 transition-all"
                  >
                    <CircleEllipsis className="w-[19px] h-[19px]" />
                  </button>

                  {threadMenuOpen && (
                    <div className="absolute left-0 top-13 w-56 rounded-2xl bg-white/95 dark:bg-[#1C1C1E]/95 backdrop-blur-2xl border border-zinc-200/80 dark:border-zinc-800 shadow-2xl p-1.5 text-right z-30">
                      <div className="px-3 py-2 border-b border-zinc-100 dark:border-zinc-800/80">
                        <div className="text-[11px] text-zinc-500 dark:text-zinc-400">شماره مخاطب</div>
                        <div className="mt-0.5 flex items-center justify-between gap-2">
                          <span dir="ltr" className="text-xs font-mono-tabular text-zinc-900 dark:text-zinc-100">
                            {activeThread.threadNumber}
                          </span>
                          <button
                            type="button"
                            onClick={() => void handleCopyThreadNumber(activeThread.threadNumber)}
                            className="p-1.5 rounded-lg text-[#6D38FF] dark:text-[#9D7BFF] hover:bg-[#6D38FF]/10"
                            aria-label="کپی شماره"
                          >
                            {copiedNumber ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                          </button>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => {
                          setSelectedSim(1);
                          setThreadMenuOpen(false);
                          onDialNumber(activeThread.threadNumber, activeThread.contactName, 1);
                        }}
                        className="w-full px-3 py-2.5 rounded-xl text-xs font-medium text-zinc-800 dark:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-white/10 flex items-center justify-between"
                      >
                        <span>تماس با {sim1Short}</span>
                        <Phone className="w-3.5 h-3.5 text-[#6D38FF]" />
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setSelectedSim(2);
                          setThreadMenuOpen(false);
                          onDialNumber(activeThread.threadNumber, activeThread.contactName, 2);
                        }}
                        className="w-full px-3 py-2.5 rounded-xl text-xs font-medium text-zinc-800 dark:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-white/10 flex items-center justify-between"
                      >
                        <span>تماس با {sim2Short}</span>
                        <Phone className="w-3.5 h-3.5 text-[#34C759]" />
                      </button>

                      {onSyncMessages && (
                        <button
                          type="button"
                          disabled={!androidOnline || syncingMessages}
                          onClick={() => {
                            setThreadMenuOpen(false);
                            onSyncMessages(false);
                          }}
                          className="w-full px-3 py-2.5 rounded-xl text-xs font-medium text-zinc-800 dark:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-white/10 disabled:opacity-40 flex items-center justify-between"
                        >
                          <span>به‌روزرسانی پیام‌ها</span>
                          <RefreshCw className={`w-3.5 h-3.5 text-[#6D38FF] ${syncingMessages ? 'animate-spin' : ''}`} />
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Thread Bubbles Canvas */}
            <div
              onClick={() => {
                if (threadMenuOpen) setThreadMenuOpen(false);
              }}
              className="flex-1 overflow-y-auto px-3.5 sm:px-6 pt-20 pb-4 space-y-3 bg-white dark:bg-black"
            >
              {activeThread.messages.length === 0 ? (
                <div className="h-full flex items-center justify-center text-xs text-zinc-500 dark:text-zinc-400">
                  پیامکی ثبت نشده است. اولین پیام را بنویسید.
                </div>
              ) : (
                activeThread.messages.map((m) => {
                  const isOut = m.direction === 'outgoing';
                  const simSlot: SimSlot = m.simSlot === 2 ? 2 : 1;
                  return (
                    <div
                      key={m.id}
                      className={`flex flex-col ${isOut ? 'items-start' : 'items-end'}`}
                    >
                      <div
                        className={`max-w-[82%] sm:max-w-[66%] rounded-[22px] px-4 py-2 text-[15px] leading-relaxed whitespace-pre-wrap ${
                          isOut
                            ? 'bg-[#6D38FF] text-white'
                            : 'bg-[#E9E9EB] dark:bg-[#1C1C1E] text-zinc-900 dark:text-white'
                        }`}
                      >
                        {m.body}
                      </div>
                      <div className="mt-1 flex items-center gap-1.5 text-[11px] text-zinc-500 dark:text-zinc-400 tabular-nums px-1">
                        <SimBadgeIcon slot={simSlot} />
                        <span>{formatCompactThreadTime(m.timestamp)}</span>
                        {isOut && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>{outgoingStatusText(m)}</span>
                          </>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
              <div ref={bottomRef} />
            </div>

            {/* Single-Row iOS Bottom Composer matching screenshot */}
            <form
              onSubmit={handleReplySubmit}
              className="px-3 sm:px-5 pt-2 pb-3 bg-white/95 dark:bg-black/95 backdrop-blur-xl pb-safe"
            >
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => setSelectedSim((s) => (s === 1 ? 2 : 1))}
                  title={`تغییر سیم‌کارت ارسال (فعلی: ${selectedSim === 1 ? sim1Short : sim2Short})`}
                  aria-label={`ارسال با ${selectedSim === 1 ? sim1Short : sim2Short} — لمس برای تغییر`}
                  className="min-w-[42px] h-10 px-2 rounded-full hover:bg-zinc-100 dark:hover:bg-white/10 active:scale-95 transition-all flex items-center justify-center shrink-0"
                >
                  <SimBadgeIcon slot={selectedSim} size="md" tinted />
                </button>

                <div className="flex-1 min-h-[44px] rounded-full border border-black/[0.06] dark:border-white/[0.08] bg-[#F2F2F7] dark:bg-[#1C1C1E] px-4 flex items-center">
                  <input
                    type="text"
                    value={replyText}
                    onChange={(e) => setReplyText(e.target.value)}
                    placeholder="پیام متنی..."
                    className="w-full min-h-[38px] bg-transparent text-base text-zinc-900 dark:text-white placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none"
                  />
                </div>

                <button
                  type="submit"
                  disabled={!replyText.trim()}
                  aria-label="ارسال پیامک"
                  className="w-10 h-10 rounded-full bg-[#6D38FF] hover:bg-[#5B2BE0] disabled:bg-[#6D38FF]/45 dark:disabled:bg-[#6D38FF]/35 text-white flex items-center justify-center transition-all active:scale-95 shrink-0"
                >
                  <ArrowUp className="w-5 h-5" />
                </button>
              </div>
            </form>
          </>
        ) : (
          <div className="flex-1 flex flex-col items-center justify-center p-8 text-center bg-zinc-50/40 dark:bg-black/40">
            <h3 className="text-base font-semibold text-zinc-900 dark:text-white">
              یک گفتگو را انتخاب کنید
            </h3>
            <p className="mt-2 max-w-sm text-xs leading-relaxed text-zinc-500 dark:text-zinc-400">
              پیامک‌های گوشی اندروید به‌صورت لحظه‌ای در این بخش نمایش داده می‌شوند و از روی آیفون با سیم‌کارت ۱ یا ۲ قابل پاسخ‌گویی هستند.
            </p>
            <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
              {onSyncMessages && (
                <button
                  type="button"
                  disabled={!androidOnline || syncingMessages}
                  onClick={() => onSyncMessages(false)}
                  className="min-h-[44px] px-4 rounded-full bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-800 dark:text-zinc-100 disabled:opacity-50 text-xs font-medium inline-flex items-center gap-2"
                >
                  <RefreshCw className={`w-4 h-4 text-[#6D38FF] ${syncingMessages ? 'animate-spin' : ''}`} />
                  <span>بارگذاری پیام‌ها از اندروید</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setComposeOpen(true)}
                className="min-h-[44px] px-5 rounded-full bg-[#6D38FF] hover:bg-[#5B2BE0] text-white text-xs font-medium inline-flex items-center gap-2"
              >
                <SquarePen className="w-4 h-4" />
                <span>نوشتن پیامک جدید</span>
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Compose New SMS Sheet */}
      {composeOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
          <div className="w-full max-w-md rounded-[26px] bg-white dark:bg-[#1C1C1E] border border-zinc-200/80 dark:border-zinc-800 p-6 shadow-2xl">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-bold text-zinc-900 dark:text-white">
                پیامک جدید
              </h3>
              <button
                type="button"
                onClick={() => setComposeOpen(false)}
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleComposeSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-zinc-500 dark:text-zinc-400 mb-1.5">
                  ارسال از طریق
                </label>
                <div className="grid grid-cols-2 gap-1 p-1 rounded-full bg-[#F2F2F7] dark:bg-zinc-800">
                  <button
                    type="button"
                    onClick={() => setSelectedSim(1)}
                    className={`min-h-[36px] rounded-full text-xs font-medium transition-colors ${
                      selectedSim === 1
                        ? 'bg-white dark:bg-[#2C2C2E] text-[#6D38FF] shadow-xs'
                        : 'text-zinc-500 dark:text-zinc-400'
                    }`}
                  >
                    {sim1Short}
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedSim(2)}
                    className={`min-h-[36px] rounded-full text-xs font-medium transition-colors ${
                      selectedSim === 2
                        ? 'bg-white dark:bg-[#2C2C2E] text-[#34C759] shadow-xs'
                        : 'text-zinc-500 dark:text-zinc-400'
                    }`}
                  >
                    {sim2Short}
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-zinc-500 dark:text-zinc-400 mb-1.5">
                  گیرنده
                </label>
                <input
                  type="tel"
                  dir="ltr"
                  required
                  placeholder="09123456789"
                  value={composeTo}
                  onChange={(e) => setComposeTo(e.target.value)}
                  className="w-full min-h-[44px] rounded-2xl border border-zinc-200 dark:border-zinc-700 bg-[#F2F2F7] dark:bg-zinc-900 px-3.5 text-base font-mono-tabular text-zinc-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#6D38FF]"
                />
                {contacts.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {contacts.slice(0, 6).map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => setComposeTo(c.number)}
                        className="px-2.5 py-1 rounded-full bg-[#F2F2F7] dark:bg-zinc-800 text-[11px] text-zinc-700 dark:text-zinc-200 hover:bg-zinc-200 dark:hover:bg-zinc-700"
                      >
                        {c.name}
                      </button>
                    ))}
                  </div>
                )}
              </div>
              <div>
                <label className="block text-xs font-medium text-zinc-500 dark:text-zinc-400 mb-1.5">
                  متن پیامک
                </label>
                <textarea
                  rows={4}
                  required
                  value={composeBody}
                  onChange={(e) => setComposeBody(e.target.value)}
                  placeholder="متن پیام..."
                  className="w-full rounded-2xl border border-zinc-200 dark:border-zinc-700 bg-[#F2F2F7] dark:bg-zinc-900 p-3.5 text-base text-zinc-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#6D38FF]"
                />
              </div>
              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setComposeOpen(false)}
                  className="min-h-[44px] px-4 rounded-full bg-[#F2F2F7] dark:bg-zinc-800 text-xs font-medium text-zinc-700 dark:text-zinc-200"
                >
                  لغو
                </button>
                <button
                  type="submit"
                  className="min-h-[44px] px-5 rounded-full bg-[#6D38FF] hover:bg-[#5B2BE0] text-white text-xs font-medium"
                >
                  ارسال پیامک
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
