import {useCallback, useEffect, useRef, useState} from 'react';
import type {
  BridgeContact,
  BridgeRoom,
  CallRecord,
  DeviceRole,
  PendingCommand,
  RoomPresence,
  SimSlot,
  SmsMessage,
  UssdResultPayload,
  WebRtcSignalPayload,
} from '../types/bridge';
import {isUssdCode, safeUuid} from '../utils/formatters';

const STORAGE_CODE_KEY = 'hamseda_room_code';
const STORAGE_ROLE_KEY = 'hamseda_device_role';
const STORAGE_NAME_KEY = 'hamseda_device_name';
const STORAGE_SMS_SOUND_KEY = 'hamseda_sms_sound';

export interface IncomingSmsAlert {
  id: string;
  threadNumber: string;
  contactName?: string;
  body: string;
  simSlot?: SimSlot;
  timestamp: string;
}

function detectInitialRelayUrl(): string {
  if (typeof window === 'undefined') return '';
  return window.location.origin;
}

function detectDefaultRole(): DeviceRole {
  if (typeof navigator === 'undefined') return 'iphone';
  const ua = navigator.userAgent.toLowerCase();
  if (/android/.test(ua)) return 'android';
  return 'iphone';
}

function detectDefaultDeviceName(role: DeviceRole): string {
  if (typeof navigator === 'undefined') return role === 'android' ? 'گوشی اندروید' : 'آیفون';
  const ua = navigator.userAgent;
  if (role === 'android') {
    if (/samsung|sm-/i.test(ua)) return 'سامسونگ اندروید';
    if (/xiaomi|redmi|poco/i.test(ua)) return 'شیائومی اندروید';
    if (/pixel/i.test(ua)) return 'گوگل پیکسل';
    return 'گوشی اندروید';
  }
  if (/iphone/i.test(ua)) return 'آیفون من';
  if (/ipad/i.test(ua)) return 'آیپد من';
  return 'آیفون / وب';
}

