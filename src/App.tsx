import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  GameAction,
  GameConfig,
  GameState,
  GeneralId,
  LogCategory,
  PieceKind,
  SEAT_NAMES,
  SEAT_SHORT,
  Seat,
  isEnemy,
} from './engine/types';
import { canBonusAttackWithChess, createInitialState, dispatchAction, getRemainingChessMoves } from './engine/gameEngine';
import {
  generatePresetFormation,
  getLegalMoves,
  getMobileNonFlagNodes,
  getNonFlagNodes,
  getTrickEligibleTargets,
} from './engine/boardTopology';
import { GENERALS, PLAYABLE_GENERAL_IDS } from './engine/generals';
import { computeBotAction } from './ai/botController';
import {
  P2PGuestSession,
  P2PHostSession,
  P2PMessage,
  ROOM_PRESET_LABELS,
  RoomLobbyState,
  RoomPresetKey,
  applyRoomPreset,
  createPresetSlots,
  generateRoomCode,
} from './net/p2pRoom';
import { LobbyDirectoryClient, PublicRoomSummary } from './net/lobbyDirectory';
import { SetupScreen } from './ui/SetupScreen';
import { LuzhanqiBoard } from './ui/LuzhanqiBoard';
import { InspectInfo, PlayerPanels, PlayerTargetSession } from './ui/PlayerPanels';
import { ActionCockpit, BoardTargetSession } from './ui/ActionCockpit';
import { RulesModal } from './ui/RulesModal';
import { BossKeyOverlay } from './ui/BossKeyOverlay';
import { OpeningDiceModal } from './ui/OpeningDiceModal';
import { GeneralPortrait } from './ui/GeneralPortrait';
import { setAudioMuted, sfx } from './ui/sound';

const GAME_TITLE = '五合一终极牌桌（2人极速版）';
const OFFICE_TITLE = '2026 Q4 双节点排布视图';
const BOSS_TITLE = 'Q4 研发项目进度表 - OA系统';

const LOG_TAG: Record<LogCategory, string> = {
  system: '系统',
  chess: '军棋',
  sgs: '三国杀',
  ddz: '斗地主',
  uno: 'UNO',
  mahjong: '麻将',
  missile: '导弹',
  general: '武将',
};

function isWaitingForBot(state: GameState): boolean {
  if (state.phase === 'ended' || state.turn === 0) return false;
  const p = state.pendingPrompt;
  if (p) {
    if (p.kind === 'MISSILE_TARGET') return state.players[p.queue[0]].isBot;
    if (p.kind === 'PICK_OUTSIDE_PIECE') return state.players[p.pickerSeat].isBot;
    if (p.kind === 'HUOGONG_DISCARD') return state.players[p.casterSeat].isBot;
    if (p.kind === 'WUGU_PICK') return state.players[p.queue[0]].isBot;
    if (p.kind === 'TRICK_ZONE_PICK') return state.players[p.casterSeat].isBot;
    if (p.kind === 'GUANSHI_AXE') return state.players[p.attackerSeat].isBot;
    if (p.kind === 'CIXIONG_CHOICE') return state.players[p.targetSeat].isBot;
    if (p.kind === 'QILIN_HORSE_PICK') return state.players[p.attackerSeat].isBot;
    if (p.kind === 'REVIVE_PIECE_PICK') return state.players[p.pickerSeat].isBot;
    if (p.kind === 'REVIVE_NODE_PICK') return state.players[p.pickerSeat].isBot;
    if (p.kind === 'FLAG_DYING_RESCUE') return state.players[p.queue[0]].isBot;
    if (p.kind === 'MAHJONG_GANG_DISCARD') return state.players[p.seat].isBot;
    if (p.kind === 'DISCARD_HAND') return state.players[p.seat].isBot;
    if (p.kind === 'SIMAYI_GUICAI') return state.players[p.simayiSeat].isBot;
    if (p.kind === 'TUXI_CHOICE') return state.players[p.seat].isBot;
    if (p.kind === 'MAHJONG_CLAIM') {
      const nextOpt = p.options.find((o) => !p.decidedSeats.includes(o.seat));
      return Boolean(nextOpt && state.players[nextOpt.seat].isBot);
    }
    if (p.kind === 'MAHJONG_PENG_DISCARD') return state.players[p.seat].isBot;
    if (p.kind === 'MAHJONG_MOQIE_DISCARD') return state.players[p.seat].isBot;
    if (p.kind === 'DDZ_CHAIN') return state.players[p.chain.pendingSeat].isBot;
    if (p.kind === 'SGS_TRICK_REVERSE') return state.players[p.targetSeat].isBot;
    if (p.kind === 'SGS_RESPONSE') return state.players[p.targetSeat].isBot;
    return false;
  }
  return state.players[state.currentSeat].isBot;
}

function getActionActorSeat(action: GameAction): Seat | null {
  if ('catcherSeat' in action) return action.catcherSeat;
  if ('seat' in action) return action.seat;
  return null;
}

function rollAutoOpeningDice(): {
  dicePairs: [[number, number], [number, number]];
  rolls: [number, number];
  winnerSeat: Seat;
} {
  const randDie = () => 1 + Math.floor(Math.random() * 6);
  const dicePairs: [[number, number], [number, number]] = [
    [randDie(), randDie()],
    [randDie(), randDie()],
  ];
  const rolls: [number, number] = [
    dicePairs[0][0] + dicePairs[0][1],
    dicePairs[1][0] + dicePairs[1][1],
  ];
  const winnerSeat: Seat = rolls[1] > rolls[0] ? 1 : 0;
  return { dicePairs, rolls, winnerSeat };
}

