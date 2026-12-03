import React, {useEffect, useState} from 'react';
import {Mic, MicOff, Phone, PhoneOff, Volume2} from 'lucide-react';
import type {CallRecord, DeviceRole} from '../types/bridge';
import {formatCallDuration} from '../utils/formatters';

interface ActiveCallOverlayProps {
  activeCall: CallRecord | null;
  role: DeviceRole;
  micMuted: boolean;
  audioConnected: boolean;
  micError: string | null;
  onAnswer: (callId: string) => void;
  onEnd: (callId: string, reason?: 'ended' | 'rejected' | 'missed') => void;
  onToggleMute: () => void;
}

export const ActiveCallOverlay: React.FC<ActiveCallOverlayProps> = ({
  activeCall,
  role,
  micMuted,
  audioConnected,
  micError,
  onAnswer,
  onEnd,
  onToggleMute,
}) => {
  const [elapsedSec, setElapsedSec] = useState(0);

  useEffect(() => {
    if (!activeCall || activeCall.status !== 'active' || !activeCall.answeredAt) {
      setElapsedSec(0);
      return;
    }
    const startMs = new Date(activeCall.answeredAt).getTime();
    const update = () => {
      setElapsedSec(Math.max(0, Math.floor((Date.now() - startMs) / 1000)));
    };
    update();
    const timer = setInterval(update, 1000);
    return () => clearInterval(timer);
  }, [activeCall]);

  if (!activeCall || (activeCall.status !== 'ringing' && activeCall.status !== 'active')) {
    return null;
  }

  const isIncomingRinging =
    activeCall.status === 'ringing' &&
    ((role === 'iphone' && activeCall.direction === 'incoming') ||
      (role === 'android' && activeCall.direction === 'outgoing'));

  return (
    <div className="fixed inset-0 z-50 flex flex-col items-center justify-between bg-gradient-to-b from-zinc-900 via-zinc-950 to-black text-white px-6 py-12 backdrop-blur-2xl">
      {/* Top Caller Info (iOS CallKit layout) */}
      <div className="text-center mt-6 max-w-sm w-full">
        <div className="text-xs font-medium text-zinc-400">
          {activeCall.direction === 'incoming'
            ? 'تماس ورودی از گوشی اندروید'
            : 'تماس خروجی از سیم‌کارت اندروید'}
          {activeCall.simSlot ? ` · سیم‌کارت ${activeCall.simSlot === 1 ? '۱' : '۲'}` : ''}
        </div>

        <h3 className="mt-3 text-3xl font-bold tracking-tight text-white">
          {activeCall.contactName || activeCall.number}
        </h3>

        {activeCall.contactName && (
          <div dir="ltr" className="mt-1.5 text-base font-mono-tabular text-zinc-400">
            {activeCall.number}
          </div>
        )}

        <div className="mt-3 text-sm font-medium">
          {activeCall.status === 'ringing' ? (
            <span className="text-zinc-300">
              {isIncomingRinging ? 'در حال زنگ خوردن...' : 'در حال برقراری تماس...'}
            </span>
          ) : (
            <div className="space-y-1">
              <div dir="ltr" className="font-mono-tabular text-lg font-medium text-zinc-200">
                {formatCallDuration(elapsedSec)}
              </div>
              <div className="text-xs text-zinc-400">
                {audioConnected ? 'صدای زنده WebRTC متصل است' : 'تماس فعال'}
              </div>
            </div>
          )}
        </div>

        {micError && (
          <p className="mt-4 text-xs text-amber-300 bg-amber-950/50 border border-amber-800/50 rounded-2xl px-4 py-2.5">
            {micError}
          </p>
        )}
      </div>

      {/* Bottom iOS Call Controls */}
      <div className="w-full max-w-xs space-y-10 mb-4">
        {activeCall.status === 'active' && (
          <div className="flex items-center justify-center gap-10">
            <div className="flex flex-col items-center gap-2">
              <button
                type="button"
                onClick={onToggleMute}
                className={`w-[68px] h-[68px] rounded-full flex items-center justify-center transition-colors ${
                  micMuted
                    ? 'bg-white text-zinc-900'
                    : 'bg-white/15 text-white hover:bg-white/25'
                }`}
                aria-label={micMuted ? 'وصل میکروفون' : 'قطع میکروفون'}
              >
                {micMuted ? <MicOff className="w-7 h-7" /> : <Mic className="w-7 h-7" />}
              </button>
              <span className="text-xs text-zinc-300">
                {micMuted ? 'میکروفون قطع' : 'بی‌صدا'}
              </span>
            </div>

            <div className="flex flex-col items-center gap-2">
              <div
                className={`w-[68px] h-[68px] rounded-full flex items-center justify-center ${
                  audioConnected ? 'bg-white text-zinc-900' : 'bg-white/15 text-zinc-300'
                }`}
              >
                <Volume2 className="w-7 h-7" />
              </div>
              <span className="text-xs text-zinc-300">خروجی صدا</span>
            </div>
          </div>
        )}

        <div className="flex items-center justify-center gap-12">
          {isIncomingRinging && (
            <div className="flex flex-col items-center gap-2.5">
              <button
                type="button"
                onClick={() => onAnswer(activeCall.id)}
                className="w-[72px] h-[72px] rounded-full bg-[#34C759] hover:bg-[#2EB350] text-white flex items-center justify-center shadow-lg transition-transform active:scale-95"
                aria-label="پاسخ دادن"
              >
                <Phone className="w-8 h-8" />
              </button>
              <span className="text-xs text-zinc-200 font-medium">پاسخ</span>
            </div>
          )}

          <div className="flex flex-col items-center gap-2.5">
            <button
              type="button"
              onClick={() =>
                onEnd(activeCall.id, isIncomingRinging ? 'rejected' : 'ended')
              }
              className="w-[72px] h-[72px] rounded-full bg-[#FF3B30] hover:bg-[#E0352B] text-white flex items-center justify-center shadow-lg transition-transform active:scale-95"
              aria-label={isIncomingRinging ? 'رد تماس' : 'پایان تماس'}
            >
              <PhoneOff className="w-8 h-8" />
            </button>
            <span className="text-xs text-zinc-200 font-medium">
              {isIncomingRinging ? 'رد کردن' : 'پایان'}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};
