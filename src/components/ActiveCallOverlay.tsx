import React, {useEffect, useState} from 'react';
import {Mic, MicOff, Phone, PhoneIncoming, PhoneOff, Volume2} from 'lucide-react';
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
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/85 backdrop-blur-md p-4">
      <div className="w-full max-w-sm rounded-3xl bg-slate-900 border border-slate-800 p-8 text-center text-white shadow-2xl">
        <div className="mx-auto w-20 h-20 rounded-full bg-blue-600/20 border border-blue-500/30 flex items-center justify-center">
          {activeCall.status === 'ringing' ? (
            <PhoneIncoming className="w-9 h-9 text-blue-400" />
          ) : (
            <Phone className="w-9 h-9 text-emerald-400" />
          )}
        </div>

        <div className="mt-5">
          <div className="text-xs text-slate-400">
            {activeCall.direction === 'incoming'
              ? 'تماس ورودی از خط اندروید'
              : 'تماس خروجی از طریق اندروید'}
          </div>
          <h3 className="mt-2 text-2xl font-bold tracking-tight text-white">
            {activeCall.contactName || activeCall.number}
          </h3>
          {activeCall.contactName && (
            <div dir="ltr" className="mt-1 text-sm font-mono-tabular text-slate-400">
              {activeCall.number}
            </div>
          )}
        </div>

        <div className="mt-4 text-sm font-medium">
          {activeCall.status === 'ringing' ? (
            <span className="text-blue-300">
              {isIncomingRinging ? 'در حال زنگ خوردن...' : 'در حال برقراری تماس...'}
            </span>
          ) : (
            <div className="space-y-1">
              <div dir="ltr" className="font-mono-tabular text-xl font-semibold text-emerald-400">
                {formatCallDuration(elapsedSec)}
              </div>
              <div className="text-xs text-slate-400">
                {audioConnected ? 'انتقال صوتی زنده WebRTC برقرار است' : 'تماس فعال (در انتظار اتصال صوتی همتا)'}
              </div>
            </div>
          )}
        </div>

        {micError && (
          <p className="mt-3 text-xs text-amber-300 bg-amber-950/50 border border-amber-800/50 rounded-lg px-3 py-2">
            {micError}
          </p>
        )}

        {/* Controls */}
        <div className="mt-8 flex items-center justify-center gap-5">
          {activeCall.status === 'active' && (
            <button
              type="button"
              onClick={onToggleMute}
              className={`min-h-[56px] min-w-[56px] rounded-full flex items-center justify-center transition-colors ${
                micMuted
                  ? 'bg-slate-700 text-amber-300'
                  : 'bg-slate-800 text-slate-200 hover:bg-slate-700'
              }`}
              aria-label={micMuted ? 'وصل میکروفون' : 'قطع میکروفون'}
            >
              {micMuted ? <MicOff className="w-6 h-6" /> : <Mic className="w-6 h-6" />}
            </button>
          )}

          {isIncomingRinging && (
            <button
              type="button"
              onClick={() => onAnswer(activeCall.id)}
              className="min-h-[60px] min-w-[60px] rounded-full bg-emerald-600 hover:bg-emerald-500 text-white flex items-center justify-center shadow-lg transition-transform active:scale-95"
              aria-label="پاسخ دادن"
            >
              <Phone className="w-7 h-7" />
            </button>
          )}

          <button
            type="button"
            onClick={() =>
              onEnd(activeCall.id, isIncomingRinging ? 'rejected' : 'ended')
            }
            className="min-h-[60px] min-w-[60px] rounded-full bg-red-600 hover:bg-red-500 text-white flex items-center justify-center shadow-lg transition-transform active:scale-95"
            aria-label={isIncomingRinging ? 'رد تماس' : 'پایان تماس'}
          >
            <PhoneOff className="w-7 h-7" />
          </button>

          {activeCall.status === 'active' && (
            <div className="min-h-[56px] min-w-[56px] rounded-full bg-slate-800/70 text-slate-300 flex items-center justify-center">
              <Volume2 className={`w-6 h-6 ${audioConnected ? 'text-emerald-400' : 'text-slate-500'}`} />
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
