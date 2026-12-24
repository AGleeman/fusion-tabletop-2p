import Peer, { DataConnection } from 'peerjs';
import {
  FormationStyle,
  GameAction,
  GameState,
  GeneralId,
  PieceKind,
  SEAT_SHORT,
  Seat,
} from '../engine/types';

export type RoomPresetKey = '1h1ai' | '2h';

export const ROOM_PRESET_LABELS: Record<RoomPresetKey, { label: string; desc: string }> = {
  '1h1ai': { label: '1人 vs 1AI', desc: '单人挑战 AI 统帅' },
  '2h': { label: '2人联机 1v1', desc: '邀请 1 位好友正面对决' },
};

export interface RoomSeatSlot {
  seat: Seat;
  kind: 'empty' | 'human' | 'ai';
  name: string;
  peerId?: string;
  formationStyle: FormationStyle;
  formation?: Record<string, PieceKind>;
  generalId: GeneralId;
  connected: boolean;
}

export interface RoomLobbyState {
  roomCode: string;
  roomName: string;
  isPublic: boolean;
  preset: RoomPresetKey;
  enableGenerals: boolean;
  slots: [RoomSeatSlot, RoomSeatSlot];
  started: boolean;
}

export type P2PMessage =
  | { type: 'JOIN_HELLO'; name: string }
  | { type: 'CLAIM_SEAT'; seat: Seat; name: string }
  | { type: 'UPDATE_MY_SETUP'; seat: Seat; formation: Record<string, PieceKind>; generalId: GeneralId }
  | { type: 'LOBBY_SYNC'; lobby: RoomLobbyState; yourSeat?: Seat | null }
  | { type: 'GAME_STATE_SYNC'; state: GameState }
  | { type: 'CLIENT_ACTION'; action: GameAction }
  | { type: 'ERROR_MSG'; message: string };

const PEER_PREFIX = 'ft2p-';
const ICE_SERVERS = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ],
};

export function generateRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 6; i++) out += chars[Math.floor(Math.random() * chars.length)];
  return out;
}

export function createPresetSlots(
  hostName: string,
  hostPeerId: string,
  preset: RoomPresetKey
): [RoomSeatSlot, RoomSeatSlot] {
  const base: [RoomSeatSlot, RoomSeatSlot] = [
    {
      seat: 0,
      kind: 'human',
      name: hostName || '房主(南军)',
      peerId: hostPeerId,
      formationStyle: 'balanced',
      generalId: 'zhangfei',
      connected: true,
    },
    {
      seat: 1,
      kind: 'empty',
      name: '空位(北军)',
      formationStyle: 'aggressive',
      generalId: 'guanyu',
      connected: false,
    },
  ];
  return applyRoomPreset(base, preset, hostPeerId);
}

export function applyRoomPreset(
  prevSlots: [RoomSeatSlot, RoomSeatSlot],
  preset: RoomPresetKey,
  hostPeerId: string
): [RoomSeatSlot, RoomSeatSlot] {
  return prevSlots.map((slot) => {
    if (slot.kind === 'human' && (slot.peerId === hostPeerId || slot.connected)) {
      return { ...slot };
    }
    if (preset === '1h1ai') {
      return {
        ...slot,
        kind: 'ai',
        name: `AI ${SEAT_SHORT[slot.seat]}军`,
        peerId: undefined,
        formation: undefined,
        connected: true,
      };
    }
    return {
      ...slot,
      kind: 'empty',
      name: `空位(${SEAT_SHORT[slot.seat]}军)`,
      peerId: undefined,
      formation: undefined,
      connected: false,
    };
  }) as [RoomSeatSlot, RoomSeatSlot];
}

export interface HostCallbacks {
  onReady: (peerId: string, roomCode: string) => void;
  onClientMessage: (peerId: string, msg: P2PMessage) => void;
  onPeerDisconnected: (peerId: string) => void;
  onError: (err: string) => void;
}

export interface GuestCallbacks {
  onConnected: (myPeerId: string) => void;
  onMessage: (msg: P2PMessage) => void;
  onDisconnected: () => void;
  onError: (err: string) => void;
}

export class P2PHostSession {
  peer: Peer;
  roomCode: string;
  conns = new Map<string, DataConnection>();

  constructor(roomCode: string, cb: HostCallbacks) {
    this.roomCode = roomCode.toUpperCase();
    this.peer = new Peer(`${PEER_PREFIX}${this.roomCode}`, { config: ICE_SERVERS });

    this.peer.on('open', (id) => cb.onReady(id, this.roomCode));
    this.peer.on('connection', (conn) => {
      conn.on('open', () => { this.conns.set(conn.peer, conn); });
      conn.on('data', (data) => cb.onClientMessage(conn.peer, data as P2PMessage));
      conn.on('close', () => {
        this.conns.delete(conn.peer);
        cb.onPeerDisconnected(conn.peer);
      });
      conn.on('error', () => {
        this.conns.delete(conn.peer);
        cb.onPeerDisconnected(conn.peer);
      });
    });
    this.peer.on('error', (err) => cb.onError(err?.message || '创建联机房间失败'));
  }

  sendTo(peerId: string, msg: P2PMessage): void {
    const conn = this.conns.get(peerId);
    if (conn && conn.open) conn.send(msg);
  }

  broadcast(msg: P2PMessage): void {
    for (const conn of this.conns.values()) {
      if (conn.open) conn.send(msg);
    }
  }

  destroy(): void {
    for (const conn of this.conns.values()) {
      try { conn.close(); } catch { /* ignore */ }
    }
    this.conns.clear();
    try { this.peer.destroy(); } catch { /* ignore */ }
  }
}

export class P2PGuestSession {
  peer: Peer;
  conn: DataConnection | null = null;

  constructor(roomCode: string, guestName: string, cb: GuestCallbacks) {
    const code = roomCode.trim().toUpperCase();
    this.peer = new Peer({ config: ICE_SERVERS });

    this.peer.on('open', (myPeerId) => {
      const conn = this.peer.connect(`${PEER_PREFIX}${code}`, { reliable: true });
      this.conn = conn;
      conn.on('open', () => {
        cb.onConnected(myPeerId);
        conn.send({ type: 'JOIN_HELLO', name: guestName || '访客玩家' } satisfies P2PMessage);
      });
      conn.on('data', (data) => cb.onMessage(data as P2PMessage));
      conn.on('close', () => cb.onDisconnected());
      conn.on('error', (err) => cb.onError(err?.message || '连接房主失败'));
    });

    this.peer.on('error', (err) => cb.onError(err?.message || '加入房间失败，请检查房间码'));
  }

  send(msg: P2PMessage): void {
    if (this.conn && this.conn.open) this.conn.send(msg);
  }

  destroy(): void {
    try { this.conn?.close(); } catch { /* ignore */ }
    try { this.peer.destroy(); } catch { /* ignore */ }
  }
}
