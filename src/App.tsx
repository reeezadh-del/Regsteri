import {useEffect, useMemo, useState} from 'react';
import {
  BatteryCharging,
  Bell,
  BellRing,
  MessageCircle,
  Moon,
  Phone,
  QrCode,
  RefreshCw,
  Settings,
  SquarePen,
  Sun,
  Users,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {ActiveCallOverlay} from './components/ActiveCallOverlay';
import {AndroidHostPanel} from './components/AndroidHostPanel';
import {CallsAndDialerView} from './components/CallsAndDialerView';
import {MessagesView} from './components/MessagesView';
import {PairingSetupModal} from './components/PairingSetupModal';
import {
  IOSInstallPromptBanner,
  OfflineIndicator,
  PWAInstallButton,
} from './components/PWAInstallButton';
import {usePWAInstall} from './hooks/usePWAInstall';
import {useBridgeSocket} from './hooks/useBridgeSocket';
import type {SimSlot} from './types/bridge';
import {getAvatarColorClass, getAvatarInitial} from './utils/formatters';

type ActiveTab = 'calls' | 'messages' | 'contacts' | 'android';

function SignalBarsSvg({strength = 4, active = true}: {strength?: number; active?: boolean}) {
  const safe = Math.max(0, Math.min(4, strength));
  const bars = [4, 7, 10, 13];
  return (
    <svg width="16" height="14" viewBox="0 0 16 14" aria-hidden="true" className="shrink-0">
      {bars.map((h, idx) => {
        const filled = active && idx < safe;
        return (
          <rect
            key={h}
            x={idx * 4}
            y={14 - h}
            width="2.5"
            height={h}
            rx="1"
            className={
              filled
                ? 'fill-zinc-700 dark:fill-zinc-200'
                : 'fill-zinc-300 dark:fill-zinc-700'
            }
          />
        );
      })}
    </svg>
  );
}

export default function App() {
  const {
    relayBaseUrl,
    isNativeApp,
    isDiscoveringHost,
    roomCode,
    role,
    deviceName,
    room,
    presence,
    wsConnected,
    isInitializing,
    errorMsg,
    micMuted,
    audioConnected,
    micError,
    lastUssdResult,
    syncingContacts,
    syncingMessages,
    syncingCalls,
    hasMoreAndroidMessages,
    incomingSmsAlert,
    soundAlertsEnabled,
    switchRole,
    setDeviceName,
    joinRoomCode,
    createNewRoom,
    setRelayServerUrl,
    discoverOfflineHost,
    sendSms,
    ingestAndroidSms,
    markThreadRead,
    dialCall,
    triggerAndroidIncomingCall,
    answerCall,
    endCall,
    ackCommand,
    upsertContact,
    deleteContact,
    requestSyncContacts,
    requestSyncMessages,
    requestSyncCalls,
    clearUssdResult,
    toggleMicMute,
    dismissIncomingSmsAlert,
    setSoundAlertsEnabled,
    triggerTestSmsNotification,
  } = useBridgeSocket();

  const [activeTab, setActiveTab] = useState<ActiveTab>('messages');
  const [pairingOpen, setPairingOpen] = useState(false);
  const [selectedSmsNumber, setSelectedSmsNumber] = useState<string | null>(null);
  const [composeSignal, setComposeSignal] = useState(0);
  const [mobileThreadOpen, setMobileThreadOpen] = useState(false);
  const {isInstalled: isPwaInstalled, isIOS} = usePWAInstall();

  const [darkMode, setDarkMode] = useState<boolean>(() => {
    const saved = localStorage.getItem('hamseda_theme');
    if (saved === 'dark') return true;
    if (saved === 'light') return false;
    return typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: dark)').matches;
  });

  const [notifPermission, setNotifPermission] = useState<NotificationPermission | 'unsupported'>(() => {
    if (typeof Notification === 'undefined') return 'unsupported';
    return Notification.permission;
  });

  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) {
      root.classList.add('dark');
      localStorage.setItem('hamseda_theme', 'dark');
    } else {
      root.classList.remove('dark');
      localStorage.setItem('hamseda_theme', 'light');
    }
  }, [darkMode]);

  const requestNotificationPermission = async () => {
    if (typeof Notification === 'undefined') return;
    const perm = await Notification.requestPermission();
    setNotifPermission(perm);
  };

  const activeCall = useMemo(() => {
    if (!room) return null;
    return room.calls.find((c) => c.status === 'ringing' || c.status === 'active') || null;
  }, [room]);

  const unreadSmsCount = useMemo(() => {
    if (!room) return 0;
    return room.messages.filter((m) => m.direction === 'incoming' && !m.read).length;
  }, [room]);

  useEffect(() => {
    const syncTitle = () => {
      if (!document.hidden || unreadSmsCount === 0) {
        document.title =
          unreadSmsCount > 0
            ? `(${unreadSmsCount}) هم‌صدا | پل تماس و پیامک`
            : 'هم‌صدا | پل تماس و پیامک اندروید به آیفون';
      }
    };
    syncTitle();
    window.addEventListener('focus', syncTitle);
    document.addEventListener('visibilitychange', syncTitle);
    return () => {
      window.removeEventListener('focus', syncTitle);
      document.removeEventListener('visibilitychange', syncTitle);
    };
  }, [unreadSmsCount]);

  const pendingCmdCount = useMemo(() => {
    if (!room) return 0;
    return room.commands.filter((c) => c.status === 'pending').length;
  }, [room]);

  const handleOpenSmsThread = (number: string) => {
    setSelectedSmsNumber(number);
    setActiveTab('messages');
  };

  const handleDialNumber = (number: string, contactName?: string, simSlot: SimSlot = 1) => {
    void dialCall(number, contactName, simSlot);
  };

  const handleSyncActiveScope = () => {
    if (activeTab === 'contacts') {
      requestSyncContacts();
    } else if (activeTab === 'messages') {
      requestSyncMessages(false);
    } else if (activeTab === 'calls') {
      requestSyncCalls();
    } else {
      requestSyncContacts();
      requestSyncMessages(false);
      requestSyncCalls();
    }
  };

  const androidBattery = room?.androidDevice.battery;
  const androidSignal = room?.androidDevice.signalStrength ?? 4;
  const hasSim2 = (room?.androidDevice.simCards?.length ?? 0) >= 2;
  const navItems: Array<{id: ActiveTab; label: string; count?: number}> = [
    {id: 'calls', label: 'تماس‌ها'},
    {id: 'messages', label: 'پیام‌ها', count: unreadSmsCount},
    {id: 'contacts', label: 'مخاطبین'},
    {id: 'android', label: 'تنظیمات', count: role === 'android' ? pendingCmdCount : 0},
  ];

  const isSyncingAny = syncingContacts || syncingMessages || syncingCalls;

  return (
    <div className="min-h-screen flex flex-col bg-white dark:bg-black text-zinc-900 dark:text-zinc-100">
      {/* Desktop Top Bar (Strict 3-Zone Contract) */}
      <header className="hidden md:block sticky top-0 z-30 h-14 bg-white/85 dark:bg-black/85 backdrop-blur-xl border-b border-zinc-200/70 dark:border-zinc-800/80">
        <div className="max-w-7xl mx-auto h-full px-6 lg:px-8 flex items-center justify-between gap-8">
          <a
            href="./"
            className="text-lg font-bold tracking-tight text-zinc-900 dark:text-white whitespace-nowrap shrink-0"
          >
            هم‌صدا
          </a>

          <nav className="flex items-center gap-7 text-sm font-medium">
            {navItems.map((item) => {
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`py-1 transition-colors whitespace-nowrap shrink-0 border-b-2 ${
                    isActive
                      ? 'border-[#6D38FF] text-[#6D38FF] dark:text-[#9D7BFF] font-semibold'
                      : 'border-transparent text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white'
                  }`}
                >
                  {item.label}
                  {item.count ? ` (${item.count})` : ''}
                </button>
              );
            })}
          </nav>

          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={() => setPairingOpen(true)}
              className="min-h-[38px] px-4 rounded-full bg-[#6D38FF] hover:bg-[#5B2BE0] text-white text-xs font-medium transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <QrCode className="w-3.5 h-3.5 shrink-0" />
              <span dir="ltr" className="font-mono-tabular">
                {roomCode ? `کد ${roomCode}` : 'اتصال'}
              </span>
            </button>
          </div>
        </div>
      </header>

      {/* Mobile Floating Liquid-Glass Top Bar (hidden when inside an active mobile SMS thread) */}
      {!(activeTab === 'messages' && mobileThreadOpen) && (
        <div className="md:hidden sticky top-0 z-30 bg-white/88 dark:bg-black/88 backdrop-blur-xl px-4 pt-2.5 pb-2">
          <div className="flex items-center justify-between gap-3">
            {/* Telemetry Island: Live status + SIM 1 + SIM 2 + Battery */}
            <button
              type="button"
              onClick={() => setPairingOpen(true)}
              aria-label="وضعیت اتصال و سیم‌کارت‌ها"
              className="min-h-[42px] px-3.5 rounded-full bg-[#F2F2F7]/90 dark:bg-[#1C1C1E]/90 backdrop-blur-xl border border-black/[0.04] dark:border-white/[0.08] shadow-xs flex items-center gap-2.5 text-xs text-zinc-700 dark:text-zinc-200 tabular-nums"
            >
              <span
                className={`w-2 h-2 rounded-full shrink-0 ${
                  presence.androidOnline
                    ? 'bg-[#34C759]'
                    : wsConnected
                      ? 'bg-amber-500'
                      : 'bg-zinc-400'
                }`}
              />
              <span className="inline-flex items-center gap-1" dir="ltr">
                <span className="text-[11px] font-medium">1</span>
                <SignalBarsSvg strength={androidSignal} active={presence.androidOnline} />
                <span className="text-[11px] text-zinc-400">4</span>
              </span>
              <span className="inline-flex items-center gap-1" dir="ltr">
                <span className="text-[11px] font-medium">2</span>
                <SignalBarsSvg strength={hasSim2 ? androidSignal : 3} active={presence.androidOnline} />
                <span className="text-[11px] text-zinc-400">{hasSim2 ? 4 : '-'}</span>
              </span>
              <span className="inline-flex items-center gap-1 text-zinc-600 dark:text-zinc-300" dir="ltr">
                <BatteryCharging className="w-4 h-4 text-zinc-500 dark:text-zinc-400" />
                <span className="text-xs font-medium">
                  {androidBattery !== undefined ? `${androidBattery}%` : '--%'}
                </span>
              </span>
            </button>

            {/* Right Twin Frosted Action Capsule */}
            <div className="min-h-[42px] px-1.5 rounded-full bg-[#F2F2F7]/90 dark:bg-[#1C1C1E]/90 backdrop-blur-xl border border-black/[0.04] dark:border-white/[0.08] shadow-xs flex items-center gap-0.5 shrink-0">
              <button
                type="button"
                onClick={handleSyncActiveScope}
                disabled={!presence.androidOnline || isSyncingAny}
                aria-label="همگام‌سازی با اندروید"
                className="w-9 h-9 rounded-full flex items-center justify-center text-[#6D38FF] dark:text-[#9D7BFF] disabled:opacity-40 active:scale-95 transition-transform"
              >
                <RefreshCw className={`w-4 h-4 ${isSyncingAny ? 'animate-spin' : ''}`} />
              </button>

              {activeTab === 'messages' ? (
                <button
                  type="button"
                  onClick={() => setComposeSignal((n) => n + 1)}
                  aria-label="پیامک جدید"
                  className="w-9 h-9 rounded-full flex items-center justify-center text-[#6D38FF] dark:text-[#9D7BFF] active:scale-95 transition-transform"
                >
                  <SquarePen className="w-4 h-4" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setDarkMode((d) => !d)}
                  aria-label={darkMode ? 'حالت روشن' : 'حالت تاریک'}
                  className="w-9 h-9 rounded-full flex items-center justify-center text-[#6D38FF] dark:text-[#9D7BFF] active:scale-95 transition-transform"
                >
                  {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* iPhone Safari Install Banner (hidden inside active chat thread or when already installed) */}
      {!(activeTab === 'messages' && mobileThreadOpen) && (
        <IOSInstallPromptBanner roomCode={roomCode} />
      )}

      {/* Desktop Compact Telemetry & Quick Mode Strip */}
      <div className="hidden md:block max-w-7xl w-full mx-auto px-6 lg:px-8 pt-3 pb-2">
        <div className="flex flex-wrap items-center justify-between gap-3 py-2 px-4 rounded-full bg-[#F2F2F7]/80 dark:bg-[#1C1C1E]/90 border border-zinc-200/70 dark:border-zinc-800">
          <div className="flex items-center gap-3 text-xs text-zinc-600 dark:text-zinc-300 tabular-nums">
            <span className="inline-flex items-center gap-1.5 font-medium">
              <span
                className={`w-2 h-2 rounded-full ${
                  presence.androidOnline ? 'bg-[#34C759]' : wsConnected ? 'bg-amber-500' : 'bg-zinc-400'
                }`}
              />
              <span>{wsConnected ? 'پل زنده متصل' : 'در حال اتصال...'}</span>
            </span>
            <span aria-hidden="true" className="text-zinc-300 dark:text-zinc-700">·</span>
            <span>
              اندروید: {presence.androidOnline ? 'آنلاین' : 'آفلاین'}
              {androidBattery !== undefined ? ` (${androidBattery}%)` : ''}
            </span>
            <span aria-hidden="true" className="text-zinc-300 dark:text-zinc-700">·</span>
            <span>آیفون: {presence.iphoneOnline ? 'آنلاین' : 'آفلاین'}</span>
          </div>

          <div className="flex items-center gap-2">
            {notifPermission === 'default' && (
              <button
                type="button"
                onClick={() => void requestNotificationPermission()}
                className="min-h-[34px] px-3 rounded-full bg-white dark:bg-[#2C2C2E] text-xs font-medium text-zinc-800 dark:text-zinc-200 inline-flex items-center gap-1.5 shadow-xs"
              >
                <Bell className="w-3.5 h-3.5 text-[#6D38FF]" />
                <span>اعلان زنده</span>
              </button>
            )}
            <PWAInstallButton roomCode={roomCode} />
            <button
              type="button"
              onClick={() => setDarkMode((d) => !d)}
              aria-label={darkMode ? 'حالت روشن' : 'حالت تاریک'}
              className="min-h-[34px] min-w-[34px] rounded-full bg-white dark:bg-[#2C2C2E] flex items-center justify-center text-zinc-700 dark:text-zinc-200 shadow-xs"
            >
              {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
          </div>
        </div>
      </div>

      {/* Main Content Viewport */}
      <main className="flex-1 max-w-7xl w-full mx-auto md:px-6 lg:px-8 pt-1">
        {errorMsg && (
          <div className="mx-4 md:mx-0 mb-3 rounded-2xl border border-[#FF3B30]/30 bg-[#FF3B30]/10 px-4 py-3 text-xs text-[#FF3B30]">
            {errorMsg}
          </div>
        )}

        {isInitializing ? (
          <div className="mx-4 md:mx-0 rounded-[26px] bg-[#F2F2F7]/50 dark:bg-[#1C1C1E] p-10 space-y-4">
            <div className="h-5 w-48 bg-zinc-200 dark:bg-zinc-800 rounded animate-pulse" />
            <div className="h-4 w-72 bg-zinc-100 dark:bg-zinc-800/60 rounded animate-pulse" />
            <div className="h-64 w-full bg-zinc-100 dark:bg-zinc-800/40 rounded-2xl animate-pulse" />
          </div>
        ) : !room ? (
          <div className="mx-4 md:mx-0 rounded-[26px] bg-[#F2F2F7]/60 dark:bg-[#1C1C1E] border border-zinc-200/70 dark:border-zinc-800 p-8 sm:p-10 text-center space-y-4">
            <div className="mx-auto w-12 h-12 rounded-2xl bg-[#6D38FF]/12 text-[#6D38FF] flex items-center justify-center">
              <QrCode className="w-6 h-6" />
            </div>
            <h2 className="text-base font-bold text-zinc-900 dark:text-white">
              اتصال آفلاین وای‌فای / هات‌اسپات برقرار نیست
            </h2>
            <p className="max-w-md mx-auto text-xs leading-relaxed text-zinc-500 dark:text-zinc-400">
              هات‌اسپات گوشی را روشن کنید یا هر دو گوشی را به یک وای‌فای مشترک وصل کنید، سپس در برنامه اندروید دکمه «شروع انتقال به آیفون» را بزنید و روی آیفون دکمه جستجو یا تنظیم اتصال را بزنید.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2.5">
              {isNativeApp && (
                <button
                  type="button"
                  disabled={isDiscoveringHost}
                  onClick={() => void discoverOfflineHost()}
                  className="min-h-[44px] px-5 rounded-full bg-[#34C759] hover:bg-[#2EB350] disabled:opacity-50 text-white text-xs font-medium inline-flex items-center gap-2"
                >
                  <RefreshCw className={`w-4 h-4 ${isDiscoveringHost ? 'animate-spin' : ''}`} />
                  <span>{isDiscoveringHost ? 'در حال جستجوی اندروید...' : 'جستجوی خودکار هات‌اسپات'}</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setPairingOpen(true)}
                className="min-h-[44px] px-6 rounded-full bg-[#6D38FF] hover:bg-[#5B2BE0] text-white text-xs font-medium inline-flex items-center gap-2"
              >
                <QrCode className="w-4 h-4" />
                <span>{isNativeApp ? 'تنظیم آدرس و کد اتصال' : 'راهنمای اتصال آفلاین'}</span>
              </button>
            </div>
          </div>
        ) : (
          <>
            {activeTab === 'messages' && (
              <MessagesView
                messages={room.messages}
                contacts={room.contacts}
                androidSimCards={room.androidDevice.simCards}
                androidOnline={presence.androidOnline}
                syncingMessages={syncingMessages}
                hasMoreAndroidMessages={hasMoreAndroidMessages}
                initialSelectedNumber={selectedSmsNumber}
                composeSignal={composeSignal}
                notifPermission={notifPermission}
                onRequestNotificationPermission={() => void requestNotificationPermission()}
                onClearInitialSelected={() => setSelectedSmsNumber(null)}
                onThreadOpenChange={setMobileThreadOpen}
                onSendSms={sendSms}
                onMarkRead={markThreadRead}
                onDialNumber={handleDialNumber}
                onSyncMessages={requestSyncMessages}
              />
            )}

            {(activeTab === 'calls' || activeTab === 'contacts') && (
              <CallsAndDialerView
                calls={room.calls}
                contacts={room.contacts}
                mode={activeTab}
                androidDevice={room.androidDevice}
                androidOnline={presence.androidOnline}
                syncingContacts={syncingContacts}
                syncingCalls={syncingCalls}
                lastUssdResult={lastUssdResult}
                onClearUssdResult={clearUssdResult}
                onSyncContacts={requestSyncContacts}
                onSyncCalls={requestSyncCalls}
                onDialNumber={handleDialNumber}
                onOpenSmsThread={handleOpenSmsThread}
                onUpsertContact={upsertContact}
                onDeleteContact={deleteContact}
              />
            )}

            {activeTab === 'android' && (
              <div className="px-4 md:px-0 pb-24 md:pb-8 space-y-5">
                {/* Quick iOS Settings Controls Card */}
                <div className="rounded-[24px] bg-[#F2F2F7]/70 dark:bg-[#1C1C1E] border border-zinc-200/70 dark:border-zinc-800 p-5 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-1 p-1 rounded-full bg-white dark:bg-zinc-900">
                    <button
                      type="button"
                      onClick={() => switchRole('iphone')}
                      className={`min-h-[36px] px-4 rounded-full text-xs font-medium transition-all whitespace-nowrap ${
                        role === 'iphone'
                          ? 'bg-[#6D38FF] text-white shadow-xs'
                          : 'text-zinc-600 dark:text-zinc-400'
                      }`}
                    >
                      نمای آیفون
                    </button>
                    <button
                      type="button"
                      onClick={() => switchRole('android')}
                      className={`min-h-[36px] px-4 rounded-full text-xs font-medium transition-all whitespace-nowrap ${
                        role === 'android'
                          ? 'bg-[#6D38FF] text-white shadow-xs'
                          : 'text-zinc-600 dark:text-zinc-400'
                      }`}
                    >
                      حالت اندروید
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setPairingOpen(true)}
                      className="min-h-[40px] px-4 rounded-full bg-[#6D38FF] text-white text-xs font-medium inline-flex items-center gap-1.5"
                    >
                      <QrCode className="w-3.5 h-3.5" />
                      <span dir="ltr" className="font-mono-tabular">
                        کد {roomCode}
                      </span>
                    </button>
                    <PWAInstallButton roomCode={roomCode} />
                    {notifPermission === 'default' && (
                      <button
                        type="button"
                        onClick={() => void requestNotificationPermission()}
                        className="min-h-[40px] px-3.5 rounded-full bg-white dark:bg-zinc-900 text-xs font-medium inline-flex items-center gap-1.5"
                      >
                        <Bell className="w-3.5 h-3.5 text-[#6D38FF]" />
                        <span>اعلان زنده</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setDarkMode((d) => !d)}
                      className="min-h-[40px] px-3.5 rounded-full bg-white dark:bg-zinc-900 text-xs font-medium inline-flex items-center gap-1.5"
                    >
                      {darkMode ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
                      <span>{darkMode ? 'روشن' : 'تاریک'}</span>
                    </button>
                  </div>
                </div>

                {/* iPhone PWA Installation Status Card */}
                <div className="rounded-[24px] bg-[#F2F2F7]/70 dark:bg-[#1C1C1E] border border-zinc-200/70 dark:border-zinc-800 p-5 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-bold text-zinc-900 dark:text-white">
                      نصب برنامه روی آیفون (PWA)
                    </h3>
                    <p className="mt-0.5 text-[11px] text-zinc-500 dark:text-zinc-400">
                      {isPwaInstalled
                        ? 'برنامه هم‌صدا به‌صورت اپلیکیشن مستقل روی صفحه اصلی نصب شده است.'
                        : isIOS
                          ? 'برای نصب آیکون هم‌صدا روی صفحه اصلی آیفون، در سافاری گزینه Share و سپس Add to Home Screen را بزنید.'
                          : 'روی آیفون یا گوشی اندرویدی می‌توانید وب‌اپ هم‌صدا را روی صفحه اصلی نصب کنید.'}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    {isPwaInstalled ? (
                      <span className="px-3.5 py-1.5 rounded-full bg-[#34C759]/15 text-[#248A3D] dark:text-[#34C759] text-xs font-semibold">
                        نصب‌شده
                      </span>
                    ) : (
                      <PWAInstallButton roomCode={roomCode} />
                    )}
                  </div>
                </div>

                {/* Incoming SMS Notification Settings Card */}
                <div className="rounded-[24px] bg-[#F2F2F7]/70 dark:bg-[#1C1C1E] border border-zinc-200/70 dark:border-zinc-800 p-5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5">
                      <div className="w-9 h-9 rounded-full bg-[#6D38FF]/12 text-[#6D38FF] dark:text-[#9D7BFF] flex items-center justify-center shrink-0">
                        <BellRing className="w-4 h-4" />
                      </div>
                      <div>
                        <h3 className="text-sm font-bold text-zinc-900 dark:text-white">
                          نوتیفیکشن پیام‌های ورودی
                        </h3>
                        <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                          بنر اعلان لحظه‌ای و زنگ هشدار هنگام دریافت پیامک جدید روی آیفون
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setSoundAlertsEnabled(!soundAlertsEnabled)}
                        className={`min-h-[38px] px-3.5 rounded-full text-xs font-medium inline-flex items-center gap-1.5 transition-colors ${
                          soundAlertsEnabled
                            ? 'bg-[#6D38FF] text-white'
                            : 'bg-white dark:bg-zinc-900 text-zinc-600 dark:text-zinc-300'
                        }`}
                      >
                        {soundAlertsEnabled ? (
                          <Volume2 className="w-3.5 h-3.5" />
                        ) : (
                          <VolumeX className="w-3.5 h-3.5" />
                        )}
                        <span>{soundAlertsEnabled ? 'صدا و بنر فعال' : 'صدای اعلان خاموش'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={triggerTestSmsNotification}
                        className="min-h-[38px] px-3.5 rounded-full bg-white dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-700 text-xs font-medium text-zinc-800 dark:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800"
                      >
                        تست اعلان پیام
                      </button>
                    </div>
                  </div>

                  <div className="pt-2 border-t border-zinc-200/70 dark:border-zinc-800/80 flex flex-wrap items-center justify-between gap-2 text-xs">
                    {notifPermission === 'granted' && (
                      <span className="text-[#248A3D] dark:text-[#34C759] font-medium">
                        اعلان سیستمی مرورگر فعال است.
                      </span>
                    )}
                    {notifPermission === 'default' && (
                      <>
                        <span className="text-zinc-600 dark:text-zinc-300">
                          برای دریافت اعلان هنگام بسته بودن صفحه، دسترسی اعلان را تأیید کنید.
                        </span>
                        <button
                          type="button"
                          onClick={() => void requestNotificationPermission()}
                          className="min-h-[36px] px-3.5 rounded-full bg-[#6D38FF] text-white text-xs font-medium inline-flex items-center gap-1.5"
                        >
                          <Bell className="w-3.5 h-3.5" />
                          <span>فعال‌سازی اعلان سیستم</span>
                        </button>
                      </>
                    )}
                    {notifPermission === 'denied' && (
                      <span className="text-[#FF3B30]">
                        دسترسی اعلان در مرورگر مسدود شده است؛ از تنظیمات مرورگر اجازه اعلان بدهید.
                      </span>
                    )}
                    {notifPermission === 'unsupported' && (
                      <span className="text-zinc-500 dark:text-zinc-400 leading-relaxed">
                        در اتصال آفلاین HTTP، بنر اعلان زنده و صدای هشدار درون برنامه فعال است (اعلان قفل‌صفحه آیفون فقط در PWA روی HTTPS پشتیبانی می‌شود).
                      </span>
                    )}
                  </div>
                </div>

                <AndroidHostPanel
                  room={room}
                  role={role}
                  androidOnline={presence.androidOnline}
                  iphoneOnline={presence.iphoneOnline}
                  onSwitchRole={switchRole}
                  onAckCommand={ackCommand}
                  onIngestSms={ingestAndroidSms}
                  onTriggerIncomingCall={(from, name) => void triggerAndroidIncomingCall(from, name)}
                />
              </div>
            )}
          </>
        )}
      </main>

      {/* Authentic iOS 26 Floating Liquid-Glass Bottom Dock */}
      {!(activeTab === 'messages' && mobileThreadOpen) && (
        <nav className="md:hidden fixed bottom-3 left-4 right-4 z-40 pb-safe">
          <div className="rounded-full bg-white/88 dark:bg-[#1C1C1E]/90 backdrop-blur-2xl border border-black/[0.06] dark:border-white/[0.1] shadow-[0_10px_32px_rgba(0,0,0,0.12)] px-1.5 py-1.5 grid grid-cols-4 items-center gap-1">
            <button
              type="button"
              onClick={() => setActiveTab('calls')}
              className={`flex flex-col items-center justify-center min-h-[48px] rounded-full transition-colors ${
                activeTab === 'calls'
                  ? 'bg-zinc-200/75 dark:bg-white/12 text-[#6D38FF] dark:text-[#9D7BFF]'
                  : 'text-zinc-700 dark:text-zinc-300'
              }`}
            >
              <Phone className="w-[20px] h-[20px]" />
              <span className="text-[10px] font-semibold mt-0.5">تماس‌ها</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('messages')}
              className={`relative flex flex-col items-center justify-center min-h-[48px] rounded-full transition-colors ${
                activeTab === 'messages'
                  ? 'bg-zinc-200/75 dark:bg-white/12 text-[#6D38FF] dark:text-[#9D7BFF]'
                  : 'text-zinc-700 dark:text-zinc-300'
              }`}
            >
              <div className="relative">
                <MessageCircle className="w-[20px] h-[20px]" />
                {unreadSmsCount > 0 && (
                  <span className="absolute -top-1.5 -left-2.5 min-w-[17px] h-[17px] px-1 rounded-full bg-[#6D38FF] text-white text-[10px] font-bold flex items-center justify-center tabular-nums">
                    {unreadSmsCount > 99 ? '99+' : unreadSmsCount}
                  </span>
                )}
              </div>
              <span className="text-[10px] font-semibold mt-0.5">پیام‌ها</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('contacts')}
              className={`flex flex-col items-center justify-center min-h-[48px] rounded-full transition-colors ${
                activeTab === 'contacts'
                  ? 'bg-zinc-200/75 dark:bg-white/12 text-[#6D38FF] dark:text-[#9D7BFF]'
                  : 'text-zinc-700 dark:text-zinc-300'
              }`}
            >
              <Users className="w-[20px] h-[20px]" />
              <span className="text-[10px] font-semibold mt-0.5">مخاطبین</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('android')}
              className={`flex flex-col items-center justify-center min-h-[48px] rounded-full transition-colors ${
                activeTab === 'android'
                  ? 'bg-zinc-200/75 dark:bg-white/12 text-[#6D38FF] dark:text-[#9D7BFF]'
                  : 'text-zinc-700 dark:text-zinc-300'
              }`}
            >
              <Settings className="w-[20px] h-[20px]" />
              <span className="text-[10px] font-semibold mt-0.5">تنظیمات</span>
            </button>
          </div>
        </nav>
      )}

      {/* Floating iOS Incoming SMS Notification Banner */}
      {incomingSmsAlert && (
        <div className="fixed top-3 left-3 right-3 md:left-auto md:right-6 md:w-[390px] z-50 pointer-events-none">
          <div className="pointer-events-auto rounded-[24px] bg-zinc-900/92 dark:bg-[#1C1C1E]/95 text-white backdrop-blur-2xl border border-white/15 shadow-[0_14px_40px_rgba(0,0,0,0.35)] p-3 flex items-start gap-3">
            <button
              type="button"
              onClick={() => {
                handleOpenSmsThread(incomingSmsAlert.threadNumber);
                dismissIncomingSmsAlert();
              }}
              className="flex-1 min-w-0 flex items-start gap-3 text-right"
            >
              <div
                className={`w-10 h-10 rounded-full ${getAvatarColorClass(
                  incomingSmsAlert.contactName || incomingSmsAlert.threadNumber
                )} text-white flex items-center justify-center shrink-0 text-sm font-bold`}
              >
                {getAvatarInitial(
                  incomingSmsAlert.contactName || incomingSmsAlert.threadNumber
                ) || <MessageCircle className="w-5 h-5" />}
              </div>

              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-white truncate">
                    {incomingSmsAlert.contactName || incomingSmsAlert.threadNumber}
                  </span>
                  <span className="text-[10px] text-zinc-300 whitespace-nowrap shrink-0">
                    پیامک جدید · سیم {incomingSmsAlert.simSlot === 2 ? '۲' : '۱'}
                  </span>
                </div>
                <p className="mt-0.5 text-xs text-zinc-200 line-clamp-2 leading-snug">
                  {incomingSmsAlert.body}
                </p>
              </div>
            </button>

            <button
              type="button"
              onClick={dismissIncomingSmsAlert}
              aria-label="بستن اعلان"
              className="w-7 h-7 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-zinc-300 shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Modals & Overlays */}
      <PairingSetupModal
        open={pairingOpen}
        onClose={() => setPairingOpen(false)}
        roomCode={roomCode}
        relayBaseUrl={relayBaseUrl}
        isNativeApp={isNativeApp}
        isDiscoveringHost={isDiscoveringHost}
        role={role}
        deviceName={deviceName}
        androidOnline={presence.androidOnline}
        iphoneOnline={presence.iphoneOnline}
        onSwitchRole={switchRole}
        onUpdateDeviceName={setDeviceName}
        onJoinCode={joinRoomCode}
        onCreateNewRoom={createNewRoom}
        onSetRelayServerUrl={setRelayServerUrl}
        onDiscoverOfflineHost={discoverOfflineHost}
      />

      <ActiveCallOverlay
        activeCall={activeCall}
        role={role}
        micMuted={micMuted}
        audioConnected={audioConnected}
        micError={micError}
        onAnswer={(callId) => void answerCall(callId)}
        onEnd={endCall}
        onToggleMute={toggleMicMute}
      />

      <OfflineIndicator wsConnected={wsConnected} />
    </div>
  );
}
