import {useEffect, useMemo, useState} from 'react';
import {
  Bell,
  MessageSquare,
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
    {id: 'messages', label: 'پیامک‌ها', count: unreadSmsCount},
    {id: 'calls', label: 'شماره‌گیر و تماس'},
    {id: 'contacts', label: 'مخاطبین'},
    {id: 'android', label: 'اتصال اندروید', count: role === 'android' ? pendingCmdCount : 0},
  ];

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 pb-20 md:pb-8">
      {/* Top Bar: Strict 3-Zone Contract */}
      <header className="sticky top-0 z-30 h-14 md:h-16 bg-white/90 dark:bg-slate-900/90 backdrop-blur-md border-b border-slate-200 dark:border-slate-800">
        <div className="max-w-7xl mx-auto h-full px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-8">
          {/* Zone 1: Single-line brand wordmark */}
          <a
            href="/"
            className="text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0"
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
                      ? 'border-blue-600 text-slate-900 dark:text-white font-semibold'
                      : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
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
              className="min-h-[40px] px-4 rounded-xl bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-medium hover:opacity-90 transition-opacity inline-flex items-center gap-2 whitespace-nowrap shrink-0"
            >
              <QrCode className="w-4 h-4 shrink-0" />
              <span dir="ltr" className="font-mono-tabular">
                {roomCode ? `کد ${roomCode}` : 'اتصال دستگاه'}
              </span>
            </button>
          </div>
        </div>
      </header>

      {/* Workspace Status & Mode Toolbar */}
      <div className="max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 pt-4 pb-3">
        <div className="flex flex-wrap items-center justify-between gap-3 py-2.5 px-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600 dark:text-slate-300">
            <span className="inline-flex items-center gap-1.5 font-medium">
              {wsConnected ? (
                <Wifi className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              ) : (
                <WifiOff className="w-4 h-4 text-amber-600 dark:text-amber-400" />
              )}
              <span>{wsConnected ? 'پل زنده متصل' : 'در حال اتصال مجدد...'}</span>
            </span>
            <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">·</span>
            <span>
              اندروید: {presence.androidOnline ? 'آنلاین' : 'آفلاین'}
              {room?.androidDevice.battery !== undefined ? ` (${room.androidDevice.battery}%)` : ''}
            </span>
            <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">·</span>
            <span>آیفون: {presence.iphoneOnline ? 'آنلاین' : 'آفلاین'}</span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Role Segmented Toggle */}
            <div className="flex items-center p-0.5 rounded-xl bg-slate-100 dark:bg-slate-800">
              <button
                type="button"
                onClick={() => switchRole('iphone')}
                className={`min-h-[36px] px-3 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                  role === 'iphone'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                حالت آیفون
              </button>
              <button
                type="button"
                onClick={() => switchRole('android')}
                className={`min-h-[36px] px-3 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                  role === 'android'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                حالت اندروید
              </button>
            </div>

            {notifPermission === 'default' && (
              <button
                type="button"
                onClick={() => void requestNotificationPermission()}
                className="min-h-[40px] px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <Bell className="w-4 h-4" />
                <span>اعلان زنده</span>
              </button>
            )}

            <PWAInstallButton />

            <button
              type="button"
              onClick={() => setDarkMode((d) => !d)}
              aria-label={darkMode ? 'حالت روشن' : 'حالت تاریک'}
              className="min-h-[40px] min-w-[40px] rounded-lg border border-slate-200 dark:border-slate-700 flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
          </div>
        </div>
      </div>

      {/* Main Content Viewport */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 pt-2">
        {errorMsg && (
          <div className="mb-4 rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 px-4 py-3 text-xs text-red-700 dark:text-red-300">
            {errorMsg}
          </div>
        )}

        {isInitializing || !room ? (
          <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-10 space-y-4">
            <div className="h-5 w-48 bg-slate-200 dark:bg-slate-800 rounded animate-pulse" />
            <div className="h-4 w-72 bg-slate-100 dark:bg-slate-800/60 rounded animate-pulse" />
            <div className="h-64 w-full bg-slate-100 dark:bg-slate-800/40 rounded-xl animate-pulse" />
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

      {/* Mobile Bottom Tab Bar (Thumb Zone) */}
      <nav className="md:hidden fixed bottom-0 left-0 right-0 z-40 h-16 pb-safe bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 grid grid-cols-4 items-center">
        <button
          type="button"
          onClick={() => setActiveTab('messages')}
          className={`flex flex-col items-center justify-center min-h-[44px] ${
            activeTab === 'messages' ? 'text-blue-600 dark:text-blue-400' : 'text-slate-500 dark:text-slate-400'
          }`}
        >
          <MessageSquare className="w-5 h-5" />
          <span className="text-[10px] font-medium mt-1">
            پیامک{unreadSmsCount > 0 ? ` (${unreadSmsCount})` : ''}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('calls')}
          className={`flex flex-col items-center justify-center min-h-[44px] ${
            activeTab === 'calls' ? 'text-blue-600 dark:text-blue-400' : 'text-slate-500 dark:text-slate-400'
          }`}
        >
          <Phone className="w-5 h-5" />
          <span className="text-[10px] font-medium mt-1">تماس</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('contacts')}
          className={`flex flex-col items-center justify-center min-h-[44px] ${
            activeTab === 'contacts' ? 'text-blue-600 dark:text-blue-400' : 'text-slate-500 dark:text-slate-400'
          }`}
        >
          <Users className="w-5 h-5" />
          <span className="text-[10px] font-medium mt-1">مخاطبین</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('android')}
          className={`flex flex-col items-center justify-center min-h-[44px] ${
            activeTab === 'android' ? 'text-blue-600 dark:text-blue-400' : 'text-slate-500 dark:text-slate-400'
          }`}
        >
          <Smartphone className="w-5 h-5" />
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
