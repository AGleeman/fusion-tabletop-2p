import React, { useEffect, useMemo, useState } from 'react';
import {
  FormationStyle,
  GameConfig,
  GeneralId,
  PIECE_META,
  PieceKind,
  SEAT_SHORT,
  Seat,
} from '../engine/types';
import {
  campLocalToGlobal,
  generatePresetFormation,
  nodeId,
  validateCampFormation,
} from '../engine/boardTopology';
import { GENERALS, PLAYABLE_GENERAL_IDS } from '../engine/generals';
import {
  ROOM_PRESET_LABELS,
  RoomLobbyState,
  RoomPresetKey,
  RoomSeatSlot,
} from '../net/p2pRoom';
import { PublicRoomSummary } from '../net/lobbyDirectory';
import { GeneralPortrait } from './GeneralPortrait';

interface Props {
  officeMode: boolean;
  onToggleOfficeMode: () => void;
  onStart: (config: GameConfig) => void;
  // Multiplayer / Room Lobby bindings
  lobbyState: RoomLobbyState | null;
  myLobbySeat: Seat | null;
  netRole: 'solo' | 'host' | 'guest';
  publicRooms: PublicRoomSummary[];
  lobbyStatus: 'connecting' | 'hub' | 'connected' | 'offline';
  netError: string | null;
  initialRoomCode?: string;
  onEnterLobbyTab: () => void;
  onLeaveLobbyTab: () => void;
  onCreateRoom: (opts: {
    nickname: string;
    roomName: string;
    isPublic: boolean;
    preset: RoomPresetKey;
    enableGenerals: boolean;
  }) => void;
  onJoinRoom: (roomCode: string, nickname: string) => void;
  onLeaveRoom: () => void;
  onRefreshLobby: () => void;
  onApplyPreset: (preset: RoomPresetKey) => void;
  onToggleLobbyGenerals: (enabled: boolean) => void;
  onClaimSeat: (seat: Seat) => void;
  onSetSeatAi: (seat: Seat, asAi: boolean) => void;
  onKickSeat: (seat: Seat) => void;
  onUpdateMyLobbySetup: (formation: Record<string, PieceKind>, generalId: GeneralId) => void;
  onStartLobbyGame: () => void;
}

const isCampLocal = (lr: number, lc: number) =>
  (lr === 1 && (lc === 1 || lc === 3)) ||
  (lr === 2 && lc === 2) ||
  (lr === 3 && (lc === 1 || lc === 3));

const FOUR_PLAYER_URL = 'https://agleeman.github.io/fusion-tabletop-4p/';