function playActionSfx(prev: GameState | null, action: GameAction) {
  if (action.type === 'MOVE_PIECE') {
    if (prev?.board[action.toId]) sfx.combat();
    else sfx.move();
  } else if (action.type === 'LAUNCH_MISSILE') {
    sfx.missile();
  } else if (action.type === 'PLAY_UNO_CARD' || action.type === 'CALL_UNO') {
    sfx.uno();
  } else if (action.type === 'DISCARD_MAHJONG') {
    sfx.mahjong();
  } else if (action.type === 'CLAIM_MAHJONG' && action.decision === 'hu') {
    sfx.hu();
  } else if (action.type === 'SELF_MAHJONG_ACTION' && action.action === 'zimo_hu') {
    sfx.hu();
  } else {
    sfx.card();
  }
}

const GENERAL_PICK_SECONDS = 20;

export const App: React.FC = () => {
  const initialRoomCode = useMemo(() => {
    try {
      return new URLSearchParams(window.location.search).get('room')?.trim().toUpperCase() || '';
    } catch {
      return '';
    }
  }, []);

  const [gameState, setGameState] = useState<GameState | null>(null);
  const [selectedPieceNodeId, setSelectedPieceNodeId] = useState<string | null>(null);
  const [selectedShaCardIds, setSelectedShaCardIds] = useState<string[]>([]);
  const [godView, setGodView] = useState(false);
  const [showRules, setShowRules] = useState(false);
  const [mobileLogOpen, setMobileLogOpen] = useState(false);
  const [inspectInfo, setInspectInfo] = useState<InspectInfo | null>(null);
  const [aiSpeed, setAiSpeed] = useState<number>(520);
  const [officeMode, setOfficeMode] = useState<boolean>(() => {
    try {
      return localStorage.getItem('fusion_office_mode_2p') === '1';
    } catch {
      return false;
    }
  });
  const [bossKeyActive, setBossKeyActive] = useState(false);
  const [openingStep, setOpeningStep] = useState<'none' | 'dice' | 'general'>('none');
  const [generalCandidates, setGeneralCandidates] = useState<GeneralId[]>([]);
  const [pickTimeLeft, setPickTimeLeft] = useState<number>(GENERAL_PICK_SECONDS);
  const [boardTargetSession, setBoardTargetSession] = useState<BoardTargetSession | null>(null);
  const [playerTargetSession, setPlayerTargetSession] = useState<PlayerTargetSession | null>(null);
  const [ddzShaArmed, setDdzShaArmed] = useState<boolean>(false);

  // Multiplayer / Room Lobby state
  const [netRole, setNetRole] = useState<'solo' | 'host' | 'guest'>('solo');
  const [mySeat, setMySeat] = useState<Seat>(0);
  const [lobbyState, setLobbyState] = useState<RoomLobbyState | null>(null);
  const [myLobbySeat, setMyLobbySeat] = useState<Seat | null>(null);
  const [publicRooms, setPublicRooms] = useState<PublicRoomSummary[]>([]);
  const [lobbyStatus, setLobbyStatus] = useState<'connecting' | 'hub' | 'connected' | 'offline'>('offline');
  const [netError, setNetError] = useState<string | null>(null);
  const [disconnectedSeats, setDisconnectedSeats] = useState<Seat[]>([]);

  const timerRef = useRef<number | null>(null);
  const hostSessionRef = useRef<P2PHostSession | null>(null);
  const guestSessionRef = useRef<P2PGuestSession | null>(null);
  const lobbyDirRef = useRef<LobbyDirectoryClient | null>(null);
  const lobbyRef = useRef<RoomLobbyState | null>(null);
  const gameStateRef = useRef<GameState | null>(null);
  const netRoleRef = useRef<'solo' | 'host' | 'guest'>('solo');
  const mySeatRef = useRef<Seat>(0);
  const peerSeatMapRef = useRef<Map<string, Seat>>(new Map());
  const hostPeerIdRef = useRef<string>('host');

  lobbyRef.current = lobbyState;
  gameStateRef.current = gameState;
  netRoleRef.current = netRole;
  mySeatRef.current = mySeat;

  useEffect(() => {
    return () => {
      hostSessionRef.current?.destroy();
      guestSessionRef.current?.destroy();
      lobbyDirRef.current?.destroy();
    };
  }, []);

  useEffect(() => {
    setAudioMuted(officeMode);
    try { localStorage.setItem('fusion_office_mode_2p', officeMode ? '1' : '0'); } catch { /* ignore */ }
  }, [officeMode]);

  useEffect(() => {
    if (bossKeyActive) document.title = BOSS_TITLE;
    else if (officeMode) document.title = OFFICE_TITLE;
    else document.title = GAME_TITLE;
  }, [officeMode, bossKeyActive]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'F2' || (e.altKey && (e.key === 'b' || e.key === 'B'))) {
        e.preventDefault();
        setBossKeyActive((v) => !v);
      } else if (e.altKey && (e.key === 'm' || e.key === 'M')) {
        e.preventDefault();
        setOfficeMode((v) => !v);
      } else if (e.key === 'Escape') {
        if (inspectInfo) setInspectInfo(null);
        else if (bossKeyActive) setBossKeyActive(false);
        else if (showRules) setShowRules(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [bossKeyActive, showRules, inspectInfo]);

  const toPublicSummary = (lobby: RoomLobbyState): PublicRoomSummary => ({
    roomCode: lobby.roomCode,
    roomName: lobby.roomName,
    hostName: lobby.slots.find((s) => s.peerId === hostPeerIdRef.current)?.name || lobby.slots[0].name,
    presetLabel: ROOM_PRESET_LABELS[lobby.preset].label,
    humanCount: lobby.slots.filter((s) => s.kind === 'human').length,
    aiCount: lobby.slots.filter((s) => s.kind === 'ai').length,
    maxPlayers: 2,
    enableGenerals: lobby.enableGenerals,
    updatedAt: Date.now(),
  });

  const syncLobbyToGuests = useCallback((nextLobby: RoomLobbyState) => {
    setLobbyState(nextLobby);
    lobbyRef.current = nextLobby;
    const host = hostSessionRef.current;
    if (host) {
      for (const [peerId, conn] of host.conns.entries()) {
        if (conn.open) {
          const assigned = peerSeatMapRef.current.get(peerId) ?? null;
          conn.send({ type: 'LOBBY_SYNC', lobby: nextLobby, yourSeat: assigned } satisfies P2PMessage);
        }
      }
    }
    const dir = lobbyDirRef.current;
    if (dir) {
      if (nextLobby.isPublic && !nextLobby.started) dir.announceRoom(toPublicSummary(nextLobby));
      else dir.removeRoom(nextLobby.roomCode);
    }
  }, []);

  const applyAndBroadcastHostAction = useCallback((action: GameAction) => {
    setGameState((prev) => {
      if (!prev) return prev;
      const next = dispatchAction(prev, action);
      if (next !== prev) {
        playActionSfx(prev, action);
        if (netRoleRef.current === 'host' && hostSessionRef.current) {
          hostSessionRef.current.broadcast({ type: 'GAME_STATE_SYNC', state: next });
        }
      }
      return next;
    });
    if (action.type === 'MOVE_PIECE' || action.type === 'END_TURN') {
      setSelectedPieceNodeId(null);
      setDdzShaArmed(false);
    }
    if (action.type === 'END_TURN') setPlayerTargetSession(null);
  }, []);

  const handleDispatch = useCallback(
    (action: GameAction) => {
      if (netRoleRef.current === 'guest') {
        guestSessionRef.current?.send({ type: 'CLIENT_ACTION', action });
        if (action.type === 'MOVE_PIECE' || action.type === 'END_TURN') {
          setSelectedPieceNodeId(null);
          setDdzShaArmed(false);
        }
        if (action.type === 'END_TURN') setPlayerTargetSession(null);
        return;
      }
      applyAndBroadcastHostAction(action);
    },
    [applyAndBroadcastHostAction]
  );

  const ensureLobbyDirectory = useCallback(() => {
    if (lobbyDirRef.current) return lobbyDirRef.current;
    const dir = new LobbyDirectoryClient(
      (rooms) => setPublicRooms(rooms),
      (status) => setLobbyStatus(status)
    );
    lobbyDirRef.current = dir;
    return dir;
  }, []);

  const handleLeaveRoom = useCallback(() => {
    if (lobbyRef.current && lobbyDirRef.current) {
      lobbyDirRef.current.removeRoom(lobbyRef.current.roomCode);
    }
    hostSessionRef.current?.destroy();
    hostSessionRef.current = null;
    guestSessionRef.current?.destroy();
    guestSessionRef.current = null;
    peerSeatMapRef.current.clear();
    setLobbyState(null);
    lobbyRef.current = null;
    setMyLobbySeat(null);
    setNetRole('solo');
    netRoleRef.current = 'solo';
    setMySeat(0);
    setNetError(null);
    setDisconnectedSeats([]);
  }, []);

  const handleCreateRoom = useCallback(
    (opts: { nickname: string; roomName: string; isPublic: boolean; preset: RoomPresetKey; enableGenerals: boolean }) => {
      ensureLobbyDirectory();
      handleLeaveRoom();
      setNetError(null);
      const code = generateRoomCode();
      const tempHostId = `host-${code}`;
      hostPeerIdRef.current = tempHostId;
      const initialLobby: RoomLobbyState = {
        roomCode: code,
        roomName: opts.roomName,
        isPublic: opts.isPublic,
        preset: opts.preset,
        enableGenerals: opts.enableGenerals,
        slots: createPresetSlots(opts.nickname, tempHostId, opts.preset),
        started: false,
      };

      const session = new P2PHostSession(code, {
        onReady: (peerId) => {
          hostPeerIdRef.current = peerId;
          const updatedSlots = initialLobby.slots.map((s) =>
            s.seat === 0 ? { ...s, peerId, name: opts.nickname } : s
          ) as RoomLobbyState['slots'];
          const readyLobby = { ...initialLobby, slots: updatedSlots };
          setLobbyState(readyLobby);
          lobbyRef.current = readyLobby;
          setMyLobbySeat(0);
          setMySeat(0);
          setNetRole('host');
          netRoleRef.current = 'host';
          if (opts.isPublic) lobbyDirRef.current?.announceRoom(toPublicSummary(readyLobby));
        },
        onClientMessage: (peerId, msg) => {
          const curLobby = lobbyRef.current;
          if (!curLobby) return;
          if (msg.type === 'JOIN_HELLO') {
            if (curLobby.started) {
              session.sendTo(peerId, { type: 'ERROR_MSG', message: '该房间已开始对局' });
              return;
            }
            const emptySlot = curLobby.slots.find((s) => s.kind === 'empty');
            if (!emptySlot) {
              session.sendTo(peerId, { type: 'ERROR_MSG', message: '房间已满' });
              return;
            }
            const nextSlots = curLobby.slots.map((s) =>
              s.seat === emptySlot.seat ? { ...s, kind: 'human' as const, name: msg.name, peerId, connected: true } : s
            ) as RoomLobbyState['slots'];
            peerSeatMapRef.current.set(peerId, emptySlot.seat);
            syncLobbyToGuests({ ...curLobby, slots: nextSlots });
            return;
          }
          if (msg.type === 'CLAIM_SEAT') {
            if (curLobby.started) return;
            const target = curLobby.slots[msg.seat];
            if (!target || target.kind !== 'empty') return;
            const oldSeat = peerSeatMapRef.current.get(peerId);
            const nextSlots = curLobby.slots.map((s) => {
              if (oldSeat !== undefined && s.seat === oldSeat) {
                return { ...s, kind: 'empty' as const, name: `空位(${SEAT_SHORT[s.seat]}军)`, peerId: undefined, formation: undefined, connected: false };
              }
              if (s.seat === msg.seat) {
                return { ...s, kind: 'human' as const, name: msg.name, peerId, connected: true };
              }
              return s;
            }) as RoomLobbyState['slots'];
            peerSeatMapRef.current.set(peerId, msg.seat);
            syncLobbyToGuests({ ...curLobby, slots: nextSlots });
            return;
          }
          if (msg.type === 'UPDATE_MY_SETUP') {
            const owned = peerSeatMapRef.current.get(peerId);
            if (owned === undefined || owned !== msg.seat) return;
            const nextSlots = curLobby.slots.map((s) =>
              s.seat === msg.seat ? { ...s, formation: msg.formation, generalId: msg.generalId } : s
            ) as RoomLobbyState['slots'];
            syncLobbyToGuests({ ...curLobby, slots: nextSlots });
            return;
          }
          if (msg.type === 'CLIENT_ACTION') {
            const owned = peerSeatMapRef.current.get(peerId);
            if (owned === undefined) return;
            const actor = getActionActorSeat(msg.action);
            if (actor !== null && actor !== owned) return;
            applyAndBroadcastHostAction(msg.action);
          }
        },
        onPeerDisconnected: (peerId) => {
          const seat = peerSeatMapRef.current.get(peerId);
          peerSeatMapRef.current.delete(peerId);
          if (seat === undefined) return;
          const curGame = gameStateRef.current;
          if (curGame && curGame.phase !== 'ended') {
            setDisconnectedSeats((prev) => (prev.includes(seat) ? prev : [...prev, seat]));
            return;
          }
          const curLobby = lobbyRef.current;
          if (curLobby && !curLobby.started) {
            const nextSlots = curLobby.slots.map((s) =>
              s.seat === seat ? { ...s, kind: 'empty' as const, name: `空位(${SEAT_SHORT[seat]}军)`, peerId: undefined, formation: undefined, connected: false } : s
            ) as RoomLobbyState['slots'];
            syncLobbyToGuests({ ...curLobby, slots: nextSlots });
          }
        },
        onError: (err) => setNetError(err),
      });

      hostSessionRef.current = session;
      setLobbyState(initialLobby);
      lobbyRef.current = initialLobby;
      setMyLobbySeat(0);
      setMySeat(0);
      setNetRole('host');
      netRoleRef.current = 'host';
    },
    [ensureLobbyDirectory, handleLeaveRoom, syncLobbyToGuests, applyAndBroadcastHostAction]
  );

  const handleJoinRoom = useCallback(
    (roomCode: string, nickname: string) => {
      ensureLobbyDirectory();
      handleLeaveRoom();
      setNetError(null);
      const guest = new P2PGuestSession(roomCode, nickname, {
        onConnected: () => { setNetRole('guest'); netRoleRef.current = 'guest'; },
        onMessage: (msg) => {
          if (msg.type === 'ERROR_MSG') { setNetError(msg.message); return; }
          if (msg.type === 'LOBBY_SYNC') {
            setLobbyState(msg.lobby);
            lobbyRef.current = msg.lobby;
            if (msg.yourSeat !== undefined && msg.yourSeat !== null) {
              setMyLobbySeat(msg.yourSeat);
              setMySeat(msg.yourSeat);
            }
            return;
          }
          if (msg.type === 'GAME_STATE_SYNC') {
            setOpeningStep('none');
            setGameState(msg.state);
          }
        },
        onDisconnected: () => setNetError('与房主断开连接'),
        onError: (err) => setNetError(err),
      });
      guestSessionRef.current = guest;
    },
    [ensureLobbyDirectory, handleLeaveRoom]
  );

  const handleStartLobbyGame = useCallback(() => {
    const cur = lobbyRef.current;
    if (!cur || netRoleRef.current !== 'host') return;
    if (!cur.slots.every((s) => s.kind !== 'empty')) return;
    const seatBots: [boolean, boolean] = [cur.slots[0].kind === 'ai', cur.slots[1].kind === 'ai'];
    const seatNames: [string, string] = [cur.slots[0].name, cur.slots[1].name];
    const seatGenerals: Partial<Record<Seat, GeneralId>> = {};
    const seatFormations: Partial<Record<Seat, Record<string, PieceKind>>> = {};
    for (const sl of cur.slots) {
      if (sl.kind === 'human') {
        seatGenerals[sl.seat] = sl.generalId;
        if (sl.formation) seatFormations[sl.seat] = sl.formation;
      }
    }
    const hostSeat = myLobbySeat ?? 0;
    const initial = createInitialState({
      enableGenerals: cur.enableGenerals,
      playerGeneral: cur.slots[hostSeat].generalId,
      southFormation: cur.slots[0].formation ?? generatePresetFormation(0, 'balanced', 2026),
      southDingque: null,
      seatBots,
      seatNames,
      seatGenerals,
      seatFormations,
      deferFirstTurn: true,
    });
    const dice = rollAutoOpeningDice();
    const started = dispatchAction(initial, { type: 'SET_OPENING_DICE', ...dice });
    syncLobbyToGuests({ ...cur, started: true });
    lobbyDirRef.current?.removeRoom(cur.roomCode);

    setMySeat(hostSeat);
    setGameState(started);
    gameStateRef.current = started;
    setSelectedPieceNodeId(null);
    setBoardTargetSession(null);
    setDisconnectedSeats([]);
    hostSessionRef.current?.broadcast({ type: 'GAME_STATE_SYNC', state: started });
    setOpeningStep('none'); // NO opening dingque modal in 2P!
  }, [myLobbySeat, syncLobbyToGuests]);

  useEffect(() => {
    if (netRole === 'guest' || !gameState || bossKeyActive || openingStep !== 'none' || !isWaitingForBot(gameState)) return;
    if (timerRef.current) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => {
      const botAction = computeBotAction(gameState);
      if (botAction) applyAndBroadcastHostAction(botAction);
    }, aiSpeed);
    return () => { if (timerRef.current) window.clearTimeout(timerRef.current); };
  }, [netRole, gameState, bossKeyActive, openingStep, aiSpeed, applyAndBroadcastHostAction]);

  useEffect(() => {
    if (!gameState || bossKeyActive || openingStep !== 'general') return;
    const id = window.setInterval(() => {
      setPickTimeLeft((prev) => { if (prev <= 1) { window.clearInterval(id); return 0; } return prev - 1; });
    }, 1000);
    return () => window.clearInterval(id);
  }, [gameState, bossKeyActive, openingStep]);

  useEffect(() => {
    if (!gameState || bossKeyActive || pickTimeLeft > 0 || openingStep !== 'general') return;
    const autoGen = generalCandidates[0] ?? gameState.players[mySeat].generalId;
    handleDispatch({ type: 'SET_GENERAL', seat: mySeat, generalId: autoGen });
    setOpeningStep('none');
  }, [pickTimeLeft, openingStep, gameState, bossKeyActive, generalCandidates, mySeat, handleDispatch]);

  const handleSelectTargetSeat = useCallback((seat: Seat) => {
    setPlayerTargetSession((prev) => {
      if (!prev || !prev.eligibleSeats.includes(seat)) return prev;
      if (prev.maxTargets === 1) {
        if (prev.cardId) handleDispatch({ type: 'PLAY_SGS_CARD', seat: mySeatRef.current, cardId: prev.cardId, targetSeat: seat });
        return null;
      }
      const already = prev.selectedSeats.includes(seat);
      const nextSeats = already ? prev.selectedSeats.filter((x) => x !== seat) : [...prev.selectedSeats, seat].slice(-prev.maxTargets);
      sfx.click();
      return { ...prev, selectedSeats: nextSeats };
    });
  }, [handleDispatch]);

  const handleConfirmPlayerTarget = useCallback(() => {
    setPlayerTargetSession((prev) => {
      if (!prev || !prev.cardId) return null;
      if (prev.kind === 'tiesuo') {
        if (prev.selectedSeats.length === 0) handleDispatch({ type: 'PLAY_SGS_CARD', seat: mySeatRef.current, cardId: prev.cardId, recast: true });
        else handleDispatch({ type: 'PLAY_SGS_CARD', seat: mySeatRef.current, cardId: prev.cardId, targetSeat: prev.selectedSeats[0], secondTargetSeat: prev.selectedSeats[1] });
      }
      return null;
    });
  }, [handleDispatch]);

  const handleStartSolo = (config: GameConfig) => {
    handleLeaveRoom();
    const initial = createInitialState({ ...config, southDingque: null, deferFirstTurn: true });
    if (config.enableGenerals) {
      const botGen = initial.players[1].generalId;
      const pool = PLAYABLE_GENERAL_IDS.filter((id) => id !== botGen && id !== config.playerGeneral);
      for (let i = pool.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [pool[i], pool[j]] = [pool[j], pool[i]];
      }
      setGeneralCandidates([config.playerGeneral, ...pool.slice(0, 4)].filter((id) => id !== 'none'));
    } else {
      setGeneralCandidates([]);
    }
    setMySeat(0);
    setNetRole('solo');
    netRoleRef.current = 'solo';
    setGameState(initial);
    setSelectedPieceNodeId(null);
    setBoardTargetSession(null);
    setOpeningStep('dice');
  };

  const targetHighlightIds = useMemo(() => {
    if (!gameState || !boardTargetSession) return new Set<string>();
    const s = boardTargetSession;
    const enemySeat: Seat = mySeat === 0 ? 1 : 0;
    if (s.trickName === '决斗') {
      if (s.step === 'pick_mine') return new Set(getNonFlagNodes(gameState.board, mySeat));
      if (s.step === 'pick_enemy') {
        const e = gameState.players[enemySeat];
        if (gameState.enableGenerals && e.generalId === 'zhugeliang' && e.mainHand.length === 0) return new Set<string>();
        return new Set(getTrickEligibleTargets(gameState.board, enemySeat));
      }
    } else if (s.trickName === '火攻') {
      const e = gameState.players[enemySeat];
      return e.mainHand.length > 0 ? new Set(getTrickEligibleTargets(gameState.board, enemySeat)) : new Set<string>();
    } else if (s.trickName === '借刀杀人') {
      if (s.step === 'pick_armed_enemy_piece') {
        const e = gameState.players[enemySeat];
        return e.equipment.weapon ? new Set(getMobileNonFlagNodes(gameState.board, enemySeat)) : new Set<string>();
      }
      if (s.step === 'pick_victim_piece' && s.sourceSeat !== undefined) {
        const victim: Seat = s.sourceSeat === 0 ? 1 : 0;
        return new Set(getTrickEligibleTargets(gameState.board, victim));
      }
    }
    return new Set<string>();
  }, [gameState, boardTargetSession, mySeat]);

  const handleNodeClick = (nodeId: string) => {
    if (!gameState) return;
    if (boardTargetSession) {
      if (!targetHighlightIds.has(nodeId)) return;
      const piece = gameState.board[nodeId];
      if (!piece) return;
      if (boardTargetSession.trickName === '决斗') {
        if (boardTargetSession.step === 'pick_mine') {
          setBoardTargetSession({ ...boardTargetSession, step: 'pick_enemy', sourceNodeId: nodeId });
          sfx.click();
          return;
        }
        handleDispatch({ type: 'PLAY_SGS_CARD', seat: mySeat, cardId: boardTargetSession.cardId, targetSeat: piece.owner, sourceNodeId: boardTargetSession.sourceNodeId, targetNodeId: nodeId });
        setBoardTargetSession(null);
        return;
      }
      if (boardTargetSession.trickName === '火攻') {
        handleDispatch({ type: 'PLAY_SGS_CARD', seat: mySeat, cardId: boardTargetSession.cardId, targetSeat: piece.owner, targetNodeId: nodeId });
        setBoardTargetSession(null);
        return;
      }
      if (boardTargetSession.trickName === '借刀杀人') {
        if (boardTargetSession.step === 'pick_armed_enemy_piece') {
          setBoardTargetSession({ ...boardTargetSession, step: 'pick_victim_piece', sourceNodeId: nodeId, sourceSeat: piece.owner });
          sfx.click();
          return;
        }
        handleDispatch({ type: 'PLAY_SGS_CARD', seat: mySeat, cardId: boardTargetSession.cardId, targetSeat: boardTargetSession.sourceSeat, sourceNodeId: boardTargetSession.sourceNodeId, targetNodeId: nodeId });
        setBoardTargetSession(null);
        return;
      }
    }

    if (gameState.pendingPrompt?.kind === 'MISSILE_TARGET' && gameState.pendingPrompt.queue[0] === mySeat) {
      handleDispatch({ type: 'LAUNCH_MISSILE', seat: mySeat, targetNodeId: nodeId });
      return;
    }
    if (gameState.pendingPrompt?.kind === 'PICK_OUTSIDE_PIECE' && gameState.pendingPrompt.pickerSeat === mySeat) {
      handleDispatch({ type: 'PICK_OUTSIDE_PIECE', seat: mySeat, targetNodeId: nodeId });
      return;
    }
    if (gameState.pendingPrompt?.kind === 'REVIVE_NODE_PICK' && gameState.pendingPrompt.pickerSeat === mySeat) {
      handleDispatch({ type: 'PLACE_REVIVE_PIECE', seat: mySeat, targetNodeId: nodeId });
      return;
    }

    if (gameState.pendingPrompt || gameState.currentSeat !== mySeat || gameState.turnPhase !== 'action') return;
    const me = gameState.players[mySeat];
    const hasMoveQuota = getRemainingChessMoves(gameState, mySeat) > 0;
    const canBonusAttack = canBonusAttackWithChess(gameState, mySeat);
    if (!hasMoveQuota && !canBonusAttack) return;

    const clickedPiece = gameState.board[nodeId];
    if (selectedPieceNodeId) {
      if (selectedPieceNodeId === nodeId) { setSelectedPieceNodeId(null); return; }
      const legal = getLegalMoves(gameState.board, selectedPieceNodeId, mySeat, me.engineerBuffRounds > 0);
      if (legal.includes(nodeId) && (hasMoveQuota || Boolean(gameState.board[nodeId]))) {
        const targetOcc = gameState.board[nodeId];
        handleDispatch({
          type: 'MOVE_PIECE',
          seat: mySeat,
          fromId: selectedPieceNodeId,
          toId: nodeId,
          useDdzStack: targetOcc && ddzShaArmed ? true : undefined,
          shaCardId: targetOcc && !ddzShaArmed && selectedShaCardIds.length === 1 ? selectedShaCardIds[0] : undefined,
          shaCardIds: targetOcc && !ddzShaArmed && selectedShaCardIds.length === 2 ? [selectedShaCardIds[0], selectedShaCardIds[1]] : undefined,
        });
        setSelectedShaCardIds([]);
        return;
      }
    }
    if (clickedPiece && clickedPiece.owner === mySeat) {
      setSelectedPieceNodeId(nodeId);
      sfx.click();
    }
  };

  return (
    <div className={`app-shell ${officeMode ? 'office-mode' : ''}`}>
      {!gameState ? (
        <SetupScreen
          officeMode={officeMode}
          onToggleOfficeMode={() => setOfficeMode((v) => !v)}
          onStart={handleStartSolo}
          lobbyState={lobbyState}
          myLobbySeat={myLobbySeat}
          netRole={netRole}
          publicRooms={publicRooms}
          lobbyStatus={lobbyStatus}
          netError={netError}
          initialRoomCode={initialRoomCode}
          onEnterLobbyTab={() => ensureLobbyDirectory()}
          onLeaveLobbyTab={() => {
            if (netRoleRef.current === 'solo' && !lobbyRef.current && lobbyDirRef.current) {
              lobbyDirRef.current.destroy();
              lobbyDirRef.current = null;
              setPublicRooms([]);
              setLobbyStatus('offline');
            }
          }}
          onCreateRoom={handleCreateRoom}
          onJoinRoom={handleJoinRoom}
          onLeaveRoom={handleLeaveRoom}
          onRefreshLobby={() => lobbyDirRef.current?.refresh()}
          onApplyPreset={(preset) => {
            const cur = lobbyRef.current;
            if (!cur || netRoleRef.current !== 'host') return;
            syncLobbyToGuests({ ...cur, preset, slots: applyRoomPreset(cur.slots, preset, hostPeerIdRef.current) });
          }}
          onToggleLobbyGenerals={(enabled) => {
            const cur = lobbyRef.current;
            if (!cur || netRoleRef.current !== 'host') return;
            syncLobbyToGuests({ ...cur, enableGenerals: enabled });
          }}
          onClaimSeat={(seat) => {
            const cur = lobbyRef.current;
            if (!cur || cur.slots[seat].kind !== 'empty') return;
            if (netRoleRef.current === 'host') {
              const myOld = cur.slots.find((s) => s.peerId === hostPeerIdRef.current)?.seat;
              const myName = myOld !== undefined ? cur.slots[myOld].name : '房主';
              const nextSlots = cur.slots.map((s) => {
                if (myOld !== undefined && s.seat === myOld) return { ...s, kind: 'empty' as const, name: `空位(${SEAT_SHORT[s.seat]}军)`, peerId: undefined, formation: undefined, connected: false };
                if (s.seat === seat) return { ...s, kind: 'human' as const, name: myName, peerId: hostPeerIdRef.current, connected: true };
                return s;
              }) as RoomLobbyState['slots'];
              setMyLobbySeat(seat);
              setMySeat(seat);
              syncLobbyToGuests({ ...cur, slots: nextSlots });
            } else if (netRoleRef.current === 'guest') {
              guestSessionRef.current?.send({ type: 'CLAIM_SEAT', seat, name: myLobbySeat !== null ? cur.slots[myLobbySeat]?.name || '访客' : '访客' });
            }
          }}
          onSetSeatAi={(seat, asAi) => {
            const cur = lobbyRef.current;
            if (!cur || netRoleRef.current !== 'host') return;
            const nextSlots = cur.slots.map((s) =>
              s.seat !== seat ? s : asAi
                ? { ...s, kind: 'ai' as const, name: `AI ${SEAT_SHORT[seat]}军`, peerId: undefined, formation: undefined, connected: true }
                : { ...s, kind: 'empty' as const, name: `空位(${SEAT_SHORT[seat]}军)`, peerId: undefined, formation: undefined, connected: false }
            ) as RoomLobbyState['slots'];
            syncLobbyToGuests({ ...cur, preset: asAi ? '1h1ai' : '2h', slots: nextSlots });
          }}
          onKickSeat={(seat) => {
            const cur = lobbyRef.current;
            if (!cur || netRoleRef.current !== 'host') return;
            const slot = cur.slots[seat];
            if (slot.peerId) {
              hostSessionRef.current?.sendTo(slot.peerId, { type: 'ERROR_MSG', message: '你已被房主请出房间' });
              hostSessionRef.current?.conns.get(slot.peerId)?.close();
              peerSeatMapRef.current.delete(slot.peerId);
            }
            const nextSlots = cur.slots.map((s) =>
              s.seat === seat ? { ...s, kind: 'empty' as const, name: `空位(${SEAT_SHORT[seat]}军)`, peerId: undefined, formation: undefined, connected: false } : s
            ) as RoomLobbyState['slots'];
            syncLobbyToGuests({ ...cur, slots: nextSlots });
          }}
          onUpdateMyLobbySetup={(formation, generalId) => {
            const seat = myLobbySeat;
            if (seat === null) return;
            if (netRoleRef.current === 'host' && lobbyRef.current) {
              const nextSlots = lobbyRef.current.slots.map((s) =>
                s.seat === seat ? { ...s, formation, generalId } : s
              ) as RoomLobbyState['slots'];
              syncLobbyToGuests({ ...lobbyRef.current, slots: nextSlots });
            } else if (netRoleRef.current === 'guest') {
              guestSessionRef.current?.send({ type: 'UPDATE_MY_SETUP', seat, formation, generalId });
            }
          }}
          onStartLobbyGame={handleStartLobbyGame}
        />
      ) : (
        <div className="game-layout">
          <header className="top-bar">
            <div className="top-title">
              <strong>{officeMode ? '双节点矩阵 · 视图 B' : '五合一终极牌桌 · 2人极速版'}</strong>
              <span className="turn-chip">
                第 {gameState.turn} 回合 · 当前：{SEAT_NAMES[gameState.currentSeat]}
                {netRole !== 'solo' && ` · 我:${SEAT_SHORT[mySeat]}军`}
              </span>
              {gameState.phase === 'ended' && <span className="winner-chip">{gameState.winReason}</span>}
            </div>
            <div className="top-controls">
              <button className="btn btn-sm mobile-log-toggle" onClick={() => setMobileLogOpen((v) => !v)}>📜 战报</button>
              <button className={`btn btn-sm ${officeMode ? 'btn-primary' : ''}`} onClick={() => setOfficeMode((v) => !v)}>
                {officeMode ? '🔇 静音' : '🔊 静音'}
              </button>
              <button className="btn btn-sm" onClick={() => setBossKeyActive(true)}>📊 老板键</button>
              <button className={`btn btn-sm ${godView ? 'btn-gold' : ''}`} onClick={() => setGodView((v) => !v)}>
                {godView ? '👁 透视' : '透视暗棋'}
              </button>
              {netRole !== 'guest' && (
                <select className="speed-select" value={aiSpeed} onChange={(e) => setAiSpeed(Number(e.target.value))}>
                  <option value={220}>AI 极快</option>
                  <option value={520}>AI 正常</option>
                  <option value={950}>AI 悠闲</option>
                </select>
              )}
              <button className="btn btn-sm" onClick={() => setShowRules(true)}>规则</button>
              <button className="btn btn-sm" onClick={() => { handleLeaveRoom(); setGameState(null); setOpeningStep('none'); }}>
                返回大厅
              </button>
            </div>
          </header>

          {netRole === 'host' && disconnectedSeats.length > 0 && (
            <div className="disconnect-banner">
              {disconnectedSeats.map((ds) => (
                <span key={ds} className="disc-item">
                  ⚠ {SEAT_SHORT[ds]}军玩家已掉线
                  <button
                    className="btn btn-xs btn-gold"
                    onClick={() => {
                      handleDispatch({ type: 'TOGGLE_SEAT_BOT', seat: ds, isBot: true });
                      setDisconnectedSeats((prev) => prev.filter((x) => x !== ds));
                    }}
                  >
                    🤖 AI 接管
                  </button>
                </span>
              ))}
            </div>
          )}

          <div className="main-grid">
            <div className="play-area">
              <PlayerPanels
                state={gameState}
                mySeat={mySeat}
                officeMode={officeMode}
                playerTargetSession={playerTargetSession}
                onSelectTargetSeat={handleSelectTargetSeat}
                onInspect={setInspectInfo}
                onCatchUno={(targetSeat) => handleDispatch({ type: 'CATCH_UNO', catcherSeat: mySeat, targetSeat })}
              />

              <div className="board-center">
                <LuzhanqiBoard
                  state={gameState}
                  mySeat={mySeat}
                  selectedPieceNodeId={selectedPieceNodeId}
                  godView={godView}
                  officeMode={officeMode}
                  targetHighlightIds={targetHighlightIds}
                  targetSourceNodeId={boardTargetSession?.sourceNodeId ?? null}
                  onNodeClick={handleNodeClick}
                />
              </div>

              <ActionCockpit
                state={gameState}
                mySeat={mySeat}
                onDispatch={handleDispatch}
                onSelectShaCards={setSelectedShaCardIds}
                onArmDdzSha={setDdzShaArmed}
                boardTargetSession={boardTargetSession}
                onStartBoardTargeting={(session) => { setSelectedPieceNodeId(null); setPlayerTargetSession(null); setBoardTargetSession(session); }}
                onCancelBoardTargeting={() => setBoardTargetSession(null)}
                playerTargetSession={playerTargetSession}
                onStartPlayerTargeting={(session) => { setSelectedPieceNodeId(null); setBoardTargetSession(null); setPlayerTargetSession(session); }}
                onSelectTargetSeat={handleSelectTargetSeat}
                onConfirmPlayerTarget={handleConfirmPlayerTarget}
                onCancelPlayerTargeting={() => setPlayerTargetSession(null)}
                onInspect={setInspectInfo}
                officeMode={officeMode}
              />
            </div>

            <aside className={`log-sidebar ${mobileLogOpen ? 'mobile-open' : ''}`}>
              <div className="log-head">
                <strong>{officeMode ? '节点事件流' : '战局实况'}</strong>
                <span className="deck-counts">主牌 {gameState.mainDeck.length} · 麻将墙 {gameState.mahjongWall.length}</span>
                <button className="btn btn-xs mobile-log-close" onClick={() => setMobileLogOpen(false)}>关闭</button>
              </div>
              <div className="log-list">
                {gameState.logs.map((entry) => (
                  <div key={entry.id} className={`log-item cat-${entry.category}`}>
                    <span className="log-badge">{LOG_TAG[entry.category]}</span>
                    <span className="log-text">{entry.text}</span>
                  </div>
                ))}
              </div>
            </aside>
          </div>

          {gameState.phase === 'ended' && (
            <div className="modal-backdrop">
              <div className="modal-card end-card">
                <h2>{gameState.winnerTeam === mySeat ? '🎉 胜利！' : '⚔ 对局结束'}</h2>
                <p>{gameState.winReason}</p>
                <div className="end-stats">
                  <div>总回合：{gameState.turn}</div>
                  <div>倍率：×{gameState.multiplier}</div>
                  <div>我方胡牌：{gameState.players[mySeat].huCount} 次（导弹命中 {gameState.players[mySeat].missileHits} 次）</div>
                </div>
                <button className="btn btn-primary btn-lg" onClick={() => { handleLeaveRoom(); setGameState(null); setOpeningStep('none'); }}>
                  返回大厅再来一局
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {gameState && openingStep === 'dice' && (
        <OpeningDiceModal
          officeMode={officeMode}
          onComplete={(res) => {
            handleDispatch({ type: 'SET_OPENING_DICE', ...res });
            if (gameState.enableGenerals && generalCandidates.length > 0) {
              setPickTimeLeft(GENERAL_PICK_SECONDS);
              setOpeningStep('general');
            } else {
              setOpeningStep('none'); // NO opening dingque modal in 2P!
            }
          }}
        />
      )}

      {gameState && openingStep === 'general' && (() => {
        const pct = Math.max(0, Math.min(100, (pickTimeLeft / GENERAL_PICK_SECONDS) * 100));
        return (
          <div className="modal-backdrop">
            <div className="modal-card general-pick-modal">
              <div className="timed-modal-head">
                <h2>👑 开局限时选将（5 选 1）</h2>
                <span className={`timer-badge ${pickTimeLeft <= 5 ? 'timer-urgent' : ''}`}>剩余 {pickTimeLeft}s</span>
              </div>
              <div className="timer-bar-wrap">
                <div className={`timer-bar-fill ${pickTimeLeft <= 5 ? 'timer-urgent' : ''}`} style={{ width: `${pct}%` }} />
              </div>
              <p className="dice-note">
                先手已定（{SEAT_SHORT[gameState.openingDice.winnerSeat]}军率先行动）！选将完毕直接开战（极速麻将无定缺）。
              </p>
              <div className="general-pick-grid">
                {generalCandidates.map((gid, idx) => {
                  const g = GENERALS[gid];
                  return (
                    <button
                      key={gid}
                      className={`gen-card gen-pick-card ${idx === 0 ? 'default-pick' : ''}`}
                      onClick={() => {
                        handleDispatch({ type: 'SET_GENERAL', seat: mySeat, generalId: gid });
                        setOpeningStep('none'); // NO dingque modal in 2P!
                      }}
                    >
                      <GeneralPortrait generalId={gid} size="md" officeMode={officeMode} />
                      <div className="gen-top">
                        <span className={`kingdom k-${g.kingdom}`}>{g.kingdom}</span>
                        <strong className="gen-name">{g.name}</strong>
                        <span className="gen-hp">上限{g.handLimit}</span>
                      </div>
                      <div className="gen-skills">{g.skillNames.join(' · ')}</div>
                      <div className="gen-desc">{g.summary}</div>
                      {idx === 0 && <span className="dq-rec-tag">默认</span>}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        );
      })()}

      {inspectInfo && (
        <div className="modal-backdrop" onClick={() => setInspectInfo(null)}>
          <div className="modal-card inspect-modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-head">
              <h3>{inspectInfo.title}</h3>
              <button className="btn btn-sm" onClick={() => setInspectInfo(null)}>关闭</button>
            </div>
            {inspectInfo.subtitle && <div className="inspect-sub">{inspectInfo.subtitle}</div>}
            <p className="inspect-desc">{inspectInfo.description}</p>
          </div>
        </div>
      )}

      {showRules && <RulesModal onClose={() => setShowRules(false)} />}
      {bossKeyActive && <BossKeyOverlay onDismiss={() => setBossKeyActive(false)} />}
    </div>
  );
};

export default App;
