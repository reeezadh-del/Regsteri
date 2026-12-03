import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import express from 'express';
import {createServer as createViteServer} from 'vite';
import {WebSocket, WebSocketServer} from 'ws';
import type {
  BridgeContact,
  BridgeRoom,
  CallRecord,
  CommandStatus,
  DeviceRole,
  PendingCommand,
  RoomPresence,
  SimCardInfo,
  SimSlot,
  SmsMessage,
} from './src/types/bridge.ts';

const PORT = Number(process.env.PORT || 3000);
const IS_PROD = process.env.NODE_ENV === 'production';
const DATA_DIR = path.resolve(process.cwd(), 'data');
const STORE_PATH = path.join(DATA_DIR, 'bridge-rooms.json');

interface ClientMeta {
  ws: WebSocket;
  code: string;
  role: DeviceRole;
  deviceName: string;
}

const rooms = new Map<string, BridgeRoom>();
const roomClients = new Map<string, Set<ClientMeta>>();

function ensureDataDir(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, {recursive: true});
  }
}

function loadRoomsFromDisk(): void {
  try {
    ensureDataDir();
    if (!fs.existsSync(STORE_PATH)) {
      return;
    }
    const raw = fs.readFileSync(STORE_PATH, 'utf8');
    const parsed = JSON.parse(raw) as Record<string, BridgeRoom>;
    for (const [code, room] of Object.entries(parsed)) {
      room.androidDevice.connected = false;
      room.iphoneDevice.connected = false;
      rooms.set(code, room);
    }
  } catch (err) {
    console.error('Failed to load persisted rooms:', err);
  }
}

let saveTimer: ReturnType<typeof setTimeout> | null = null;
function schedulePersist(): void {
  if (saveTimer) {
    clearTimeout(saveTimer);
  }
  saveTimer = setTimeout(() => {
    try {
      ensureDataDir();
      const obj: Record<string, BridgeRoom> = {};
      for (const [code, room] of rooms.entries()) {
        obj[code] = room;
      }
      fs.writeFileSync(STORE_PATH, JSON.stringify(obj, null, 2), 'utf8');
    } catch (err) {
      console.error('Failed to persist rooms:', err);
    }
  }, 150);
}

function generateRoomCode(): string {
  let code = '';
  do {
    code = String(crypto.randomInt(100000, 999999));
  } while (rooms.has(code));
  return code;
}

function createRoom(preferredCode?: string): BridgeRoom {
  const validCode =
    preferredCode && /^\d{6}$/.test(preferredCode) && !rooms.has(preferredCode)
      ? preferredCode
      : generateRoomCode();
  const room: BridgeRoom = {
    code: validCode,
    bridgeToken: crypto.randomBytes(16).toString('hex'),
    createdAt: new Date().toISOString(),
    androidDevice: {
      name: 'گوشی اندروید',
      connected: false,
    },
    iphoneDevice: {
      name: 'آیفون',
      connected: false,
    },
    messages: [],
    calls: [],
    contacts: [],
    commands: [],
  };
  rooms.set(validCode, room);
  schedulePersist();
  return room;
}

function getOrCreateRoom(code: string): BridgeRoom {
  const existing = rooms.get(code);
  if (existing) {
    return existing;
  }
  return createRoom(code);
}

function computePresence(code: string): RoomPresence {
  const set = roomClients.get(code);
  if (!set) {
    return {androidOnline: false, iphoneOnline: false, clientCount: 0};
  }
  let androidOnline = false;
  let iphoneOnline = false;
  for (const client of set) {
    if (client.ws.readyState === WebSocket.OPEN) {
      if (client.role === 'android') androidOnline = true;
      if (client.role === 'iphone') iphoneOnline = true;
    }
  }
  return {
    androidOnline,
    iphoneOnline,
    clientCount: set.size,
  };
}

function broadcast(code: string, event: string, payload: unknown, except?: ClientMeta): void {
  const set = roomClients.get(code);
  if (!set) return;
  const serialized = JSON.stringify({event, payload});
  for (const client of set) {
    if (except && client === except) continue;
    if (client.ws.readyState === WebSocket.OPEN) {
      client.ws.send(serialized);
    }
  }
}

function sendToRole(code: string, targetRole: DeviceRole, event: string, payload: unknown): void {
  const set = roomClients.get(code);
  if (!set) return;
  const serialized = JSON.stringify({event, payload});
  for (const client of set) {
    if (client.role === targetRole && client.ws.readyState === WebSocket.OPEN) {
      client.ws.send(serialized);
    }
  }
}