export function useBridgeSocket() {
  const [relayBaseUrl] = useState<string>(() => detectInitialRelayUrl());

  const [roomCode, setRoomCode] = useState<string>(() => {
    const params = new URLSearchParams(window.location.search);
    const urlCode = params.get('code')?.trim();
    if (urlCode && /^\d{6}$/.test(urlCode)) {
      localStorage.setItem(STORAGE_CODE_KEY, urlCode);
      return urlCode;
    }
    return localStorage.getItem(STORAGE_CODE_KEY) || '';
  });

  const [role, setRoleState] = useState<DeviceRole>(() => {
    const params = new URLSearchParams(window.location.search);
    const urlRole = params.get('role');
    if (urlRole === 'android' || urlRole === 'iphone') {
      localStorage.setItem(STORAGE_ROLE_KEY, urlRole);
      return urlRole;
    }
    const saved = localStorage.getItem(STORAGE_ROLE_KEY);
    if (saved === 'android' || saved === 'iphone') return saved;
    return detectDefaultRole();
  });

  const [deviceName, setDeviceNameState] = useState<string>(() => {
    return localStorage.getItem(STORAGE_NAME_KEY) || detectDefaultDeviceName(role);
  });

  const [room, setRoom] = useState<BridgeRoom | null>(null);
  const [presence, setPresence] = useState<RoomPresence>({
    androidOnline: false,
    iphoneOnline: false,
    clientCount: 0,
  });
  const [wsConnected, setWsConnected] = useState(false);
  const [isInitializing, setIsInitializing] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // WebRTC & Audio Call state
  const [micMuted, setMicMuted] = useState(false);
  const [audioConnected, setAudioConnected] = useState(false);
  const [micError, setMicError] = useState<string | null>(null);

  // USSD & Android Sync state
  const [lastUssdResult, setLastUssdResult] = useState<UssdResultPayload | null>(null);
  const [syncingContacts, setSyncingContacts] = useState(false);
  const [syncingMessages, setSyncingMessages] = useState(false);
  const [hasMoreAndroidMessages, setHasMoreAndroidMessages] = useState(true);
  const [smsSyncLimit, setSmsSyncLimit] = useState(80);
  const [incomingSmsAlert, setIncomingSmsAlert] = useState<IncomingSmsAlert | null>(null);
  const [soundAlertsEnabled, setSoundAlertsEnabledState] = useState<boolean>(() => {
    if (typeof localStorage === 'undefined') return true;
    return localStorage.getItem(STORAGE_SMS_SOUND_KEY) !== 'false';
  });

  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const reconnectAttemptRef = useRef(0);
  const pendingSendQueueRef = useRef<Array<{event: string; payload: unknown}>>([]);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);
  const ringIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const syncTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const bannerTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const soundAlertsRef = useRef(soundAlertsEnabled);
  const seenIncomingIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    soundAlertsRef.current = soundAlertsEnabled;
  }, [soundAlertsEnabled]);

  const setSoundAlertsEnabled = useCallback((enabled: boolean) => {
    setSoundAlertsEnabledState(enabled);
    soundAlertsRef.current = enabled;
    try {
      localStorage.setItem(STORAGE_SMS_SOUND_KEY, String(enabled));
    } catch {
      // Ignore storage failures
    }
  }, []);

  // Unlock Web Audio context on first user gesture so iOS Safari can play incoming SMS chimes
  useEffect(() => {
    const unlockAudio = () => {
      try {
        const Ctx =
          window.AudioContext ||
          (window as unknown as {webkitAudioContext: typeof AudioContext}).webkitAudioContext;
        if (!Ctx) return;
        if (!audioCtxRef.current) {
          audioCtxRef.current = new Ctx();
        }
        if (audioCtxRef.current.state === 'suspended') {
          void audioCtxRef.current.resume();
        }
      } catch {
        // Ignore audio errors
      }
    };
    window.addEventListener('pointerdown', unlockAudio, {passive: true});
    window.addEventListener('keydown', unlockAudio, {passive: true});
    return () => {
      window.removeEventListener('pointerdown', unlockAudio);
      window.removeEventListener('keydown', unlockAudio);
    };
  }, []);

  const stopRingtone = useCallback(() => {
    if (ringIntervalRef.current) {
      clearInterval(ringIntervalRef.current);
      ringIntervalRef.current = null;
    }
  }, []);

  const playSmsChime = useCallback(() => {
    if (!soundAlertsRef.current) return;
    try {
      const Ctx =
        window.AudioContext ||
        (window as unknown as {webkitAudioContext: typeof AudioContext}).webkitAudioContext;
      if (!Ctx) return;
      if (!audioCtxRef.current) {
        audioCtxRef.current = new Ctx();
      }
      const ctx = audioCtxRef.current;
      if (ctx.state === 'suspended') {
        void ctx.resume();
      }
      const now = ctx.currentTime;
      const notes = [880, 1174.66];
      notes.forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, now + idx * 0.11);
        gain.gain.setValueAtTime(0.001, now + idx * 0.11);
        gain.gain.exponentialRampToValueAtTime(0.09, now + idx * 0.11 + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.11 + 0.24);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + idx * 0.11);
        osc.stop(now + idx * 0.11 + 0.26);
      });
    } catch {
      // Audio playback blocked before user gesture
    }
  }, []);

  const showSystemNotification = useCallback(async (title: string, body: string, tag: string) => {
    if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
    try {
      if ('serviceWorker' in navigator) {
        const reg = await navigator.serviceWorker.getRegistration();
        if (reg && typeof reg.showNotification === 'function') {
          await reg.showNotification(title, {
            body,
            icon: './pwa-192x192.png',
            badge: './pwa-192x192.png',
            tag,
          });
          return;
        }
      }
      new Notification(title, {
        body,
        icon: './pwa-192x192.png',
        tag,
      });
    } catch {
      // Ignore Notification errors on restricted browsers
    }
  }, []);

  const dismissIncomingSmsAlert = useCallback(() => {
    if (bannerTimerRef.current) {
      clearTimeout(bannerTimerRef.current);
      bannerTimerRef.current = null;
    }
    setIncomingSmsAlert(null);
  }, []);

  const presentIncomingSmsNotification = useCallback(
    (msg: IncomingSmsAlert, forceSystemNotification = false) => {
      setIncomingSmsAlert(msg);
      if (bannerTimerRef.current) {
        clearTimeout(bannerTimerRef.current);
      }
      bannerTimerRef.current = setTimeout(() => {
        setIncomingSmsAlert((curr) => (curr?.id === msg.id ? null : curr));
      }, 7000);

      playSmsChime();

      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        try {
          navigator.vibrate([90, 50, 90]);
        } catch {
          // Ignore vibration restrictions
        }
      }

      if (document.hidden) {
        document.title = `پیام جدید از ${msg.contactName || msg.threadNumber} — هم‌صدا`;
      }

      if (document.hidden || forceSystemNotification) {
        void showSystemNotification(
          msg.contactName || msg.threadNumber,
          msg.body,
          `sms-${msg.threadNumber}`
        );
      }
    },
    [playSmsChime, showSystemNotification]
  );

  const playRingBurst = useCallback(() => {
    try {
      const Ctx = window.AudioContext || (window as unknown as {webkitAudioContext: typeof AudioContext}).webkitAudioContext;
      if (!Ctx) return;
      if (!audioCtxRef.current) {
        audioCtxRef.current = new Ctx();
      }
      const ctx = audioCtxRef.current;
      if (ctx.state === 'suspended') {
        void ctx.resume();
      }
      const now = ctx.currentTime;
      [0, 0.22].forEach((offset, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(idx === 0 ? 523.25 : 659.25, now + offset);
        gain.gain.setValueAtTime(0.001, now + offset);
        gain.gain.exponentialRampToValueAtTime(0.08, now + offset + 0.03);
        gain.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.18);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + offset);
        osc.stop(now + offset + 0.2);
      });
    } catch {
      // Audio playback blocked before user gesture
    }
  }, []);

  const startRingtone = useCallback(() => {
    if (ringIntervalRef.current) return;
    playRingBurst();
    ringIntervalRef.current = setInterval(playRingBurst, 1800);
  }, [playRingBurst]);

  const cleanupWebRTC = useCallback(() => {
    if (pcRef.current) {
      pcRef.current.onicecandidate = null;
      pcRef.current.ontrack = null;
      pcRef.current.onconnectionstatechange = null;
      pcRef.current.close();
      pcRef.current = null;
    }
    if (localStreamRef.current) {
      for (const track of localStreamRef.current.getTracks()) {
        track.stop();
      }
      localStreamRef.current = null;
    }
    if (remoteAudioRef.current) {
      remoteAudioRef.current.srcObject = null;
    }
    setAudioConnected(false);
    setMicMuted(false);
  }, []);

  const sendEvent = useCallback((event: string, payload: unknown) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({event, payload}));
    } else {
      pendingSendQueueRef.current.push({event, payload});
    }
  }, []);

  const createPeerConnection = useCallback(
    async (callId: string): Promise<RTCPeerConnection | null> => {
      try {
        setMicError(null);
        const pc = new RTCPeerConnection({
          iceServers: [],
        });
        pcRef.current = pc;

        pc.onicecandidate = (e) => {
          if (e.candidate) {
            sendEvent('webrtc:signal', {
              callId,
              kind: 'ice',
              candidate: e.candidate.toJSON(),
            });
          }
        };

        pc.ontrack = (e) => {
          if (!remoteAudioRef.current) {
            remoteAudioRef.current = new Audio();
            remoteAudioRef.current.autoplay = true;
          }
          remoteAudioRef.current.srcObject = e.streams[0];
          void remoteAudioRef.current.play().catch(() => {});
          setAudioConnected(true);
        };

        pc.onconnectionstatechange = () => {
          if (pc.connectionState === 'connected') {
            setAudioConnected(true);
          } else if (pc.connectionState === 'disconnected' || pc.connectionState === 'failed' || pc.connectionState === 'closed') {
            setAudioConnected(false);
          }
        };

        if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
          try {
            const stream = await navigator.mediaDevices.getUserMedia({audio: true, video: false});
            localStreamRef.current = stream;
            for (const track of stream.getTracks()) {
              pc.addTrack(track, stream);
            }
          } catch {
            setMicError('دسترسی میکروفون داده نشد؛ صدا فقط به صورت یک‌طرفه دریافت می‌شود.');
          }
        }

        return pc;
      } catch {
        setMicError('مرورگر از تماس صوتی زنده پشتیبانی نمی‌کند.');
        return null;
      }
    },
    [sendEvent]
  );

  const handleWebRtcSignal = useCallback(
    async (signal: WebRtcSignalPayload) => {
      if (signal.kind === 'offer' && signal.sdp) {
        const pc = pcRef.current || (await createPeerConnection(signal.callId));
        if (!pc) return;
        await pc.setRemoteDescription(new RTCSessionDescription(signal.sdp));
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        sendEvent('webrtc:signal', {
          callId: signal.callId,
          kind: 'answer',
          sdp: answer,
        });
      } else if (signal.kind === 'answer' && signal.sdp && pcRef.current) {
        await pcRef.current.setRemoteDescription(new RTCSessionDescription(signal.sdp));
      } else if (signal.kind === 'ice' && signal.candidate && pcRef.current) {
        try {
          await pcRef.current.addIceCandidate(new RTCIceCandidate(signal.candidate));
        } catch {
          // Ignore stale ICE candidates
        }
      }
    },
    [createPeerConnection, sendEvent]
  );

  const startWebRtcOffer = useCallback(
    async (callId: string) => {
      const pc = await createPeerConnection(callId);
      if (!pc) return;
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      sendEvent('webrtc:signal', {
        callId,
        kind: 'offer',
        sdp: offer,
      });
    },
    [createPeerConnection, sendEvent]
  );

  const toggleMicMute = useCallback(() => {
    if (!localStreamRef.current) return;
    const next = !micMuted;
    for (const track of localStreamRef.current.getAudioTracks()) {
      track.enabled = !next;
    }
    setMicMuted(next);
  }, [micMuted]);

  // Initialize room code if empty
  useEffect(() => {
    let active = true;
    async function ensureRoom() {
      if (!relayBaseUrl) {
        if (active) {
          setIsInitializing(false);
          setErrorMsg('اتصال محلی وای‌فای / هات‌اسپات آماده نیست. لینک نمایش‌داده‌شده در برنامه اندروید را باز کنید.');
        }
        return;
      }
      setIsInitializing(true);
      setErrorMsg(null);
      try {
        if (roomCode && /^\d{6}$/.test(roomCode)) {
          const check = await fetch(`${relayBaseUrl}/api/rooms/${roomCode}`);
          if (check.ok) {
            const data = (await check.json()) as {room: BridgeRoom; presence: RoomPresence};
            if (active) {
              setRoom(data.room);
              setPresence(data.presence);
              setIsInitializing(false);
            }
            return;
          }
        }
        const res = await fetch(`${relayBaseUrl}/api/rooms`, {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify(roomCode && /^\d{6}$/.test(roomCode) ? {code: roomCode} : {}),
        });
        if (!res.ok) throw new Error('خطا در ایجاد اتاق اتصال');
        const data = (await res.json()) as {room: BridgeRoom; presence: RoomPresence};
        if (active) {
          localStorage.setItem(STORAGE_CODE_KEY, data.room.code);
          setRoomCode(data.room.code);
          setRoom(data.room);
          setPresence(data.presence);
          setIsInitializing(false);
        }
      } catch {
        if (active) {
          setErrorMsg('امکان اتصال محلی وای‌فای / هات‌اسپات وجود ندارد. مطمئن شوید سرویس هم‌صدا روی اندروید فعال است و هر دو گوشی به یک هات‌اسپات یا وای‌فای وصل هستند.');
          setIsInitializing(false);
        }
      }
    }
    void ensureRoom();
    return () => {
      active = false;
    };
  }, [roomCode, relayBaseUrl]);

  // Connect WebSocket when roomCode, role, deviceName, or relayBaseUrl changes
  useEffect(() => {
    if (!roomCode || !/^\d{6}$/.test(roomCode) || !relayBaseUrl) return;
    let disposed = false;

    const connect = () => {
      if (disposed) return;
      const wsBase = relayBaseUrl.replace(/^http/i, 'ws');
      const wsUrl = `${wsBase}/ws?code=${encodeURIComponent(roomCode)}&role=${encodeURIComponent(role)}&name=${encodeURIComponent(deviceName)}`;
      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      ws.onopen = () => {
        if (disposed) return;
        setWsConnected(true);
        setErrorMsg(null);
        reconnectAttemptRef.current = 0;

        // Flush buffered events
        while (pendingSendQueueRef.current.length > 0) {
          const queued = pendingSendQueueRef.current.shift();
          if (queued) {
            ws.send(JSON.stringify(queued));
          }
        }

        // Send Android battery telemetry if supported
        if (role === 'android' && 'getBattery' in navigator) {
          void (navigator as unknown as {getBattery: () => Promise<{level: number}>})
            .getBattery()
            .then((bat) => {
              ws.send(
                JSON.stringify({
                  event: 'device:telemetry',
                  payload: {
                    name: deviceName,
                    battery: Math.round(bat.level * 100),
                  },
                })
              );
            })
            .catch(() => {});
        }
      };

      ws.onmessage = (evt) => {
        let msg: {event?: string; payload?: unknown};
        try {
          msg = JSON.parse(evt.data as string) as {event?: string; payload?: unknown};
        } catch {
          return;
        }

        const {event, payload} = msg;

        if (event === 'room:sync') {
          const data = payload as {room: BridgeRoom; presence: RoomPresence};
          setRoom(data.room);
          setPresence(data.presence);
        } else if (event === 'presence:update') {
          const data = payload as {
            presence: RoomPresence;
            androidDevice: BridgeRoom['androidDevice'];
            iphoneDevice: BridgeRoom['iphoneDevice'];
          };
          setPresence(data.presence);
          setRoom((prev) =>
            prev
              ? {
                  ...prev,
                  androidDevice: data.androidDevice,
                  iphoneDevice: data.iphoneDevice,
                }
              : prev
          );
        } else if (event === 'device:updated') {
          const data = payload as {
            androidDevice: BridgeRoom['androidDevice'];
            iphoneDevice: BridgeRoom['iphoneDevice'];
          };
          setRoom((prev) =>
            prev
              ? {
                  ...prev,
                  androidDevice: data.androidDevice,
                  iphoneDevice: data.iphoneDevice,
                }
              : prev
          );
        } else if (event === 'sms:created') {
          const created = payload as SmsMessage;
          setRoom((prev) => {
            if (!prev) return prev;
            if (prev.messages.some((m) => m.id === created.id)) return prev;
            return {...prev, messages: [...prev.messages, created]};
          });
          if (
            created.direction === 'incoming' &&
            role === 'iphone' &&
            !seenIncomingIdsRef.current.has(created.id)
          ) {
            seenIncomingIdsRef.current.add(created.id);
            presentIncomingSmsNotification({
              id: created.id,
              threadNumber: created.threadNumber,
              contactName: created.contactName,
              body: created.body,
              simSlot: created.simSlot,
              timestamp: created.timestamp,
            });
          }
        } else if (event === 'sms:updated') {
          const updated = payload as SmsMessage;
          setRoom((prev) =>
            prev
              ? {
                  ...prev,
                  messages: prev.messages.map((m) => (m.id === updated.id ? updated : m)),
                }
              : prev
          );
        } else if (event === 'thread:read') {
          const {threadNumber} = payload as {threadNumber: string};
          setRoom((prev) =>
            prev
              ? {
                  ...prev,
                  messages: prev.messages.map((m) =>
                    m.threadNumber === threadNumber ? {...m, read: true} : m
                  ),
                }
              : prev
          );
        } else if (event === 'call:state') {
          const call = payload as CallRecord;
          setRoom((prev) => {
            if (!prev) return prev;
            const exists = prev.calls.some((c) => c.id === call.id);
            const calls = exists
              ? prev.calls.map((c) => (c.id === call.id ? call : c))
              : [call, ...prev.calls];
            return {...prev, calls};
          });
          if (call.status === 'ringing' && call.direction === 'incoming' && role === 'iphone') {
            startRingtone();
            if (document.hidden) {
              void showSystemNotification(
                'تماس ورودی از اندروید',
                call.contactName ? `${call.contactName} (${call.number})` : call.number,
                `call-${call.id}`
              );
            }
          } else if (call.status !== 'ringing') {
            stopRingtone();
            if (call.status === 'ended' || call.status === 'missed' || call.status === 'rejected') {
              cleanupWebRTC();
            }
          }
        } else if (event === 'command:queued') {
          const cmd = payload as PendingCommand;
          setRoom((prev) => {
            if (!prev) return prev;
            if (prev.commands.some((c) => c.id === cmd.id)) return prev;
            return {...prev, commands: [...prev.commands, cmd]};
          });
        } else if (event === 'command:updated') {
          const cmd = payload as PendingCommand;
          setRoom((prev) =>
            prev
              ? {
                  ...prev,
                  commands: prev.commands.map((c) => (c.id === cmd.id ? cmd : c)),
                }
              : prev
          );
        } else if (event === 'contacts:sync') {
          const contacts = payload as BridgeContact[];
          setSyncingContacts(false);
          setRoom((prev) => (prev ? {...prev, contacts} : prev));
        } else if (event === 'sms:bulk_synced') {
          const data = payload as {messages: SmsMessage[]; hasMore?: boolean};
          setSyncingMessages(false);
          setHasMoreAndroidMessages(Boolean(data.hasMore));
          setRoom((prev) => (prev ? {...prev, messages: data.messages} : prev));
        } else if (event === 'ussd:result') {
          setLastUssdResult(payload as UssdResultPayload);
        } else if (event === 'webrtc:signal') {
          void handleWebRtcSignal(payload as WebRtcSignalPayload);
        }
      };

      ws.onclose = () => {
        if (disposed) return;
        setWsConnected(false);
        const delay = Math.min(10000, 1000 * Math.pow(2, reconnectAttemptRef.current));
        reconnectAttemptRef.current += 1;
        reconnectTimerRef.current = setTimeout(connect, delay);
      };
    };

    connect();

    return () => {
      disposed = true;
      if (reconnectTimerRef.current) clearTimeout(reconnectTimerRef.current);
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
      if (bannerTimerRef.current) clearTimeout(bannerTimerRef.current);
      stopRingtone();
    };
  }, [
    roomCode,
    role,
    deviceName,
    relayBaseUrl,
    startRingtone,
    stopRingtone,
    cleanupWebRTC,
    handleWebRtcSignal,
    presentIncomingSmsNotification,
    showSystemNotification,
  ]);

  const switchRole = useCallback(
    (nextRole: DeviceRole) => {
      localStorage.setItem(STORAGE_ROLE_KEY, nextRole);
      setRoleState(nextRole);
      const nextName = detectDefaultDeviceName(nextRole);
      localStorage.setItem(STORAGE_NAME_KEY, nextName);
      setDeviceNameState(nextName);
    },
    []
  );

  const setDeviceName = useCallback((name: string) => {
    const clean = name.trim() || 'دستگاه من';
    localStorage.setItem(STORAGE_NAME_KEY, clean);
    setDeviceNameState(clean);
  }, []);

  const joinRoomCode = useCallback(async (newCode: string): Promise<boolean> => {
    const clean = newCode.trim();
    if (!/^\d{6}$/.test(clean)) return false;
    localStorage.setItem(STORAGE_CODE_KEY, clean);
    setRoomCode(clean);
    return true;
  }, []);

  const createNewRoom = useCallback(async () => {
    const res = await fetch(`${relayBaseUrl}/api/rooms`, {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: '{}',
    });
    if (!res.ok) return;
    const data = (await res.json()) as {room: BridgeRoom; presence: RoomPresence};
    localStorage.setItem(STORAGE_CODE_KEY, data.room.code);
    setRoomCode(data.room.code);
    setRoom(data.room);
    setPresence(data.presence);
  }, [relayBaseUrl]);

  // Actions
  const sendSms = useCallback(
    (to: string, body: string, contactName?: string, simSlot?: SimSlot) => {
      const id = safeUuid();
      sendEvent('sms:send', {id, to, body, contactName, simSlot});
    },
    [sendEvent]
  );

  const ingestAndroidSms = useCallback(
    (from: string, body: string, contactName?: string) => {
      const id = safeUuid();
      sendEvent('sms:incoming', {id, from, body, contactName});
    },
    [sendEvent]
  );

  const markThreadRead = useCallback(
    (threadNumber: string) => {
      sendEvent('sms:mark_read', {threadNumber});
    },
    [sendEvent]
  );

  const updateSmsStatus = useCallback(
    (messageId: string, status: 'sent' | 'failed') => {
      sendEvent('sms:status', {messageId, status});
    },
    [sendEvent]
  );

  const dialCall = useCallback(
    async (to: string, contactName?: string, simSlot: SimSlot = 1) => {
      const callId = safeUuid();
      sendEvent('call:dial', {id: callId, to, contactName, simSlot});
      if (!isUssdCode(to)) {
        await startWebRtcOffer(callId);
      }
      return callId;
    },
    [sendEvent, startWebRtcOffer]
  );

  const triggerAndroidIncomingCall = useCallback(
    async (from: string, contactName?: string) => {
      const callId = safeUuid();
      sendEvent('call:incoming', {id: callId, from, contactName});
      await startWebRtcOffer(callId);
      return callId;
    },
    [sendEvent, startWebRtcOffer]
  );

  const answerCall = useCallback(
    async (callId: string) => {
      stopRingtone();
      sendEvent('call:answer', {callId});
      if (!pcRef.current) {
        await startWebRtcOffer(callId);
      }
    },
    [sendEvent, stopRingtone, startWebRtcOffer]
  );

  const endCall = useCallback(
    (callId: string, reason: 'ended' | 'rejected' | 'missed' = 'ended') => {
      stopRingtone();
      cleanupWebRTC();
      sendEvent('call:end', {callId, reason});
    },
    [sendEvent, stopRingtone, cleanupWebRTC]
  );

  const ackCommand = useCallback(
    (commandId: string, status: 'acked' | 'failed' = 'acked') => {
      sendEvent('command:ack', {commandId, status});
    },
    [sendEvent]
  );

  const upsertContact = useCallback(
    (contact: {id?: string; name: string; number: string; notes?: string}) => {
      sendEvent('contact:upsert', contact);
    },
    [sendEvent]
  );

  const deleteContact = useCallback(
    (id: string) => {
      sendEvent('contact:delete', {id});
    },
    [sendEvent]
  );

  const sendTelemetry = useCallback(
    (telemetry: {name?: string; battery?: number; simOperator?: string; signalStrength?: number}) => {
      sendEvent('device:telemetry', telemetry);
    },
    [sendEvent]
  );

  const requestSyncContacts = useCallback(() => {
    setSyncingContacts(true);
    sendEvent('sync:request', {scope: 'contacts'});
    if (syncTimeoutRef.current) clearTimeout(syncTimeoutRef.current);
    syncTimeoutRef.current = setTimeout(() => {
      setSyncingContacts(false);
    }, 10000);
  }, [sendEvent]);

  const requestSyncMessages = useCallback(
    (loadMore = false) => {
      const nextLimit = loadMore ? Math.min(400, smsSyncLimit + 80) : smsSyncLimit;
      if (loadMore) setSmsSyncLimit(nextLimit);
      setSyncingMessages(true);
      sendEvent('sync:request', {scope: 'messages', limit: nextLimit});
      if (syncTimeoutRef.current) clearTimeout(syncTimeoutRef.current);
      syncTimeoutRef.current = setTimeout(() => {
        setSyncingMessages(false);
      }, 10000);
    },
    [sendEvent, smsSyncLimit]
  );

  const clearUssdResult = useCallback(() => {
    setLastUssdResult(null);
  }, []);

  const triggerTestSmsNotification = useCallback(() => {
    presentIncomingSmsNotification(
      {
        id: `test-${Date.now()}`,
        threadNumber: '09123456789',
        contactName: 'تست اعلان پیامک',
        body: 'اعلان دریافت پیامک‌های ورودی روی آیفون فعال و آماده است.',
        simSlot: 1,
        timestamp: new Date().toISOString(),
      },
      true
    );
  }, [presentIncomingSmsNotification]);

  return {
    relayBaseUrl,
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
    hasMoreAndroidMessages,
    incomingSmsAlert,
    soundAlertsEnabled,
    switchRole,
    setDeviceName,
    joinRoomCode,
    createNewRoom,
    sendSms,
    ingestAndroidSms,
    markThreadRead,
    updateSmsStatus,
    dialCall,
    triggerAndroidIncomingCall,
    answerCall,
    endCall,
    ackCommand,
    upsertContact,
    deleteContact,
    sendTelemetry,
    requestSyncContacts,
    requestSyncMessages,
    clearUssdResult,
    toggleMicMute,
    dismissIncomingSmsAlert,
    setSoundAlertsEnabled,
    triggerTestSmsNotification,
  };
}