export const SetupScreen: React.FC<Props> = ({
  officeMode,
  onToggleOfficeMode,
  onStart,
  lobbyState,
  myLobbySeat,
  netRole,
  publicRooms,
  lobbyStatus,
  netError,
  initialRoomCode = '',
  onEnterLobbyTab,
  onLeaveLobbyTab,
  onCreateRoom,
  onJoinRoom,
  onLeaveRoom,
  onRefreshLobby,
  onApplyPreset,
  onToggleLobbyGenerals,
  onClaimSeat,
  onSetSeatAi,
  onKickSeat,
  onUpdateMyLobbySetup,
  onStartLobbyGame,
}) => {
  const [modeTab, setModeTab] = useState<'solo' | 'lobby'>(initialRoomCode ? 'lobby' : 'solo');
  const [enableGenerals, setEnableGenerals] = useState(true);
  const [playerGeneral, setPlayerGeneral] = useState<GeneralId>('zhangfei');
  const [seedCounter, setSeedCounter] = useState(1);
  const [formation, setFormation] = useState<Record<string, PieceKind>>(() =>
    generatePresetFormation(0, 'balanced', 2026)
  );
  const [selectedCell, setSelectedCell] = useState<string | null>(null);

  const [nickname, setNickname] = useState<string>(() => {
    try {
      return localStorage.getItem('ft_nickname') || `玩家${Math.floor(100 + Math.random() * 899)}`;
    } catch {
      return '牌桌玩家';
    }
  });
  const [roomName, setRoomName] = useState('双人极速1v1约战房');
  const [isPublic, setIsPublic] = useState(true);
  const [createPreset, setCreatePreset] = useState<RoomPresetKey>('2h');
  const [joinCode, setJoinCode] = useState(initialRoomCode);
  const [copiedTip, setCopiedTip] = useState(false);

  const activeEditSeat: Seat = modeTab === 'lobby' && lobbyState && myLobbySeat !== null ? myLobbySeat : 0;
  const [lobbyFormation, setLobbyFormation] = useState<Record<string, PieceKind>>(() =>
    generatePresetFormation(0, 'balanced', 2026)
  );
  const [lobbyGeneral, setLobbyGeneral] = useState<GeneralId>('zhangfei');
  const [lastSeatSynced, setLastSeatSynced] = useState<Seat | null>(null);

  useEffect(() => {
    try { localStorage.setItem('ft_nickname', nickname); } catch { /* ignore */ }
  }, [nickname]);

  useEffect(() => {
    if (modeTab === 'lobby') onEnterLobbyTab();
    else if (!lobbyState) onLeaveLobbyTab();
  }, [modeTab]);

  useEffect(() => {
    if (lobbyState && myLobbySeat !== null && lastSeatSynced !== myLobbySeat) {
      const fresh = generatePresetFormation(myLobbySeat, 'balanced', 2026 + myLobbySeat * 97);
      const gen = lobbyState.slots[myLobbySeat]?.generalId ?? 'zhangfei';
      setLobbyFormation(fresh);
      setLobbyGeneral(gen);
      setLastSeatSynced(myLobbySeat);
      setSelectedCell(null);
      onUpdateMyLobbySetup(fresh, gen);
    }
    if (!lobbyState && lastSeatSynced !== null) {
      setLastSeatSynced(null);
    }
  }, [lobbyState, myLobbySeat, lastSeatSynced]);

  const currentFormation = modeTab === 'lobby' && lobbyState ? lobbyFormation : formation;
  const currentGeneral = modeTab === 'lobby' && lobbyState ? lobbyGeneral : playerGeneral;
  const validation = useMemo(
    () => validateCampFormation(activeEditSeat, currentFormation),
    [activeEditSeat, currentFormation]
  );

  const applyPresetFormation = (style: FormationStyle) => {
    const nextSeed = 2026 + seedCounter * 137;
    setSeedCounter((v) => v + 1);
    const next = generatePresetFormation(activeEditSeat, style, nextSeed);
    setSelectedCell(null);
    if (modeTab === 'lobby' && lobbyState) {
      setLobbyFormation(next);
      onUpdateMyLobbySetup(next, lobbyGeneral);
    } else {
      setFormation(next);
    }
  };

  const handleCellClick = (lr: number, lc: number) => {
    if (isCampLocal(lr, lc)) return;
    const id = nodeId(...campLocalToGlobal(activeEditSeat, lr, lc));
    if (!selectedCell) {
      if (currentFormation[id]) setSelectedCell(id);
      return;
    }
    if (selectedCell === id) {
      setSelectedCell(null);
      return;
    }
    const next = { ...currentFormation };
    const a = next[selectedCell];
    const b = next[id];
    if (b) {
      next[selectedCell] = b;
      next[id] = a;
    } else {
      next[id] = a;
      delete next[selectedCell];
    }
    setSelectedCell(null);
    if (modeTab === 'lobby' && lobbyState) {
      setLobbyFormation(next);
      onUpdateMyLobbySetup(next, lobbyGeneral);
    } else {
      setFormation(next);
    }
  };

  const handleGeneralPick = (gid: GeneralId) => {
    if (modeTab === 'lobby' && lobbyState) {
      setLobbyGeneral(gid);
      onUpdateMyLobbySetup(lobbyFormation, gid);
    } else {
      setPlayerGeneral(gid);
    }
  };

  const copyInviteLink = () => {
    if (!lobbyState) return;
    const url = new URL(window.location.href);
    url.searchParams.set('room', lobbyState.roomCode);
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(url.toString()).then(() => {
        setCopiedTip(true);
        window.setTimeout(() => setCopiedTip(false), 1800);
      }).catch(() => {});
    }
  };

  const renderFormationEditor = () => (
    <div className="setup-panel">
      <div className="panel-title-row">
        <h3>{SEAT_SHORT[activeEditSeat]}军军棋布阵（点击两格互换）</h3>
        <span className={`valid-pill ${validation.valid ? 'ok' : 'err'}`}>
          {validation.valid ? '✓ 阵型合法' : `✗ ${validation.errors[0]}`}
        </span>
      </div>
      <div className="preset-row">
        <button className="btn btn-sm" onClick={() => applyPresetFormation('balanced')}>经典均衡阵</button>
        <button className="btn btn-sm" onClick={() => applyPresetFormation('aggressive')}>重兵强攻阵</button>
        <button className="btn btn-sm" onClick={() => applyPresetFormation('defensive')}>铁桶防守阵</button>
        <button className="btn btn-sm" onClick={() => applyPresetFormation('random')}>随机合法阵</button>
      </div>
      <div className="formation-grid">
        {Array.from({ length: 6 }, (_, lr) =>
          Array.from({ length: 5 }, (_, lc) => {
            const id = nodeId(...campLocalToGlobal(activeEditSeat, lr, lc));
            const camp = isCampLocal(lr, lc);
            const hq = lr === 5 && (lc === 1 || lc === 3);
            const kind = currentFormation[id];
            const isSel = selectedCell === id;
            return (
              <button
                key={`${lr}-${lc}`}
                disabled={camp}
                onClick={() => handleCellClick(lr, lc)}
                className={`fm-cell ${camp ? 'camp' : ''} ${hq ? 'hq' : ''} ${isSel ? 'sel' : ''} ${kind ? `kind-${kind}` : ''}`}
              >
                {camp ? '行营' : kind ? PIECE_META[kind].label : hq ? '大本营' : '空'}
              </button>
            );
          })
        )}
      </div>
      <p className="hint-text">军旗须在大本营 · 地雷须在后两排 · 炸弹不可放第一排 · 行营留空</p>
      <div className="dingque-box">
        <span className="dq-label">⚡ 2人极速麻将：仅万/条（72 张），起手 10 张，无需定缺，11 张直接胡牌发射导弹！</span>
      </div>
    </div>
  );

  const renderGeneralPicker = (enabled: boolean, onToggle?: (val: boolean) => void) => (
    <div className="setup-panel">
      <div className="panel-title-row">
        <h3>可选规则：三国杀标准包武将</h3>
        {onToggle && (
          <label className="switch-label">
            <input type="checkbox" checked={enabled} onChange={(e) => onToggle(e.target.checked)} />
            <span>{enabled ? '已启用' : '关闭（全员白板统帅）'}</span>
          </label>
        )}
      </div>
      {enabled ? (
        <div className="general-grid">
          {PLAYABLE_GENERAL_IDS.map((gid) => {
            const g = GENERALS[gid];
            const active = currentGeneral === gid;
            return (
              <button
                key={gid}
                onClick={() => handleGeneralPick(gid)}
                className={`gen-card ${active ? 'active' : ''}`}
              >
                <div className="gen-card-inner">
                  <GeneralPortrait generalId={gid} size="sm" officeMode={officeMode} />
                  <div className="gen-card-text">
                    <div className="gen-top">
                      <span className={`kingdom k-${g.kingdom}`}>{g.kingdom}</span>
                      <strong className="gen-name">{g.name}</strong>
                      <span className="gen-hp">上限{g.handLimit}</span>
                    </div>
                    <div className="gen-skills">{g.skillNames.join(' · ')}</div>
                    <div className="gen-desc">{g.summary}</div>
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      ) : (
        <div className="empty-gen-box">
          <p>当前未启用武将扩展，双方均为【白板统帅】，专注于纯粹的五合一牌桌对决。</p>
        </div>
      )}
    </div>
  );

  const renderSeatSlotCard = (slot: RoomSeatSlot) => {
    const isMe = myLobbySeat === slot.seat;
    const isHost = netRole === 'host';
    const canSit = slot.kind === 'empty' && !isMe;
    return (
      <div key={slot.seat} className={`lobby-seat-card kind-${slot.kind} ${isMe ? 'is-me' : ''}`}>
        <div className="ls-head">
          <strong>{SEAT_SHORT[slot.seat]}军</strong>
          <span className={`ls-badge ${slot.kind}`}>
            {slot.kind === 'human' ? (isMe ? '👤 我' : '👤 真人') : slot.kind === 'ai' ? '🤖 AI' : '空位'}
          </span>
        </div>
        <div className="ls-name">{slot.name}</div>
        {lobbyState?.enableGenerals && slot.kind !== 'empty' && (
          <div className="ls-gen">主将：{GENERALS[slot.generalId].name}</div>
        )}
        <div className="ls-actions">
          {canSit && (
            <button className="btn btn-xs btn-primary" onClick={() => onClaimSeat(slot.seat)}>
              坐此位置
            </button>
          )}
          {isHost && !isMe && slot.kind === 'empty' && (
            <button className="btn btn-xs" onClick={() => onSetSeatAi(slot.seat, true)}>
              + 设为 AI
            </button>
          )}
          {isHost && !isMe && slot.kind === 'ai' && (
            <button className="btn btn-xs" onClick={() => onSetSeatAi(slot.seat, false)}>
              清空为真人位
            </button>
          )}
          {isHost && !isMe && slot.kind === 'human' && (
            <button className="btn btn-xs btn-danger" onClick={() => onKickSeat(slot.seat)}>
              请离
            </button>
          )}
        </div>
      </div>
    );
  };

  const allSeatsFilled = Boolean(lobbyState && lobbyState.slots.every((s) => s.kind !== 'empty'));
  const statusLabel =
    lobbyStatus === 'hub'
      ? '🟢 大厅已在线（主节点）'
      : lobbyStatus === 'connected'
        ? '🟢 大厅已在线'
        : lobbyStatus === 'connecting'
          ? '🟡 连接大厅中…'
          : '⚪ 离线（仅本机同浏览器）';

  return (
    <div className="setup-screen">
      <div className="setup-card">
        <header className="setup-header">
          <div>
            <h1>{officeMode ? '双节点协作排布工作台' : '五合一终极牌桌 · 2人极速版'}</h1>
            <p className="setup-sub">
              {officeMode
                ? '1v1 节点对决 · 376 项主资源 · 72 项极速流转单元'
                : '双人军棋 × 三国杀军争(160) × 斗地主扑克(108) × 极速麻将(72无定缺) × UNO(108)'}
            </p>
          </div>
          <label className="office-toggle-pill">
            <input type="checkbox" checked={officeMode} onChange={onToggleOfficeMode} />
            <span>🔇 上班静音模式</span>
          </label>
        </header>

        <div className="setup-mode-bar">
          <div className="mode-tabs">
            <button className={`mode-tab ${modeTab === 'lobby' ? 'active' : ''}`} onClick={() => setModeTab('lobby')}>
              🌐 房间大厅 &amp; 建房
            </button>
            <button className={`mode-tab ${modeTab === 'solo' ? 'active' : ''}`} onClick={() => setModeTab('solo')}>
              ⚡ 单人 1v1（1人 vs 1AI）
            </button>
          </div>
          <a className="btn btn-sm cross-link-btn" href={FOUR_PLAYER_URL} target="_blank" rel="noreferrer">
            前往 4人2v2版（自由人机 / 4人联机）→
          </a>
        </div>

        {modeTab === 'solo' && (
          <>
            <div className="setup-grid">
              {renderFormationEditor()}
              {renderGeneralPicker(enableGenerals, setEnableGenerals)}
            </div>
            <div className="setup-footer">
              <div className="quick-rules">
                <span>• 开局直接掷骰定先手 → 限时选将（无定缺，直接开战！）</span>
                <span>• 72 张极速双门麻将（起手 10 张，11 张即胡）· 司马懿可用三国杀/扑克改判</span>
              </div>
              <button
                className="btn btn-primary btn-lg"
                disabled={!validation.valid}
                onClick={() =>
                  onStart({
                    enableGenerals,
                    playerGeneral,
                    southFormation: formation,
                    southDingque: null,
                  })
                }
              >
                开始 1v1 对决（vs AI）
              </button>
            </div>
          </>
        )}

        {modeTab === 'lobby' && !lobbyState && (
          <div className="lobby-dir-wrap">
            {netError && <div className="lobby-error-banner">⚠ {netError}</div>}

            <div className="lobby-top-actions">
              <div className="lobby-card create-room-box">
                <div className="panel-title-row">
                  <h3>➕ 创建 1v1 联机房间</h3>
                  <span className="lobby-status-chip">{statusLabel}</span>
                </div>
                <div className="lobby-form-grid">
                  <label>
                    <span>我的昵称</span>
                    <input className="lobby-input" maxLength={12} value={nickname} onChange={(e) => setNickname(e.target.value)} />
                  </label>
                  <label>
                    <span>房间名称</span>
                    <input className="lobby-input" maxLength={20} value={roomName} onChange={(e) => setRoomName(e.target.value)} />
                  </label>
                  <label>
                    <span>对局模式</span>
                    <select className="lobby-input" value={createPreset} onChange={(e) => setCreatePreset(e.target.value as RoomPresetKey)}>
                      <option value="2h">2人联机 1v1（邀请 1 位好友）</option>
                      <option value="1h1ai">1人 vs 1AI</option>
                    </select>
                  </label>
                </div>
                <div className="create-room-foot">
                  <label className="switch-label">
                    <input type="checkbox" checked={isPublic} onChange={(e) => setIsPublic(e.target.checked)} />
                    <span>公开到房间大厅</span>
                  </label>
                  <button
                    className="btn btn-primary btn-lg"
                    onClick={() =>
                      onCreateRoom({
                        nickname: nickname.trim() || '房主',
                        roomName: roomName.trim() || '双人极速1v1约战房',
                        isPublic,
                        preset: createPreset,
                        enableGenerals,
                      })
                    }
                  >
                    ➕ 建房
                  </button>
                </div>
              </div>

              <div className="lobby-card join-code-box">
                <h3>🔑 输入房间号快速加入</h3>
                <div className="join-code-row">
                  <input
                    className="lobby-input code-input"
                    maxLength={8}
                    value={joinCode}
                    onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                    placeholder="如 ABC234"
                  />
                  <button
                    className="btn btn-gold"
                    disabled={joinCode.trim().length < 4}
                    onClick={() => onJoinRoom(joinCode.trim(), nickname.trim() || '访客')}
                  >
                    加入房间
                  </button>
                </div>
              </div>
            </div>

            <div className="lobby-card room-list-box">
              <div className="panel-title-row">
                <h3>🌐 公开房间大厅（{publicRooms.length} 个房间等待中）</h3>
                <button className="btn btn-sm" onClick={onRefreshLobby}>🔄 刷新</button>
              </div>
              {publicRooms.length === 0 ? (
                <div className="lobby-empty-rooms">
                  当前大厅暂无公开房间。点击上方 <strong>「➕ 建房」</strong> 创建房间并邀请好友加入！
                </div>
              ) : (
                <div className="room-list-grid">
                  {publicRooms.map((r) => (
                    <div key={r.roomCode} className="room-item-card">
                      <div className="ri-top">
                        <strong>{r.roomName}</strong>
                        <span className="room-code-pill">#{r.roomCode}</span>
                      </div>
                      <div className="ri-meta">
                        <span>房主：{r.hostName}</span>
                        <span>模式：{r.presetLabel}</span>
                        <span>席位：👤{r.humanCount} / 🤖{r.aiCount} / 共{r.maxPlayers}</span>
                      </div>
                      <button className="btn btn-sm btn-primary" onClick={() => onJoinRoom(r.roomCode, nickname.trim() || '访客')}>
                        加入
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {modeTab === 'lobby' && lobbyState && (
          <div className="room-waiting-wrap">
            {netError && <div className="lobby-error-banner">⚠ {netError}</div>}

            <div className="room-header-bar">
              <div className="room-id-group">
                <strong>{lobbyState.roomName}</strong>
                <span className="room-code-pill">房间号：{lobbyState.roomCode}</span>
                <span className="ls-badge">{lobbyState.isPublic ? '🌐 公开房' : '🔒 私密房'}</span>
              </div>
              <div className="room-header-btns">
                <button className="btn btn-sm btn-gold" onClick={copyInviteLink}>
                  {copiedTip ? '✓ 已复制链接' : '📋 复制邀请链接'}
                </button>
                <button className="btn btn-sm" onClick={onLeaveRoom}>退出房间</button>
              </div>
            </div>

            {netRole === 'host' && (
              <div className="preset-bar-box">
                <span className="preset-bar-label">切换模式：</span>
                <div className="preset-row">
                  {(['2h', '1h1ai'] as RoomPresetKey[]).map((pk) => (
                    <button
                      key={pk}
                      className={`btn btn-sm ${lobbyState.preset === pk ? 'btn-primary' : ''}`}
                      onClick={() => onApplyPreset(pk)}
                    >
                      {ROOM_PRESET_LABELS[pk].label}
                    </button>
                  ))}
                </div>
                <label className="switch-label">
                  <input type="checkbox" checked={lobbyState.enableGenerals} onChange={(e) => onToggleLobbyGenerals(e.target.checked)} />
                  <span>启用武将扩展</span>
                </label>
              </div>
            )}

            <div className="team-groups-grid">
              <div className="team-box team-a">
                <div className="team-title">🔴 南军席位</div>
                {renderSeatSlotCard(lobbyState.slots[0])}
              </div>
              <div className="team-box team-b">
                <div className="team-title">🔵 北军席位</div>
                {renderSeatSlotCard(lobbyState.slots[1])}
              </div>
            </div>

            <div className="setup-grid">
              {renderFormationEditor()}
              {renderGeneralPicker(lobbyState.enableGenerals)}
            </div>

            <div className="setup-footer">
              <div className="quick-rules">
                <span>• 你当前位于：<strong>{myLobbySeat !== null ? `${SEAT_SHORT[myLobbySeat]}军` : '未入座'}</strong>（可点击空位换座）</span>
              </div>
              {netRole === 'host' ? (
                <button className="btn btn-primary btn-lg" disabled={!allSeatsFilled || !validation.valid} onClick={onStartLobbyGame}>
                  {allSeatsFilled ? '🚀 开始 1v1 对局' : '等待对手加入或设为 AI…'}
                </button>
              ) : (
                <span className="waiting-host-chip">等待房主点击开始对局…</span>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
