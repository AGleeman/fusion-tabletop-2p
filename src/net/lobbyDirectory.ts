import Peer, { DataConnection } from 'peerjs';

export interface PublicRoomSummary {
  roomCode: string;
  roomName: string;
  hostName: string;
  presetLabel: string;
  humanCount: number;
  aiCount: number;
  maxPlayers: number;
  enableGenerals: boolean;
  updatedAt: number;
}

type DirectoryMessage =
  | { type: 'ANNOUNCE'; room: PublicRoomSummary }
  | { type: 'REMOVE'; roomCode: string }
  | { type: 'REQUEST_LIST' }
  | { type: 'ROOM_LIST'; rooms: PublicRoomSummary[] };

const HUB_ID = 'ft2p-lobby-hub-v1';
const BC_NAME = 'ft2p-lobby-bc-v1';
const STALE_MS = 20000;
const ICE_SERVERS = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ],
};

export class LobbyDirectoryClient {
  private onRoomsUpdate: (rooms: PublicRoomSummary[]) => void;
  private onStatus?: (status: 'connecting' | 'hub' | 'connected' | 'offline') => void;
  private bc: BroadcastChannel | null = null;
  private rooms = new Map<string, PublicRoomSummary>();
  private peer: Peer | null = null;
  private hubConn: DataConnection | null = null;
  private clientConns = new Map<string, DataConnection>();
  private isHub = false;
  private destroyed = false;
  private myAnnouncedRoom: PublicRoomSummary | null = null;
  private retryTimer: number | null = null;
  private pruneTimer: number | null = null;
  private heartbeatTimer: number | null = null;

  constructor(
    onRoomsUpdate: (rooms: PublicRoomSummary[]) => void,
    onStatus?: (status: 'connecting' | 'hub' | 'connected' | 'offline') => void
  ) {
    this.onRoomsUpdate = onRoomsUpdate;
    this.onStatus = onStatus;

    try {
      if (typeof BroadcastChannel !== 'undefined') {
        this.bc = new BroadcastChannel(BC_NAME);
        this.bc.onmessage = (ev) => this.handleMessage(ev.data as DirectoryMessage, true);
      }
    } catch {
      this.bc = null;
    }

    this.pruneTimer = window.setInterval(() => {
      const changed = this.pruneStale();
      if (changed) {
        this.emitLocal();
        if (this.isHub) this.broadcastRoomList();
      }
    }, 5000);

    this.heartbeatTimer = window.setInterval(() => {
      if (this.myAnnouncedRoom && !this.destroyed) {
        this.sendAnnounce({ ...this.myAnnouncedRoom, updatedAt: Date.now() });
      }
    }, 5000);

    this.connectAsClient();
  }

  private pruneStale(): boolean {
    const now = Date.now();
    let changed = false;
    for (const [code, room] of this.rooms.entries()) {
      if (now - room.updatedAt > STALE_MS) {
        this.rooms.delete(code);
        changed = true;
      }
    }
    return changed;
  }

  private getSortedRooms(): PublicRoomSummary[] {
    this.pruneStale();
    return Array.from(this.rooms.values()).sort((a, b) => b.updatedAt - a.updatedAt);
  }

  private emitLocal(): void {
    this.onRoomsUpdate(this.getSortedRooms());
  }

  private cleanupPeer(): void {
    try { this.hubConn?.close(); } catch { /* ignore */ }
    this.hubConn = null;
    for (const c of this.clientConns.values()) {
      try { c.close(); } catch { /* ignore */ }
    }
    this.clientConns.clear();
    try { this.peer?.destroy(); } catch { /* ignore */ }
    this.peer = null;
    this.isHub = false;
  }

  private scheduleRetry(fn: () => void, delayMs: number): void {
    if (this.destroyed) return;
    if (this.retryTimer) window.clearTimeout(this.retryTimer);
    this.retryTimer = window.setTimeout(() => {
      if (!this.destroyed) fn();
    }, delayMs);
  }

  private connectAsClient(): void {
    if (this.destroyed) return;
    this.cleanupPeer();
    this.onStatus?.('connecting');
    let peer: Peer;
    try { peer = new Peer({ config: ICE_SERVERS }); } catch { this.onStatus?.('offline'); return; }
    this.peer = peer;

    peer.on('open', () => {
      if (this.destroyed) return;
      const conn = peer.connect(HUB_ID, { reliable: true });
      this.hubConn = conn;
      conn.on('open', () => {
        if (this.destroyed) return;
        this.onStatus?.('connected');
        conn.send({ type: 'REQUEST_LIST' } satisfies DirectoryMessage);
        if (this.myAnnouncedRoom) {
          conn.send({ type: 'ANNOUNCE', room: { ...this.myAnnouncedRoom, updatedAt: Date.now() } } satisfies DirectoryMessage);
        }
      });
      conn.on('data', (data) => this.handleMessage(data as DirectoryMessage, false));
      conn.on('close', () => {
        if (this.destroyed) return;
        this.hubConn = null;
        this.onStatus?.('connecting');
        this.scheduleRetry(() => this.tryBecomeHubOrClient(), 300 + Math.floor(Math.random() * 900));
      });
    });

    peer.on('error', (err: { type?: string }) => {
      if (this.destroyed) return;
      if (err?.type === 'peer-unavailable') this.tryBecomeHubOrClient();
      else {
        this.onStatus?.('offline');
        this.scheduleRetry(() => this.tryBecomeHubOrClient(), 2500);
      }
    });
  }

