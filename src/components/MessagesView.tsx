import React, {useEffect, useMemo, useRef, useState} from 'react';
import {
  ArrowUp,
  ChevronLeft,
  ChevronRight,
  Phone,
  Search,
  SquarePen,
  User,
  X,
} from 'lucide-react';
import type {BridgeContact, SmsMessage} from '../types/bridge';
import {formatPersianDateTime, formatPersianTime, normalizeDigits} from '../utils/formatters';

interface MessagesViewProps {
  messages: SmsMessage[];
  contacts: BridgeContact[];
  initialSelectedNumber?: string | null;
  onClearInitialSelected?: () => void;
  onSendSms: (to: string, body: string, contactName?: string) => void;
  onMarkRead: (threadNumber: string) => void;
  onDialNumber: (number: string, contactName?: string) => void;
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
  initialSelectedNumber,
  onClearInitialSelected,
  onSendSms,
  onMarkRead,
  onDialNumber,
}) => {
  const [filter, setFilter] = useState<'all' | 'unread'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedNumber, setSelectedNumber] = useState<string | null>(initialSelectedNumber || null);
  const [replyText, setReplyText] = useState('');
  const [composeOpen, setComposeOpen] = useState(false);
  const [composeTo, setComposeTo] = useState('');
  const [composeBody, setComposeBody] = useState('');

  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (initialSelectedNumber) {
      setSelectedNumber(initialSelectedNumber);
      onClearInitialSelected?.();
    }
  }, [initialSelectedNumber, onClearInitialSelected]);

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
      const contactMatch = contacts.find((c) => c.number === threadNumber);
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
    const q = searchQuery.trim().toLowerCase();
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
    const found = threads.find((t) => t.threadNumber === selectedNumber);
    if (found) return found;
    const contactMatch = contacts.find((c) => c.number === selectedNumber);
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
    onSendSms(activeThread.threadNumber, replyText.trim(), activeThread.contactName);
    setReplyText('');
  };

  const handleComposeSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanedNumber = normalizeDigits(composeTo).replace(/[^\d+]/g, '');
    if (!cleanedNumber || !composeBody.trim()) return;
    const contact = contacts.find((c) => c.number === cleanedNumber);
    onSendSms(cleanedNumber, composeBody.trim(), contact?.name);
    setSelectedNumber(cleanedNumber);
    setComposeTo('');
    setComposeBody('');
    setComposeOpen(false);
  };

  const statusLabel = (msg: SmsMessage) => {
    if (msg.direction === 'incoming') return 'دریافتی';
    if (msg.status === 'queued') return 'در صف ارسال';
    if (msg.status === 'sent') return 'تحویل به اندروید';
    if (msg.status === 'failed') return 'ناموفق';
    return 'ارسال شده';
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[350px_1fr] bg-white dark:bg-[#1C1C1E] border border-zinc-200/80 dark:border-zinc-800 rounded-[22px] overflow-hidden min-h-[560px] lg:h-[calc(100vh-195px)] shadow-xs">
      {/* iOS Messages Thread List */}
      <div
        className={`flex flex-col border-l border-zinc-200/80 dark:border-zinc-800 ${
          selectedNumber ? 'hidden lg:flex' : 'flex'
        }`}
      >
        <div className="px-4 pt-4 pb-3 border-b border-zinc-200/70 dark:border-zinc-800 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-2xl font-bold tracking-tight text-zinc-900 dark:text-white">
              پیام‌ها
            </h2>
            <button
              type="button"
              onClick={() => setComposeOpen(true)}
              aria-label="پیامک جدید"
              className="min-h-[44px] min-w-[44px] rounded-full flex items-center justify-center text-[#007AFF] hover:bg-[#007AFF]/10 transition-colors"
            >
              <SquarePen className="w-5 h-5" />
            </button>
          </div>

          <div className="relative">
            <Search className="w-4 h-4 text-zinc-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="جستجو"
              className="w-full min-h-[38px] rounded-[11px] bg-zinc-100 dark:bg-zinc-800/90 pr-9 pl-3 text-sm text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-[#007AFF]"
            />
          </div>

          <div className="grid grid-cols-2 gap-1 p-0.5 rounded-[10px] bg-zinc-100 dark:bg-zinc-800/90">
            <button
              type="button"
              onClick={() => setFilter('all')}
              className={`min-h-[34px] rounded-[8px] text-xs font-medium transition-all ${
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
              className={`min-h-[34px] rounded-[8px] text-xs font-medium transition-all ${
                filter === 'unread'
                  ? 'bg-white dark:bg-[#2C2C2E] text-zinc-900 dark:text-white shadow-xs'
                  : 'text-zinc-600 dark:text-zinc-400'
              }`}
            >
              خوانده‌نشده
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-zinc-100 dark:divide-zinc-800/80">
          {filteredThreads.length === 0 ? (
            <div className="p-8 text-center space-y-3">
              <p className="text-sm font-semibold text-zinc-800 dark:text-zinc-200">
                صندوق پیام‌ها خالی است
              </p>
              <p className="text-xs leading-relaxed text-zinc-500 dark:text-zinc-400">
                پیامک‌های ورودی از گوشی اندروید در لحظه اینجا نمایش داده می‌شوند و می‌توانید مستقیم پاسخ دهید.
              </p>
              <button
                type="button"
                onClick={() => setComposeOpen(true)}
                className="min-h-[42px] px-4 rounded-xl bg-[#007AFF] text-white text-xs font-medium hover:bg-[#0066D6]"
              >
                نوشتن پیامک جدید
              </button>
            </div>
          ) : (
            filteredThreads.map((t) => {
              const isSelected = t.threadNumber === selectedNumber;
              return (
                <button
                  key={t.threadNumber}
                  type="button"
                  onClick={() => setSelectedNumber(t.threadNumber)}
                  className={`w-full text-right px-4 py-3 transition-colors flex items-center gap-3 min-h-[72px] ${
                    isSelected
                      ? 'bg-[#007AFF]/10 dark:bg-[#007AFF]/20'
                      : 'hover:bg-zinc-50 dark:hover:bg-zinc-800/40'
                  }`}
                >
                  <div className="w-2.5 shrink-0 flex items-center justify-center">
                    {t.unreadCount > 0 && (
                      <span className="w-2.5 h-2.5 rounded-full bg-[#007AFF]" aria-label="خوانده‌نشده" />
                    )}
                  </div>

                  <div className="w-11 h-11 rounded-full bg-zinc-200/80 dark:bg-zinc-700/80 text-zinc-600 dark:text-zinc-200 flex items-center justify-center shrink-0">
                    <User className="w-5 h-5" />
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-zinc-900 dark:text-white truncate">
                        {t.contactName || t.threadNumber}
                      </span>
                      <div className="flex items-center gap-1 text-[11px] text-zinc-400 tabular-nums shrink-0">
                        <span>{formatPersianTime(t.lastMessage.timestamp)}</span>
                        <ChevronLeft className="w-3.5 h-3.5 text-zinc-300 dark:text-zinc-600" />
                      </div>
                    </div>
                    <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400 truncate">
                      {t.lastMessage.direction === 'outgoing' ? 'شما: ' : ''}
                      {t.lastMessage.body}
                    </p>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </div>

      {/* iOS Messages Active Conversation */}
      <div
        className={`flex flex-col h-full ${
          selectedNumber ? 'flex' : 'hidden lg:flex'
        }`}
      >
        {activeThread ? (
          <>
            <div className="px-4 sm:px-6 py-3 border-b border-zinc-200/80 dark:border-zinc-800 bg-zinc-50/80 dark:bg-zinc-900/70 backdrop-blur-md flex items-center justify-between gap-4">
              <div className="flex items-center gap-2 min-w-0">
                <button
                  type="button"
                  onClick={() => setSelectedNumber(null)}
                  className="lg:hidden min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full text-[#007AFF] hover:bg-[#007AFF]/10"
                  aria-label="بازگشت"
                >
                  <ChevronRight className="w-6 h-6" />
                </button>

                <div className="w-9 h-9 rounded-full bg-zinc-200 dark:bg-zinc-700 text-zinc-600 dark:text-zinc-200 flex items-center justify-center shrink-0">
                  <User className="w-4 h-4" />
                </div>

                <div className="min-w-0">
                  <h3 className="text-sm font-semibold text-zinc-900 dark:text-white truncate">
                    {activeThread.contactName || activeThread.threadNumber}
                  </h3>
                  {activeThread.contactName && (
                    <div dir="ltr" className="text-[11px] font-mono-tabular text-zinc-500 dark:text-zinc-400">
                      {activeThread.threadNumber}
                    </div>
                  )}
                </div>
              </div>

              <button
                type="button"
                onClick={() => onDialNumber(activeThread.threadNumber, activeThread.contactName)}
                className="min-h-[40px] px-3.5 rounded-full bg-[#34C759]/12 text-[#248A3D] dark:text-[#34C759] text-xs font-medium hover:bg-[#34C759]/20 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <Phone className="w-3.5 h-3.5" />
                <span>تماس صوتی</span>
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-3 bg-white dark:bg-black">
              {activeThread.messages.length === 0 ? (
                <div className="h-full flex items-center justify-center text-xs text-zinc-500 dark:text-zinc-400">
                  پیامکی ثبت نشده است. اولین پیام را بنویسید.
                </div>
              ) : (
                activeThread.messages.map((m) => {
                  const isOut = m.direction === 'outgoing';
                  return (
                    <div
                      key={m.id}
                      className={`flex flex-col ${isOut ? 'items-start' : 'items-end'}`}
                    >
                      <div
                        className={`max-w-[82%] sm:max-w-[68%] rounded-[20px] px-4 py-2.5 text-sm leading-relaxed whitespace-pre-wrap ${
                          isOut
                            ? 'bg-[#007AFF] text-white rounded-br-[6px]'
                            : 'bg-[#E9E9EB] dark:bg-[#262629] text-zinc-900 dark:text-zinc-100 rounded-bl-[6px]'
                        }`}
                      >
                        {m.body}
                      </div>
                      <div className="mt-1 flex items-center gap-1.5 text-[11px] text-zinc-400 tabular-nums px-1.5">
                        <span>{formatPersianDateTime(m.timestamp)}</span>
                        <span aria-hidden="true">·</span>
                        <span>{statusLabel(m)}</span>
                      </div>
                    </div>
                  );
                })
              )}
              <div ref={bottomRef} />
            </div>

            {/* iOS Rounded Capsule Input Composer */}
            <form
              onSubmit={handleReplySubmit}
              className="p-3 sm:px-5 sm:py-3.5 border-t border-zinc-200/80 dark:border-zinc-800 bg-white dark:bg-[#1C1C1E]"
            >
              <div className="flex items-center gap-2 rounded-full border border-zinc-300 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-900 pr-4 pl-1.5 py-1">
                <input
                  type="text"
                  value={replyText}
                  onChange={(e) => setReplyText(e.target.value)}
                  placeholder="پیامک (از طریق سیم‌کارت اندروید)..."
                  className="flex-1 min-h-[38px] bg-transparent text-sm text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={!replyText.trim()}
                  aria-label="ارسال پیامک"
                  className="w-9 h-9 rounded-full bg-[#007AFF] hover:bg-[#0066D6] disabled:bg-zinc-300 dark:disabled:bg-zinc-700 text-white flex items-center justify-center transition-colors shrink-0"
                >
                  <ArrowUp className="w-4 h-4" />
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
              پیامک‌های گوشی اندروید به‌صورت لحظه‌ای در این بخش نمایش داده می‌شوند و از روی آیفون قابل پاسخ‌گویی هستند.
            </p>
            <button
              type="button"
              onClick={() => setComposeOpen(true)}
              className="mt-5 min-h-[44px] px-5 rounded-full bg-[#007AFF] hover:bg-[#0066D6] text-white text-xs font-medium inline-flex items-center gap-2"
            >
              <SquarePen className="w-4 h-4" />
              <span>نوشتن پیامک جدید</span>
            </button>
          </div>
        )}
      </div>

      {/* Compose New SMS Sheet */}
      {composeOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
          <div className="w-full max-w-md rounded-[24px] bg-white dark:bg-[#1C1C1E] border border-zinc-200/80 dark:border-zinc-800 p-6 shadow-2xl">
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
                  گیرنده
                </label>
                <input
                  type="tel"
                  dir="ltr"
                  required
                  placeholder="09123456789"
                  value={composeTo}
                  onChange={(e) => setComposeTo(e.target.value)}
                  className="w-full min-h-[44px] rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-900 px-3.5 text-sm font-mono-tabular text-zinc-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#007AFF]"
                />
                {contacts.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {contacts.slice(0, 5).map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => setComposeTo(c.number)}
                        className="px-2.5 py-1 rounded-lg bg-zinc-100 dark:bg-zinc-800 text-[11px] text-zinc-700 dark:text-zinc-200 hover:bg-zinc-200 dark:hover:bg-zinc-700"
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
                  className="w-full rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-900 p-3.5 text-sm text-zinc-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#007AFF]"
                />
              </div>
              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setComposeOpen(false)}
                  className="min-h-[44px] px-4 rounded-xl bg-zinc-100 dark:bg-zinc-800 text-xs font-medium text-zinc-700 dark:text-zinc-200"
                >
                  لغو
                </button>
                <button
                  type="submit"
                  className="min-h-[44px] px-5 rounded-xl bg-[#007AFF] hover:bg-[#0066D6] text-white text-xs font-medium"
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