function normalizeDigitsOnly(input: string): string {
  return input
    .trim()
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
}

function normalizePhone(input: string): string {
  return normalizeDigitsOnly(input).replace(/[^\d+]/g, '');
}

function normalizeDialTarget(input: string): string {
  return normalizeDigitsOnly(input).replace(/[^\d+*#]/g, '');
}

function normalizeSmsAddress(input: string): string {
  const converted = normalizeDigitsOnly(input);
  if (!converted) return '';
  if (/[a-zA-Z\u0600-\u06FF]/.test(converted)) {
    return converted.slice(0, 48);
  }
  return converted.replace(/[^\d+]/g, '');
}

function parseSimSlot(raw: unknown): SimSlot | undefined {
  if (raw === 1 || raw === '1') return 1;
  if (raw === 2 || raw === '2') return 2;
  return undefined;
}

function resolveContactName(room: BridgeRoom, phone: string, explicitName?: string): string | undefined {
  if (explicitName && explicitName.trim()) return explicitName.trim();
  const normalized = normalizePhone(phone);
  if (!normalized) return undefined;
  const match = room.contacts.find((c) => {
    const cn = normalizePhone(c.number);
    return cn === normalized || (cn.length >= 9 && normalized.endsWith(cn.slice(-9)));
  });
  return match?.name;
}

function extractToken(req: express.Request): string | undefined {
  const headerToken = req.header('x-bridge-token');
  if (headerToken) return headerToken;
  const auth = req.header('authorization');
  if (auth && auth.toLowerCase().startsWith('bearer ')) {
    return auth.slice(7).trim();
  }
  if (typeof req.query.token === 'string') return req.query.token;
  if (req.body && typeof req.body === 'object' && typeof req.body.token === 'string') {
    return req.body.token;
  }
  return undefined;
}

async function startServer(): Promise<void> {
  loadRoomsFromDisk();

  const app = express();
  app.use(express.json({limit: '5mb'}));
  app.use((req, res, next) => {
    res.header('Access-Control-Allow-Origin', '*');
    res.header('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.header('Access-Control-Allow-Headers', 'Content-Type, Authorization, x-bridge-token');
    if (req.method === 'OPTIONS') {
      res.sendStatus(204);
      return;
    }
    next();
  });

  app.get('/api/health', (_req, res) => {
    res.json({ok: true, rooms: rooms.size, uptimeSec: Math.round(process.uptime())});
  });

  app.post('/api/rooms', (req, res) => {
    const requestedCode =
      req.body && typeof req.body.code === 'string' ? req.body.code.trim() : undefined;
    if (requestedCode && /^\d{6}$/.test(requestedCode)) {
      const existing = rooms.get(requestedCode);
      if (existing) {
        res.json({room: existing, presence: computePresence(existing.code)});
        return;
      }
    }
    const room = createRoom(requestedCode);
    res.status(201).json({room, presence: computePresence(room.code)});
  });

  app.get('/api/rooms/:code', (req, res) => {
    const code = req.params.code.trim();
    if (!/^\d{6}$/.test(code)) {
      res.status(400).json({error: 'کد جفت‌سازی باید ۶ رقم باشد.'});
      return;
    }
    const room = rooms.get(code);
    if (!room) {
      res.status(404).json({error: 'اتاق جفت‌سازی با این کد یافت نشد.'});
      return;
    }
    res.json({room, presence: computePresence(code)});
  });

  // Real Android Webhook: Incoming SMS from native Android receiver / MacroDroid / Tasker
  app.post('/api/webhook/:code/sms', (req, res) => {
    const code = req.params.code.trim();
    const room = rooms.get(code);
    if (!room) {
      res.status(404).json({error: 'Room not found'});
      return;
    }
    const token = extractToken(req);
    if (!token || token !== room.bridgeToken) {
      res.status(401).json({error: 'Invalid bridge token'});
      return;
    }

    const fromRaw = typeof req.body?.from === 'string' ? req.body.from : '';
    const bodyText = typeof req.body?.body === 'string' ? req.body.body : '';
    const contactNameRaw = typeof req.body?.contactName === 'string' ? req.body.contactName : undefined;
    const msgId = typeof req.body?.id === 'string' && req.body.id ? req.body.id : crypto.randomUUID();

    const from = normalizeSmsAddress(fromRaw);
    if (!from || !bodyText.trim()) {
      res.status(400).json({error: 'Both "from" and "body" are required.'});
      return;
    }

    // Idempotency guard
    const existing = room.messages.find((m) => m.id === msgId);
    if (existing) {
      res.json({ok: true, message: existing, deduplicated: true});
      return;
    }

    const msg: SmsMessage = {
      id: msgId,
      threadNumber: from,
      contactName: resolveContactName(room, from, contactNameRaw),
      body: bodyText.trim(),
      direction: 'incoming',
      status: 'received',
      timestamp: new Date().toISOString(),
      read: false,
      simSlot: parseSimSlot(req.body?.simSlot),
    };

    room.messages.push(msg);
    room.androidDevice.lastSeenAt = new Date().toISOString();
    schedulePersist();
    broadcast(code, 'sms:created', msg);
    res.status(201).json({ok: true, message: msg});
  });

  // Real Android Webhook: Incoming / Active / Ended Cellular Call state
  app.post('/api/webhook/:code/call', (req, res) => {
    const code = req.params.code.trim();
    const room = rooms.get(code);
    if (!room) {
      res.status(404).json({error: 'Room not found'});
      return;
    }
    const token = extractToken(req);
    if (!token || token !== room.bridgeToken) {
      res.status(401).json({error: 'Invalid bridge token'});
      return;
    }

    const numberRaw = typeof req.body?.from === 'string' ? req.body.from : String(req.body?.number || '');
    const stateRaw = typeof req.body?.state === 'string' ? req.body.state : 'ringing';
    const contactNameRaw = typeof req.body?.contactName === 'string' ? req.body.contactName : undefined;
    const callId = typeof req.body?.id === 'string' && req.body.id ? req.body.id : undefined;

    const number = normalizePhone(numberRaw);
    if (!number && !callId) {
      res.status(400).json({error: 'Phone number or call id required.'});
      return;
    }

    room.androidDevice.lastSeenAt = new Date().toISOString();

    if (stateRaw === 'ringing') {
      const existing = callId ? room.calls.find((c) => c.id === callId) : undefined;
      if (existing) {
        res.json({ok: true, call: existing});
        return;
      }
      const call: CallRecord = {
        id: callId || crypto.randomUUID(),
        number,
        contactName: resolveContactName(room, number, contactNameRaw),
        direction: 'incoming',
        status: 'ringing',
        startedAt: new Date().toISOString(),
        durationSec: 0,
      };
      room.calls.unshift(call);
      schedulePersist();
      broadcast(code, 'call:state', call);
      res.status(201).json({ok: true, call});
      return;
    }

    const targetCall = callId
      ? room.calls.find((c) => c.id === callId)
      : room.calls.find((c) => c.number === number && (c.status === 'ringing' || c.status === 'active'));

    if (!targetCall) {
      const fallbackCall: CallRecord = {
        id: callId || crypto.randomUUID(),
        number,
        contactName: resolveContactName(room, number, contactNameRaw),
        direction: stateRaw === 'missed' ? 'missed' : 'incoming',
        status: stateRaw === 'missed' ? 'missed' : stateRaw === 'active' ? 'active' : 'ended',
        startedAt: new Date().toISOString(),
        durationSec: Number(req.body?.durationSec || 0),
      };
      room.calls.unshift(fallbackCall);
      schedulePersist();
      broadcast(code, 'call:state', fallbackCall);
      res.json({ok: true, call: fallbackCall});
      return;
    }

    const now = new Date();
    if (stateRaw === 'active') {
      targetCall.status = 'active';
      targetCall.answeredAt = now.toISOString();
    } else if (stateRaw === 'missed' || stateRaw === 'rejected') {
      targetCall.status = stateRaw;
      targetCall.direction = stateRaw === 'missed' ? 'missed' : targetCall.direction;
      targetCall.endedAt = now.toISOString();
    } else {
      targetCall.status = 'ended';
      targetCall.endedAt = now.toISOString();
      if (targetCall.answeredAt) {
        targetCall.durationSec = Math.max(
          0,
          Math.round((now.getTime() - new Date(targetCall.answeredAt).getTime()) / 1000)
        );
      }
    }

    schedulePersist();
    broadcast(code, 'call:state', targetCall);
    res.json({ok: true, call: targetCall});
  });

  // Real Android Polling Endpoint: Pull queued SMS & Dial commands created by iPhone
  app.get('/api/webhook/:code/commands', (req, res) => {
    const code = req.params.code.trim();
    const room = rooms.get(code);
    if (!room) {
      res.status(404).json({error: 'Room not found'});
      return;
    }
    const token = extractToken(req);
    if (!token || token !== room.bridgeToken) {
      res.status(401).json({error: 'Invalid bridge token'});
      return;
    }

    room.androidDevice.lastSeenAt = new Date().toISOString();
    const pending = room.commands.filter((c) => c.status === 'pending');

    if (req.query.autoAck === 'true' && pending.length > 0) {
      for (const cmd of pending) {
        cmd.status = 'acked';
        if (cmd.type === 'send_sms' && cmd.payload.messageId) {
          const msg = room.messages.find((m) => m.id === cmd.payload.messageId);
          if (msg) {
            msg.status = 'sent';
            broadcast(code, 'sms:updated', msg);
          }
        }
      }
      schedulePersist();
    }

    res.json({ok: true, commands: pending});
  });

  app.post('/api/webhook/:code/commands/:cmdId/ack', (req, res) => {
    const code = req.params.code.trim();
    const room = rooms.get(code);
    if (!room) {
      res.status(404).json({error: 'Room not found'});
      return;
    }
    const token = extractToken(req);
    if (!token || token !== room.bridgeToken) {
      res.status(401).json({error: 'Invalid bridge token'});
      return;
    }

    const cmd = room.commands.find((c) => c.id === req.params.cmdId);
    if (!cmd) {
      res.status(404).json({error: 'Command not found'});
      return;
    }

    const status: CommandStatus = req.body?.status === 'failed' ? 'failed' : 'acked';
    cmd.status = status;

    if (cmd.type === 'send_sms' && cmd.payload.messageId) {
      const msg = room.messages.find((m) => m.id === cmd.payload.messageId);
      if (msg) {
        msg.status = status === 'failed' ? 'failed' : 'sent';
        broadcast(code, 'sms:updated', msg);
      }
    }

    schedulePersist();
    broadcast(code, 'command:updated', cmd);
    res.json({ok: true, command: cmd});
  });

  const server = http.createServer(app);
  const wss = new WebSocketServer({noServer: true});
  const aliveSockets = new WeakMap<WebSocket, boolean>();

  const heartbeatInterval = setInterval(() => {
    for (const client of wss.clients) {
      if (aliveSockets.get(client) === false) {
        client.terminate();
        continue;
      }
      aliveSockets.set(client, false);
      if (client.readyState === WebSocket.OPEN) {
        client.ping();
      }
    }
  }, 25000);

  wss.on('close', () => {
    clearInterval(heartbeatInterval);
  });

  server.on('upgrade', (req, socket, head) => {
    const reqUrl = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    if (reqUrl.pathname === '/ws') {
      wss.handleUpgrade(req, socket, head, (ws) => {
        wss.emit('connection', ws, req);
      });
    } else if (IS_PROD) {
      socket.destroy();
    }
  });

  wss.on('connection', (ws, req) => {
    aliveSockets.set(ws, true);
    ws.on('pong', () => {
      aliveSockets.set(ws, true);
    });
    const reqUrl = new URL(req.url || '/ws', `http://${req.headers.host || 'localhost'}`);
    const code = (reqUrl.searchParams.get('code') || '').trim();
    const roleParam = reqUrl.searchParams.get('role');
    const role: DeviceRole = roleParam === 'android' ? 'android' : 'iphone';
    const deviceName = (reqUrl.searchParams.get('name') || (role === 'android' ? 'گوشی اندروید' : 'آیفون')).slice(0, 48);

    if (!/^\d{6}$/.test(code)) {
      ws.send(JSON.stringify({event: 'error', payload: {message: 'کد اتصال نامعتبر است.'}}));
      ws.close();
      return;
    }

    const room = getOrCreateRoom(code);
    const meta: ClientMeta = {ws, code, role, deviceName};

    let set = roomClients.get(code);
    if (!set) {
      set = new Set();
      roomClients.set(code, set);
    }
    set.add(meta);

    if (role === 'android') {
      room.androidDevice.connected = true;
      room.androidDevice.name = deviceName;
      room.androidDevice.lastSeenAt = new Date().toISOString();
    } else {
      room.iphoneDevice.connected = true;
      room.iphoneDevice.name = deviceName;
      room.iphoneDevice.lastSeenAt = new Date().toISOString();
    }
    schedulePersist();

    const presence = computePresence(code);
    ws.send(JSON.stringify({event: 'room:sync', payload: {room, presence}}));
    broadcast(code, 'presence:update', {presence, androidDevice: room.androidDevice, iphoneDevice: room.iphoneDevice});

    ws.on('message', (raw) => {
      let parsed: {event?: string; payload?: Record<string, unknown>};
      try {
        parsed = JSON.parse(raw.toString()) as {event?: string; payload?: Record<string, unknown>};
      } catch {
        return;
      }

      const event = parsed.event;
      const payload = parsed.payload || {};
      const activeRoom = rooms.get(code);
      if (!activeRoom) return;

      if (event === 'sms:incoming') {
        const id = typeof payload.id === 'string' && payload.id ? payload.id : crypto.randomUUID();
        if (activeRoom.messages.some((m) => m.id === id)) return;
        const from = normalizeSmsAddress(String(payload.from || ''));
        const body = String(payload.body || '').trim();
        if (!from || !body) return;
        const msg: SmsMessage = {
          id,
          threadNumber: from,
          contactName: resolveContactName(
            activeRoom,
            from,
            typeof payload.contactName === 'string' ? payload.contactName : undefined
          ),
          body,
          direction: 'incoming',
          status: 'received',
          timestamp: new Date().toISOString(),
          read: false,
          simSlot: parseSimSlot(payload.simSlot),
        };
        activeRoom.messages.push(msg);
        schedulePersist();
        broadcast(code, 'sms:created', msg);
      } else if (event === 'sms:send') {
        const id = typeof payload.id === 'string' && payload.id ? payload.id : crypto.randomUUID();
        if (activeRoom.messages.some((m) => m.id === id)) return;
        const to = normalizeSmsAddress(String(payload.to || ''));
        const body = String(payload.body || '').trim();
        if (!to || !body) return;
        const simSlot = parseSimSlot(payload.simSlot);

        const msg: SmsMessage = {
          id,
          threadNumber: to,
          contactName: resolveContactName(
            activeRoom,
            to,
            typeof payload.contactName === 'string' ? payload.contactName : undefined
          ),
          body,
          direction: 'outgoing',
          status: 'queued',
          timestamp: new Date().toISOString(),
          read: true,
          simSlot,
        };
        const cmd: PendingCommand = {
          id: crypto.randomUUID(),
          type: 'send_sms',
          payload: {messageId: id, to, body, simSlot},
          status: 'pending',
          createdAt: new Date().toISOString(),
        };
        activeRoom.messages.push(msg);
        activeRoom.commands.push(cmd);
        schedulePersist();
        broadcast(code, 'sms:created', msg);
        broadcast(code, 'command:queued', cmd);
      } else if (event === 'sms:status') {
        const messageId = String(payload.messageId || '');
        const status = payload.status === 'failed' ? 'failed' : 'sent';
        const msg = activeRoom.messages.find((m) => m.id === messageId);
        if (msg) {
          msg.status = status;
          for (const cmd of activeRoom.commands) {
            if (cmd.payload.messageId === messageId && cmd.status === 'pending') {
              cmd.status = status === 'failed' ? 'failed' : 'acked';
              broadcast(code, 'command:updated', cmd);
            }
          }
          schedulePersist();
          broadcast(code, 'sms:updated', msg);
        }
      } else if (event === 'sms:mark_read') {
        const threadNumber = normalizeSmsAddress(String(payload.threadNumber || ''));
        let changed = false;
        for (const msg of activeRoom.messages) {
          if (msg.threadNumber === threadNumber && !msg.read) {
            msg.read = true;
            changed = true;
          }
        }
        if (changed) {
          schedulePersist();
          broadcast(code, 'thread:read', {threadNumber});
        }
      } else if (event === 'call:incoming') {
        const id = typeof payload.id === 'string' && payload.id ? payload.id : crypto.randomUUID();
        if (activeRoom.calls.some((c) => c.id === id)) return;
        const number = normalizePhone(String(payload.from || payload.number || ''));
        if (!number) return;
        const simSlot = parseSimSlot(payload.simSlot);
        const call: CallRecord = {
          id,
          number,
          contactName: resolveContactName(
            activeRoom,
            number,
            typeof payload.contactName === 'string' ? payload.contactName : undefined
          ),
          direction: 'incoming',
          status: 'ringing',
          startedAt: new Date().toISOString(),
          durationSec: 0,
          simSlot,
        };
        activeRoom.calls.unshift(call);
        schedulePersist();
        broadcast(code, 'call:state', call);
      } else if (event === 'call:dial') {
        const id = typeof payload.id === 'string' && payload.id ? payload.id : crypto.randomUUID();
        if (activeRoom.calls.some((c) => c.id === id)) return;
        const number = normalizeDialTarget(String(payload.to || payload.number || ''));
        if (!number) return;
        const simSlot: SimSlot = parseSimSlot(payload.simSlot) || 1;
        const isUssd = number.includes('*') || number.includes('#');
        const call: CallRecord = {
          id,
          number,
          contactName: isUssd
            ? 'کد دستوری USSD'
            : resolveContactName(
                activeRoom,
                number,
                typeof payload.contactName === 'string' ? payload.contactName : undefined
              ),
          direction: 'outgoing',
          status: isUssd ? 'ended' : 'ringing',
          startedAt: new Date().toISOString(),
          endedAt: isUssd ? new Date().toISOString() : undefined,
          durationSec: 0,
          simSlot,
        };
        const cmd: PendingCommand = {
          id: crypto.randomUUID(),
          type: 'dial_call',
          payload: {callId: id, to: number, simSlot},
          status: 'pending',
          createdAt: new Date().toISOString(),
        };
        activeRoom.calls.unshift(call);
        activeRoom.commands.push(cmd);
        schedulePersist();
        broadcast(code, 'call:state', call);
        broadcast(code, 'command:queued', cmd);
      } else if (event === 'call:answer') {
        const callId = String(payload.callId || '');
        const call = activeRoom.calls.find((c) => c.id === callId);
        if (call && call.status === 'ringing') {
          call.status = 'active';
          call.answeredAt = new Date().toISOString();
          const cmd: PendingCommand = {
            id: crypto.randomUUID(),
            type: 'answer_call',
            payload: {callId},
            status: 'pending',
            createdAt: new Date().toISOString(),
          };
          activeRoom.commands.push(cmd);
          schedulePersist();
          broadcast(code, 'call:state', call);
          broadcast(code, 'command:queued', cmd);
        }
      } else if (event === 'call:end') {
        const callId = String(payload.callId || '');
        const reason = payload.reason === 'rejected' ? 'rejected' : payload.reason === 'missed' ? 'missed' : 'ended';
        const call = activeRoom.calls.find((c) => c.id === callId);
        if (call && (call.status === 'ringing' || call.status === 'active')) {
          const now = new Date();
          if (call.status === 'ringing') {
            call.status = reason === 'rejected' ? 'rejected' : 'missed';
            if (call.direction === 'incoming' && call.status === 'missed') {
              call.direction = 'missed';
            }
          } else {
            call.status = 'ended';
            if (call.answeredAt) {
              call.durationSec = Math.max(
                0,
                Math.round((now.getTime() - new Date(call.answeredAt).getTime()) / 1000)
              );
            }
          }
          call.endedAt = now.toISOString();
          const cmd: PendingCommand = {
            id: crypto.randomUUID(),
            type: 'end_call',
            payload: {callId},
            status: 'pending',
            createdAt: new Date().toISOString(),
          };
          activeRoom.commands.push(cmd);
          schedulePersist();
          broadcast(code, 'call:state', call);
          broadcast(code, 'command:queued', cmd);
        }
      } else if (event === 'device:telemetry') {
        if (role === 'android') {
          if (typeof payload.name === 'string' && payload.name.trim()) {
            activeRoom.androidDevice.name = payload.name.trim().slice(0, 48);
          }
          if (typeof payload.battery === 'number') {
            activeRoom.androidDevice.battery = Math.max(0, Math.min(100, Math.round(payload.battery)));
          }
          if (typeof payload.simOperator === 'string') {
            activeRoom.androidDevice.simOperator = payload.simOperator.trim().slice(0, 32);
          }
          if (typeof payload.signalStrength === 'number') {
            activeRoom.androidDevice.signalStrength = Math.max(0, Math.min(4, Math.round(payload.signalStrength)));
          }
          if (Array.isArray(payload.simCards)) {
            const parsedSims: SimCardInfo[] = [];
            for (const item of payload.simCards) {
              if (!item || typeof item !== 'object') continue;
              const obj = item as Record<string, unknown>;
              const slot = parseSimSlot(obj.slot);
              if (!slot) continue;
              const displayName =
                typeof obj.displayName === 'string' && obj.displayName.trim()
                  ? obj.displayName.trim().slice(0, 32)
                  : `سیم‌کارت ${slot}`;
              const carrierName =
                typeof obj.carrierName === 'string' && obj.carrierName.trim()
                  ? obj.carrierName.trim().slice(0, 32)
                  : displayName;
              const number =
                typeof obj.number === 'string' && obj.number.trim()
                  ? obj.number.trim().slice(0, 24)
                  : undefined;
              if (!parsedSims.some((s) => s.slot === slot)) {
                parsedSims.push({slot, displayName, carrierName, number});
              }
            }
            parsedSims.sort((a, b) => a.slot - b.slot);
            activeRoom.androidDevice.simCards = parsedSims;
          }
          activeRoom.androidDevice.lastSeenAt = new Date().toISOString();
          schedulePersist();
          broadcast(code, 'device:updated', {
            androidDevice: activeRoom.androidDevice,
            iphoneDevice: activeRoom.iphoneDevice,
          });
        }
      } else if (event === 'contact:upsert') {
        const number = normalizePhone(String(payload.number || ''));
        const name = String(payload.name || '').trim();
        if (!number || !name) return;
        const id = typeof payload.id === 'string' && payload.id ? payload.id : crypto.randomUUID();
        const existingIdx = activeRoom.contacts.findIndex((c) => c.id === id || c.number === number);
        const contact: BridgeContact = {
          id: existingIdx >= 0 ? activeRoom.contacts[existingIdx].id : id,
          name,
          number,
          notes: typeof payload.notes === 'string' ? payload.notes.trim() : undefined,
          source: 'manual',
        };
        if (existingIdx >= 0) {
          activeRoom.contacts[existingIdx] = contact;
        } else {
          activeRoom.contacts.push(contact);
        }
        // Retroactively enrich messages and calls matching this contact number
        for (const m of activeRoom.messages) {
          if (m.threadNumber === number) m.contactName = name;
        }
        for (const c of activeRoom.calls) {
          if (c.number === number) c.contactName = name;
        }
        schedulePersist();
        broadcast(code, 'contacts:sync', activeRoom.contacts);
        broadcast(code, 'room:sync', {room: activeRoom, presence: computePresence(code)});
      } else if (event === 'contact:delete') {
        const id = String(payload.id || '');
        activeRoom.contacts = activeRoom.contacts.filter((c) => c.id !== id);
        schedulePersist();
        broadcast(code, 'contacts:sync', activeRoom.contacts);
      } else if (event === 'contacts:bulk_sync') {
        const incoming = Array.isArray(payload.contacts) ? payload.contacts : [];
        const manualContacts = activeRoom.contacts.filter((c) => c.source !== 'android');
        const mergedMap = new Map<string, BridgeContact>();
        for (const mc of manualContacts) {
          mergedMap.set(mc.number, mc);
        }
        for (const rawItem of incoming) {
          if (!rawItem || typeof rawItem !== 'object') continue;
          const item = rawItem as Record<string, unknown>;
          const number = normalizePhone(String(item.number || ''));
          const name = String(item.name || '').trim();
          if (!number || !name) continue;
          const existing = mergedMap.get(number);
          if (existing && existing.source === 'manual') continue;
          mergedMap.set(number, {
            id:
              typeof item.id === 'string' && item.id
                ? item.id
                : `android-contact-${number}`,
            name: name.slice(0, 64),
            number,
            source: 'android',
          });
        }
        activeRoom.contacts = Array.from(mergedMap.values()).sort((a, b) =>
          a.name.localeCompare(b.name, 'fa')
        );
        for (const m of activeRoom.messages) {
          const resolved = resolveContactName(activeRoom, m.threadNumber, m.contactName);
          if (resolved) m.contactName = resolved;
        }
        for (const c of activeRoom.calls) {
          const resolved = resolveContactName(activeRoom, c.number, c.contactName);
          if (resolved) c.contactName = resolved;
        }
        activeRoom.androidDevice.lastSeenAt = new Date().toISOString();
        schedulePersist();
        broadcast(code, 'contacts:sync', activeRoom.contacts);
        broadcast(code, 'room:sync', {room: activeRoom, presence: computePresence(code)});
      } else if (event === 'sms:bulk_sync') {
        const incoming = Array.isArray(payload.messages) ? payload.messages : [];
        const existingIds = new Set(activeRoom.messages.map((m) => m.id));
        for (const rawItem of incoming) {
          if (!rawItem || typeof rawItem !== 'object') continue;
          const item = rawItem as Record<string, unknown>;
          const id =
            typeof item.id === 'string' && item.id
              ? item.id
              : `android-sms-${crypto.randomUUID()}`;
          if (existingIds.has(id)) continue;
          const address = normalizeSmsAddress(String(item.threadNumber || item.from || ''));
          const body = String(item.body || '').trim();
          if (!address || !body) continue;
          const direction = item.direction === 'outgoing' ? 'outgoing' : 'incoming';
          const parsedTime =
            typeof item.timestamp === 'string' && !Number.isNaN(Date.parse(item.timestamp))
              ? new Date(item.timestamp).toISOString()
              : typeof item.timestamp === 'number' && Number.isFinite(item.timestamp)
                ? new Date(item.timestamp).toISOString()
                : new Date().toISOString();
          existingIds.add(id);
          activeRoom.messages.push({
            id,
            threadNumber: address,
            contactName: resolveContactName(
              activeRoom,
              address,
              typeof item.contactName === 'string' ? item.contactName : undefined
            ),
            body,
            direction,
            status: direction === 'outgoing' ? 'sent' : 'received',
            timestamp: parsedTime,
            read: typeof item.read === 'boolean' ? item.read : true,
            simSlot: parseSimSlot(item.simSlot),
          });
        }
        activeRoom.messages.sort(
          (a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime()
        );
        if (activeRoom.messages.length > 500) {
          activeRoom.messages = activeRoom.messages.slice(-500);
        }
        activeRoom.androidDevice.lastSeenAt = new Date().toISOString();
        schedulePersist();
        broadcast(code, 'sms:bulk_synced', {
          messages: activeRoom.messages,
          hasMore: Boolean(payload.hasMore),
        });
        broadcast(code, 'room:sync', {room: activeRoom, presence: computePresence(code)});
      } else if (event === 'sync:request') {
        const scope =
          payload.scope === 'contacts' || payload.scope === 'messages' ? payload.scope : 'all';
        const limit =
          typeof payload.limit === 'number' && Number.isFinite(payload.limit)
            ? Math.max(20, Math.min(400, Math.round(payload.limit)))
            : 80;
        sendToRole(code, 'android', 'sync:pull', {scope, limit});
      } else if (event === 'ussd:result') {
        const ussdCode = normalizeDialTarget(String(payload.code || ''));
        const simSlot: SimSlot = parseSimSlot(payload.simSlot) || 1;
        const message = String(payload.message || '').trim();
        if (message) {
          broadcast(code, 'ussd:result', {
            id: typeof payload.id === 'string' && payload.id ? payload.id : crypto.randomUUID(),
            code: ussdCode,
            simSlot,
            message,
            success: Boolean(payload.success),
            timestamp: new Date().toISOString(),
          });
        }
      } else if (event === 'command:ack') {
        const cmdId = String(payload.commandId || '');
        const cmd = activeRoom.commands.find((c) => c.id === cmdId);
        if (cmd) {
          cmd.status = payload.status === 'failed' ? 'failed' : 'acked';
          if (cmd.type === 'send_sms' && cmd.payload.messageId) {
            const msg = activeRoom.messages.find((m) => m.id === cmd.payload.messageId);
            if (msg) {
              msg.status = cmd.status === 'failed' ? 'failed' : 'sent';
              broadcast(code, 'sms:updated', msg);
            }
          }
          schedulePersist();
          broadcast(code, 'command:updated', cmd);
        }
      } else if (event === 'webrtc:signal') {
        const targetRole: DeviceRole = role === 'iphone' ? 'android' : 'iphone';
        sendToRole(code, targetRole, 'webrtc:signal', {
          ...payload,
          fromRole: role,
        });
      }
    });

    ws.on('close', () => {
      const currentSet = roomClients.get(code);
      if (currentSet) {
        currentSet.delete(meta);
        if (currentSet.size === 0) {
          roomClients.delete(code);
        }
      }
      const nextPresence = computePresence(code);
      const currentRoom = rooms.get(code);
      if (currentRoom) {
        currentRoom.androidDevice.connected = nextPresence.androidOnline;
        currentRoom.iphoneDevice.connected = nextPresence.iphoneOnline;
        schedulePersist();
        broadcast(code, 'presence:update', {
          presence: nextPresence,
          androidDevice: currentRoom.androidDevice,
          iphoneDevice: currentRoom.iphoneDevice,
        });
      }
    });
  });

  if (!IS_PROD) {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/')) {
        next();
        return;
      }
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`HamSeda relay server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