  private tryBecomeHubOrClient(): void {
    if (this.destroyed) return;
    this.cleanupPeer();
    this.onStatus?.('connecting');
    let peer: Peer;
    try { peer = new Peer(HUB_ID, { config: ICE_SERVERS }); } catch { this.onStatus?.('offline'); return; }
    this.peer = peer;

    peer.on('open', () => {
      if (this.destroyed) return;
      this.isHub = true;
      this.onStatus?.('hub');
      if (this.myAnnouncedRoom) {
        this.rooms.set(this.myAnnouncedRoom.roomCode, { ...this.myAnnouncedRoom, updatedAt: Date.now() });
      }
      this.emitLocal();
    });
    peer.on('connection', (conn) => {
      conn.on('open', () => {
        if (this.destroyed) return;
        this.clientConns.set(conn.peer, conn);
        conn.send({ type: 'ROOM_LIST', rooms: this.getSortedRooms() } satisfies DirectoryMessage);
      });
      conn.on('data', (data) => this.handleMessage(data as DirectoryMessage, false));
      conn.on('close', () => { this.clientConns.delete(conn.peer); });
      conn.on('error', () => { this.clientConns.delete(conn.peer); });
    });
    peer.on('error', (err: { type?: string }) => {
      if (this.destroyed) return;
      if (err?.type === 'unavailable-id') this.scheduleRetry(() => this.connectAsClient(), 400);
      else {
        this.onStatus?.('offline');
        this.scheduleRetry(() => this.connectAsClient(), 2500);
      }
    });
  }

  private broadcastRoomList(): void {
    const listMsg: DirectoryMessage = { type: 'ROOM_LIST', rooms: this.getSortedRooms() };
    for (const c of this.clientConns.values()) if (c.open) c.send(listMsg);
    try { this.bc?.postMessage(listMsg); } catch { /* ignore */ }
  }

  private handleMessage(msg: DirectoryMessage, fromBc: boolean): void {
    if (!msg || this.destroyed) return;
    if (msg.type === 'ANNOUNCE' && msg.room?.roomCode) {
      this.rooms.set(msg.room.roomCode, { ...msg.room, updatedAt: msg.room.updatedAt || Date.now() });
      this.emitLocal();
      if (this.isHub && !fromBc) this.broadcastRoomList();
      return;
    }
    if (msg.type === 'REMOVE' && msg.roomCode) {
      this.rooms.delete(msg.roomCode);
      this.emitLocal();
      if (this.isHub && !fromBc) this.broadcastRoomList();
      return;
    }
    if (msg.type === 'REQUEST_LIST') {
      if (this.isHub) this.broadcastRoomList();
      else if (fromBc && this.myAnnouncedRoom) {
        try {
          this.bc?.postMessage({ type: 'ANNOUNCE', room: { ...this.myAnnouncedRoom, updatedAt: Date.now() } } satisfies DirectoryMessage);
        } catch { /* ignore */ }
      }
      return;
    }
    if (msg.type === 'ROOM_LIST' && Array.isArray(msg.rooms)) {
      const now = Date.now();
      for (const r of msg.rooms) {
        if (r?.roomCode && now - (r.updatedAt || 0) <= STALE_MS) {
          const prev = this.rooms.get(r.roomCode);
          if (!prev || r.updatedAt >= prev.updatedAt) this.rooms.set(r.roomCode, r);
        }
      }
      this.emitLocal();
    }
  }

  private sendAnnounce(room: PublicRoomSummary): void {
    const msg: DirectoryMessage = { type: 'ANNOUNCE', room };
    this.rooms.set(room.roomCode, room);
    this.emitLocal();
    try { this.bc?.postMessage(msg); } catch { /* ignore */ }
    if (this.isHub) this.broadcastRoomList();
    else if (this.hubConn && this.hubConn.open) this.hubConn.send(msg);
  }

  announceRoom(room: PublicRoomSummary): void {
    this.myAnnouncedRoom = { ...room, updatedAt: Date.now() };
    this.sendAnnounce(this.myAnnouncedRoom);
  }

  removeRoom(roomCode: string): void {
    if (this.myAnnouncedRoom?.roomCode === roomCode) this.myAnnouncedRoom = null;
    const msg: DirectoryMessage = { type: 'REMOVE', roomCode };
    this.rooms.delete(roomCode);
    this.emitLocal();
    try { this.bc?.postMessage(msg); } catch { /* ignore */ }
    if (this.isHub) this.broadcastRoomList();
    else if (this.hubConn && this.hubConn.open) this.hubConn.send(msg);
  }

  refresh(): void {
    try { this.bc?.postMessage({ type: 'REQUEST_LIST' } satisfies DirectoryMessage); } catch { /* ignore */ }
    if (this.isHub) this.broadcastRoomList();
    else if (this.hubConn && this.hubConn.open) this.hubConn.send({ type: 'REQUEST_LIST' } satisfies DirectoryMessage);
    else if (!this.peer) this.connectAsClient();
    this.emitLocal();
  }

  destroy(): void {
    if (this.destroyed) return;
    if (this.myAnnouncedRoom) this.removeRoom(this.myAnnouncedRoom.roomCode);
    this.destroyed = true;
    if (this.retryTimer) window.clearTimeout(this.retryTimer);
    if (this.pruneTimer) window.clearInterval(this.pruneTimer);
    if (this.heartbeatTimer) window.clearInterval(this.heartbeatTimer);
    try { this.bc?.close(); } catch { /* ignore */ }
    this.bc = null;
    this.cleanupPeer();
  }
}
