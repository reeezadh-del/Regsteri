import React, {useEffect, useMemo, useRef, useState} from 'react';
import {
  ArrowRight,
  MessageSquarePlus,
  Phone,
  Search,
  Send,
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
    if (msg.status === 'queued') return 'در صف ارسال روی اندروید';
    if (msg.status === 'sent') return 'ارسال شده از سیم‌کارت';
    if (msg.status === 'failed') return 'خطا در ارسال';
    return 'ارسال شده';
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[340px_1fr] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden min-h-[560px] lg:h-[calc(100vh-195px)]">
      {/* Thread List Pane */}
      <div
        className={`flex flex-col border-l border-slate-200 dark:border-slate-800 ${
          selectedNumber ? 'hidden lg:flex' : 'flex'
        }`}
      >
        <div className="p-4 border-b border-slate-100 dark:border-slate-800 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
              صندوق پیامک‌ها
            </h2>
            <button
              type="button"
              onClick={() => setComposeOpen(true)}
              className="min-h-[40px] px-3 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <MessageSquarePlus className="w-4 h-4" />
              <span>پیامک جدید</span>
            </button>
          </div>

          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="جستجوی شماره، نام یا متن پیام..."
              className="w-full min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 pr-9 pl-3 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>

          <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800">
            <button
              type="button"
              onClick={() => setFilter('all')}
              className={`min-h-[36px] rounded-lg text-xs font-medium transition-colors ${
                filter === 'all'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              همه گفتگوها
            </button>
            <button
              type="button"
              onClick={() => setFilter('unread')}
              className={`min-h-[36px] rounded-lg text-xs font-medium transition-colors ${
                filter === 'unread'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              خوانده‌نشده
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
          {filteredThreads.length === 0 ? (
            <div className="p-8 text-center space-y-3">
              <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
                هنوز پیامکی منتقل نشده است
              </p>
              <p className="text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                با اتصال گوشی اندروید، پیامک‌های دریافتی بلافاصله اینجا ظاهر می‌شوند یا می‌توانید همین حالا پیامک جدیدی از آیفون ارسال کنید.
              </p>
              <button
                type="button"
                onClick={() => setComposeOpen(true)}
                className="min-h-[40px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                ارسال اولین پیامک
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
                  className={`w-full text-right px-4 py-3.5 transition-colors flex items-start justify-between gap-3 min-h-[68px] ${
                    isSelected
                      ? 'bg-blue-50/70 dark:bg-blue-950/30'
                      : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {t.contactName || t.threadNumber}
                      </span>
                      {t.unreadCount > 0 && (
                        <span className="text-[11px] font-semibold text-blue-600 dark:text-blue-400 tabular-nums">
                          {t.unreadCount} جدید
                        </span>
                      )}
                    </div>
                    <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 truncate">
                      {t.lastMessage.direction === 'outgoing' ? 'شما: ' : ''}
                      {t.lastMessage.body}
                    </p>
                  </div>
                  <span className="text-[11px] text-slate-400 tabular-nums whitespace-nowrap shrink-0">
                    {formatPersianTime(t.lastMessage.timestamp)}
                  </span>
                </button>
              );
            })
          )}
        </div>
      </div>

      {/* Active Thread Pane */}
      <div
        className={`flex flex-col h-full ${
          selectedNumber ? 'flex' : 'hidden lg:flex'
        }`}
      >
        {activeThread ? (
          <>
            <div className="px-4 sm:px-6 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
              <div className="flex items-center gap-3 min-w-0">
                <button
                  type="button"
                  onClick={() => setSelectedNumber(null)}
                  className="lg:hidden min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                  aria-label="بازگشت به فهرست"
                >
                  <ArrowRight className="w-5 h-5" />
                </button>
                <div className="min-w-0">
                  <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                    {activeThread.contactName || activeThread.threadNumber}
                  </h3>
                  {activeThread.contactName && (
                    <div dir="ltr" className="text-xs font-mono-tabular text-slate-500 dark:text-slate-400">
                      {activeThread.threadNumber}
                    </div>
                  )}
                </div>
              </div>

              <button
                type="button"
                onClick={() => onDialNumber(activeThread.threadNumber, activeThread.contactName)}
                className="min-h-[42px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-2 whitespace-nowrap shrink-0"
              >
                <Phone className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                <span>تماس با این شماره</span>
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-4 bg-slate-50/50 dark:bg-slate-950/40">
              {activeThread.messages.length === 0 ? (
                <div className="h-full flex items-center justify-center text-xs text-slate-500 dark:text-slate-400">
                  پیامی در این گفتگو ثبت نشده است. متن خود را در کادر پایین بنویسید.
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
                        className={`max-w-[82%] sm:max-w-[70%] rounded-2xl px-4 py-3 text-sm leading-relaxed whitespace-pre-wrap ${
                          isOut
                            ? 'bg-blue-600 text-white rounded-br-sm'
                            : 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-bl-sm'
                        }`}
                      >
                        {m.body}
                      </div>
                      <div className="mt-1 flex items-center gap-1.5 text-[11px] text-slate-400 tabular-nums px-1">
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

            <form
              onSubmit={handleReplySubmit}
              className="p-3 sm:p-4 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center gap-2"
            >
              <input
                type="text"
                value={replyText}
                onChange={(e) => setReplyText(e.target.value)}
                placeholder="پیامک خود را برای ارسال از طریق سیم‌کارت اندروید بنویسید..."
                className="flex-1 min-h-[46px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-4 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
              <button
                type="submit"
                disabled={!replyText.trim()}
                className="min-h-[46px] px-5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-40 text-white text-xs font-medium inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0"
              >
                <Send className="w-4 h-4" />
                <span>ارسال</span>
              </button>
            </form>
          </>
        ) : (
          <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              یک گفتگو را انتخاب کنید
            </h3>
            <p className="mt-2 max-w-sm text-xs leading-relaxed text-slate-500 dark:text-slate-400">
              تمام پیامک‌های ورودی گوشی اندروید شما در لحظه به اینجا منتقل می‌شوند و می‌توانید مستقیم از آیفون پاسخ دهید.
            </p>
            <button
              type="button"
              onClick={() => setComposeOpen(true)}
              className="mt-5 min-h-[44px] px-5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium inline-flex items-center gap-2"
            >
              <MessageSquarePlus className="w-4 h-4" />
              <span>نوشتن پیامک جدید</span>
            </button>
          </div>
        )}
      </div>

      {/* Compose New SMS Modal */}
      {composeOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-sm p-4">
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 shadow-2xl">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                ارسال پیامک جدید از خط اندروید
              </h3>
              <button
                type="button"
                onClick={() => setComposeOpen(false)}
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleComposeSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                  شماره گیرنده
                </label>
                <input
                  type="tel"
                  dir="ltr"
                  required
                  placeholder="09123456789"
                  value={composeTo}
                  onChange={(e) => setComposeTo(e.target.value)}
                  className="w-full min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3.5 text-sm font-mono-tabular text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
                {contacts.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {contacts.slice(0, 5).map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => setComposeTo(c.number)}
                        className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-[11px] text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        {c.name}
                      </button>
                    ))}
                  </div>
                )}
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                  متن پیامک
                </label>
                <textarea
                  rows={4}
                  required
                  value={composeBody}
                  onChange={(e) => setComposeBody(e.target.value)}
                  placeholder="متن پیام خود را بنویسید..."
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 p-3.5 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setComposeOpen(false)}
                  className="min-h-[44px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  انصراف
                </button>
                <button
                  type="submit"
                  className="min-h-[44px] px-5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium"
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
