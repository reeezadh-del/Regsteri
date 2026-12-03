import {useEffect, useMemo, useState} from 'react';
import {
  Bell,
  MessageCircle,
  Moon,
  Phone,
  QrCode,
  Smartphone,
  Sun,
  Users,
  Wifi,
  WifiOff,
} from 'lucide-react';
import {ActiveCallOverlay} from './components/ActiveCallOverlay';
import {AndroidHostPanel} from './components/AndroidHostPanel';
import {CallsAndDialerView} from './components/CallsAndDialerView';
import {MessagesView} from './components/MessagesView';
import {PairingSetupModal} from './components/PairingSetupModal';
import {OfflineIndicator, PWAInstallButton} from './components/PWAInstallButton';
import {useBridgeSocket} from './hooks/useBridgeSocket';

type ActiveTab = 'messages' | 'calls' | 'contacts' | 'android';

export default function App() {
  const {
    relayBaseUrl,
    setRelayBaseUrl,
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
    switchRole,
    setDeviceName,
    joinRoomCode,
    createNewRoom,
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
    toggleMicMute,
  } = useBridgeSocket();

  const [activeTab, setActiveTab] = useState<ActiveTab>('messages');
  const [pairingOpen, setPairingOpen] = useState(false);
  const [selectedSmsNumber, setSelectedSmsNumber] = useState<string | null>(null);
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

  const pendingCmdCount = useMemo(() => {
    if (!room) return 0;
    return room.commands.filter((c) => c.status === 'pending').length;
  }, [room]);

  const handleOpenSmsThread = (number: string) => {
    setSelectedSmsNumber(number);
    setActiveTab('messages');
  };

  const handleDialNumber = (number: string, contactName?: string) => {
    void dialCall(number, contactName);
  };

  const navItems: Array<{id: ActiveTab; label: string; count?: number}> = [
    {id: 'messages', label: 'پیام‌ها', count: unreadSmsCount},
    {id: 'calls', label: 'تلفن و شماره‌گیر'},
    {id: 'contacts', label: 'مخاطبین'},
    {id: 'android', label: 'اتصال اندروید', count: role === 'android' ? pendingCmdCount : 0},
  ];

  return (
    <div className="min-h-screen flex flex-col bg-[#F2F2F7] dark:bg-black text-zinc-900 dark:text-zinc-100 pb-20 md:pb-8">
      {/* iOS Translucent Frosted Header (Strict 3-Zone Contract) */}
      <header className="sticky top-0 z-30 h-12 md:h-14 bg-[#F9F9FB]/85 dark:bg-[#161618]/85 backdrop-blur-xl border-b border-zinc-200/80 dark:border-zinc-800/80">
        <div className="max-w-7xl mx-auto h-full px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-8">
          {/* Zone 1: Single-line Brand Wordmark */}
          <a
            href="./"
            className="text-lg font-bold tracking-tight text-zinc-900 dark:text-white whitespace-nowrap shrink-0"
          >
            هم‌صدا
          </a>

          {/* Zone 2: Clean single-line text nav links */}
          <nav className="hidden md:flex items-center gap-7 text-sm font-medium">
            {navItems.map((item) => {
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`py-1 transition-colors whitespace-nowrap shrink-0 border-b-2 ${
                    isActive
                      ? 'border-[#007AFF] text-[#007AFF] font-semibold'
                      : 'border-transparent text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white'
                  }`}
                >
                  {item.label}
                  {item.count ? ` (${item.count})` : ''}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Single primary action button */}
          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={() => setPairingOpen(true)}
              className="min-h-[36px] px-3.5 rounded-full bg-[#007AFF] hover:bg-[#0066D6] text-white text-xs font-medium transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <QrCode className="w-3.5 h-3.5 shrink-0" />
              <span dir="ltr" className="font-mono-tabular">
                {roomCode ? `کد ${roomCode}` : 'اتصال'}
              </span>
            </button>
          </div>
        </div>
      </header>

      {/* iOS Grouped Workspace Status & Mode Bar */}
      <div className="max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 pt-3.5 pb-3">
        <div className="flex flex-wrap items-center justify-between gap-3 py-2.5 px-4 rounded-2xl bg-white dark:bg-[#1C1C1E] border border-zinc-200/80 dark:border-zinc-800 shadow-xs">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-zinc-600 dark:text-zinc-300">
            <span className="inline-flex items-center gap-1.5 font-medium">
              {wsConnected ? (
                <Wifi className="w-4 h-4 text-[#34C759]" />
              ) : (
                <WifiOff className="w-4 h-4 text-amber-500" />
              )}
              <span>{wsConnected ? 'پل زنده متصل' : 'در حال اتصال...'}</span>
            </span>
            <span aria-hidden="true" className="text-zinc-300 dark:text-zinc-700">·</span>
            <span>
              اندروید: {presence.androidOnline ? 'آنلاین' : 'آفلاین'}
              {room?.androidDevice.battery !== undefined ? ` (${room.androidDevice.battery}%)` : ''}
            </span>
            <span aria-hidden="true" className="text-zinc-300 dark:text-zinc-700">·</span>
            <span>آیفون: {presence.iphoneOnline ? 'آنلاین' : 'آفلاین'}</span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center p-0.5 rounded-[10px] bg-zinc-100 dark:bg-zinc-800">
              <button
                type="button"
                onClick={() => switchRole('iphone')}
                className={`min-h-[34px] px-3 rounded-[8px] text-xs font-medium transition-all whitespace-nowrap ${
                  role === 'iphone'
                    ? 'bg-white dark:bg-[#2C2C2E] text-zinc-900 dark:text-white shadow-xs'
                    : 'text-zinc-600 dark:text-zinc-400'
                }`}
              >
                نمای آیفون
              </button>
              <button
                type="button"
                onClick={() => switchRole('android')}
                className={`min-h-[34px] px-3 rounded-[8px] text-xs font-medium transition-all whitespace-nowrap ${
                  role === 'android'
                    ? 'bg-white dark:bg-[#2C2C2E] text-zinc-900 dark:text-white shadow-xs'
                    : 'text-zinc-600 dark:text-zinc-400'
                }`}
              >
                حالت اندروید
              </button>
            </div>

            {notifPermission === 'default' && (
              <button
                type="button"
                onClick={() => void requestNotificationPermission()}
                className="min-h-[38px] px-3 rounded-xl bg-zinc-100 dark:bg-zinc-800 text-xs font-medium text-zinc-800 dark:text-zinc-200 hover:bg-zinc-200/70 dark:hover:bg-zinc-700 inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <Bell className="w-3.5 h-3.5 text-[#007AFF]" />
                <span>اعلان زنده</span>
              </button>
            )}

            <PWAInstallButton />

            <button
              type="button"
              onClick={() => setDarkMode((d) => !d)}
              aria-label={darkMode ? 'حالت روشن' : 'حالت تاریک'}
              className="min-h-[38px] min-w-[38px] rounded-xl bg-zinc-100 dark:bg-zinc-800 flex items-center justify-center text-zinc-700 dark:text-zinc-200 hover:bg-zinc-200/70 dark:hover:bg-zinc-700"
            >
              {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
          </div>
        </div>
      </div>

      {/* Main Content Viewport */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 pt-1">
        {errorMsg && (
          <div className="mb-4 rounded-2xl border border-[#FF3B30]/30 bg-[#FF3B30]/10 px-4 py-3 text-xs text-[#FF3B30]">
            {errorMsg}
          </div>
        )}

        {isInitializing ? (
          <div className="rounded-[22px] bg-white dark:bg-[#1C1C1E] border border-zinc-200/80 dark:border-zinc-800 p-10 space-y-4">
            <div className="h-5 w-48 bg-zinc-200 dark:bg-zinc-800 rounded animate-pulse" />
            <div className="h-4 w-72 bg-zinc-100 dark:bg-zinc-800/60 rounded animate-pulse" />
            <div className="h-64 w-full bg-zinc-100 dark:bg-zinc-800/40 rounded-2xl animate-pulse" />
          </div>
        ) : !room ? (
          <div className="rounded-[22px] bg-white dark:bg-[#1C1C1E] border border-zinc-200/80 dark:border-zinc-800 p-8 sm:p-10 text-center space-y-4 shadow-xs">
            <div className="mx-auto w-12 h-12 rounded-2xl bg-[#007AFF]/10 text-[#007AFF] flex items-center justify-center">
              <QrCode className="w-6 h-6" />
            </div>
            <h2 className="text-base font-bold text-zinc-900 dark:text-white">
              سرور رله هم‌صدا هنوز متصل نشده است
            </h2>
            <p className="max-w-md mx-auto text-xs leading-relaxed text-zinc-500 dark:text-zinc-400">
              برای برقراری ارتباط زنده بین گوشی اندروید و آیفون از روی گیت‌هاب، سرور رله Node.js را روی Render، Railway یا سیستم خودتان اجرا کرده و آدرس آن را وارد کنید.
            </p>
            <button
              type="button"
              onClick={() => setPairingOpen(true)}
              className="min-h-[44px] px-6 rounded-xl bg-[#007AFF] hover:bg-[#0066D6] text-white text-xs font-medium inline-flex items-center gap-2"
            >
              <QrCode className="w-4 h-4" />
              <span>تنظیم آدرس سرور رله</span>
            </button>
          </div>
        ) : (
          <>
            {activeTab === 'messages' && (
              <MessagesView
                messages={room.messages}
                contacts={room.contacts}
                initialSelectedNumber={selectedSmsNumber}
                onClearInitialSelected={() => setSelectedSmsNumber(null)}
                onSendSms={sendSms}
                onMarkRead={markThreadRead}
                onDialNumber={handleDialNumber}
              />
            )}

            {(activeTab === 'calls' || activeTab === 'contacts') && (
              <CallsAndDialerView
                calls={room.calls}
                contacts={room.contacts}
                mode={activeTab}
                onDialNumber={handleDialNumber}
                onOpenSmsThread={handleOpenSmsThread}
                onUpsertContact={upsertContact}
                onDeleteContact={deleteContact}
              />
            )}

            {activeTab === 'android' && (
              <AndroidHostPanel
                room={room}
                role={role}
                relayBaseUrl={relayBaseUrl}
                androidOnline={presence.androidOnline}
                iphoneOnline={presence.iphoneOnline}
                onSwitchRole={switchRole}
                onAckCommand={ackCommand}
                onIngestSms={ingestAndroidSms}
                onTriggerIncomingCall={(from, name) => void triggerAndroidIncomingCall(from, name)}
              />
            )}
          </>
        )}
      </main>

      {/* Authentic iPhone Translucent Bottom Tab Bar */}
      <nav className="md:hidden fixed bottom-0 left-0 right-0 z-40 h-16 pb-safe bg-[#F9F9FB]/88 dark:bg-[#161618]/88 backdrop-blur-xl border-t border-zinc-200/80 dark:border-zinc-800/80 grid grid-cols-4 items-center">
        <button
          type="button"
          onClick={() => setActiveTab('messages')}
          className={`flex flex-col items-center justify-center min-h-[44px] ${
            activeTab === 'messages' ? 'text-[#007AFF]' : 'text-zinc-500 dark:text-zinc-400'
          }`}
        >
          <MessageCircle className="w-[22px] h-[22px]" />
          <span className="text-[10px] font-medium mt-1">
            پیام‌ها{unreadSmsCount > 0 ? ` (${unreadSmsCount})` : ''}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('calls')}
          className={`flex flex-col items-center justify-center min-h-[44px] ${
            activeTab === 'calls' ? 'text-[#007AFF]' : 'text-zinc-500 dark:text-zinc-400'
          }`}
        >
          <Phone className="w-[22px] h-[22px]" />
          <span className="text-[10px] font-medium mt-1">تلفن</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('contacts')}
          className={`flex flex-col items-center justify-center min-h-[44px] ${
            activeTab === 'contacts' ? 'text-[#007AFF]' : 'text-zinc-500 dark:text-zinc-400'
          }`}
        >
          <Users className="w-[22px] h-[22px]" />
          <span className="text-[10px] font-medium mt-1">مخاطبین</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('android')}
          className={`flex flex-col items-center justify-center min-h-[44px] ${
            activeTab === 'android' ? 'text-[#007AFF]' : 'text-zinc-500 dark:text-zinc-400'
          }`}
        >
          <Smartphone className="w-[22px] h-[22px]" />
          <span className="text-[10px] font-medium mt-1">اندروید</span>
        </button>
      </nav>

      {/* Modals & Overlays */}
      <PairingSetupModal
        open={pairingOpen}
        onClose={() => setPairingOpen(false)}
        roomCode={roomCode}
        role={role}
        deviceName={deviceName}
        relayBaseUrl={relayBaseUrl}
        androidOnline={presence.androidOnline}
        iphoneOnline={presence.iphoneOnline}
        onSwitchRole={switchRole}
        onUpdateDeviceName={setDeviceName}
        onUpdateRelayUrl={setRelayBaseUrl}
        onJoinCode={joinRoomCode}
        onCreateNewRoom={createNewRoom}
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

      <OfflineIndicator />
    </div>
  );
}
