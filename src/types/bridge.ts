export type DeviceRole = 'iphone' | 'android';

export type SimSlot = 1 | 2;

export interface SimCardInfo {
  slot: SimSlot;
  displayName: string;
  carrierName: string;
  number?: string;
}

export type SmsDirection = 'incoming' | 'outgoing';
export type SmsDeliveryStatus = 'received' | 'queued' | 'sent' | 'failed';

export interface SmsMessage {
  id: string;
  threadNumber: string;
  contactName?: string;
  body: string;
  direction: SmsDirection;
  status: SmsDeliveryStatus;
  timestamp: string;
  read: boolean;
  simSlot?: SimSlot;
}

export type CallDirection = 'incoming' | 'outgoing' | 'missed';
export type CallStatus = 'ringing' | 'active' | 'ended' | 'missed' | 'rejected';

export interface CallRecord {
  id: string;
  number: string;
  contactName?: string;
  direction: CallDirection;
  status: CallStatus;
  startedAt: string;
  answeredAt?: string;
  endedAt?: string;
  durationSec: number;
  simSlot?: SimSlot;
}

export interface BridgeContact {
  id: string;
  name: string;
  number: string;
  notes?: string;
  source?: 'android' | 'manual';
}

export type CommandType =
  | 'send_sms'
  | 'dial_call'
  | 'answer_call'
  | 'end_call'
  | 'sync_contacts'
  | 'sync_messages'
  | 'sync_calls';
export type CommandStatus = 'pending' | 'acked' | 'failed';

export interface PendingCommand {
  id: string;
  type: CommandType;
  payload: {
    messageId?: string;
    callId?: string;
    to?: string;
    body?: string;
    simSlot?: SimSlot;
    limit?: number;
    offset?: number;
  };
  status: CommandStatus;
  createdAt: string;
}

export interface UssdResultPayload {
  id: string;
  code: string;
  simSlot: SimSlot;
  message: string;
  success: boolean;
  timestamp: string;
}

export interface DeviceTelemetry {
  name: string;
  battery?: number;
  simOperator?: string;
  signalStrength?: number;
  simCards?: SimCardInfo[];
  connected: boolean;
  lastSeenAt?: string;
}

export interface BridgeRoom {
  code: string;
  bridgeToken: string;
  createdAt: string;
  androidDevice: DeviceTelemetry;
  iphoneDevice: DeviceTelemetry;
  messages: SmsMessage[];
  calls: CallRecord[];
  contacts: BridgeContact[];
  commands: PendingCommand[];
}

export interface RoomPresence {
  androidOnline: boolean;
  iphoneOnline: boolean;
  clientCount: number;
}

export interface RoomSyncPayload {
  room: BridgeRoom;
  presence: RoomPresence;
}

export interface WebRtcSignalPayload {
  callId: string;
  fromRole: DeviceRole;
  kind: 'offer' | 'answer' | 'ice';
  sdp?: RTCSessionDescriptionInit;
  candidate?: RTCIceCandidateInit;
}
