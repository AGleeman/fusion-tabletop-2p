import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  GameAction,
  GameConfig,
  GameState,
  GeneralId,
  LogCategory,
  MahjongSuit,
  SEAT_NAMES,
  SEAT_SHORT,
  Seat,
  isEnemy,
} from './engine/types';
import { canBonusAttackWithChess, createInitialState, dispatchAction, getRemainingChessMoves } from './engine/gameEngine';
import {
  getLegalMoves,
  getMobileNonFlagNodes,
  getNonFlagNodes,
  getTrickEligibleTargets,
} from './engine/boardTopology';
import { chooseBestDingque, sortMahjongHand, SUIT_LABEL } from './engine/mahjong';
import { GENERALS, PLAYABLE_GENERAL_IDS } from './engine/generals';
import { computeBotAction } from './ai/botController';
import { SetupScreen } from './ui/SetupScreen';
import { LuzhanqiBoard } from './ui/LuzhanqiBoard';
import { PlayerPanels, PlayerTargetSession } from './ui/PlayerPanels';
import { ActionCockpit, BoardTargetSession } from './ui/ActionCockpit';
import { RulesModal } from './ui/RulesModal';
import { BossKeyOverlay } from './ui/BossKeyOverlay';
import { OpeningDiceModal } from './ui/OpeningDiceModal';
import { GeneralPortrait } from './ui/GeneralPortrait';
import { setAudioMuted, sfx } from './ui/sound';

const GAME_TITLE = '五合一终极牌桌（双人 vs AI 版）— 军棋×三国杀×斗地主×血流麻将×UNO';
const OFFICE_TITLE = '2026 Q4 项目节点矩阵 - 内部协作视图';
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
    if (p.kind === 'FLAG_DYING_RESCUE') return state.players[p.queue[0]].isBot;
    if (p.kind === 'MAHJONG_GANG_DISCARD') return state.players[p.seat].isBot;
    if (p.kind === 'DISCARD_HAND') return state.players[p.seat].isBot;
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

const GENERAL_PICK_SECONDS = 20;
const DINGQUE_PICK_SECONDS = 15;

export const App: React.FC = () => {
  const [gameState, setGameState] = useState<GameState | null>(null);
  const [selectedPieceNodeId, setSelectedPieceNodeId] = useState<string | null>(null);
  const [selectedShaCardIds, setSelectedShaCardIds] = useState<string[]>([]);
  const [godView, setGodView] = useState(false);
  const [showRules, setShowRules] = useState(false);
  const [aiSpeed, setAiSpeed] = useState<number>(520);
  const [officeMode, setOfficeMode] = useState<boolean>(() => {
    try {
      return localStorage.getItem('fusion_office_mode') === '1';
    } catch {
      return false;
    }
  });
  const [bossKeyActive, setBossKeyActive] = useState(false);
  const [openingStep, setOpeningStep] = useState<'none' | 'dice' | 'general' | 'dingque'>('none');
  const [generalCandidates, setGeneralCandidates] = useState<GeneralId[]>([]);
  const [pickTimeLeft, setPickTimeLeft] = useState<number>(DINGQUE_PICK_SECONDS);
  const [boardTargetSession, setBoardTargetSession] = useState<BoardTargetSession | null>(null);
  const [playerTargetSession, setPlayerTargetSession] = useState<PlayerTargetSession | null>(null);
  const [ddzShaArmed, setDdzShaArmed] = useState<boolean>(false);
  const timerRef = useRef<number | null>(null);

  // Sync office silent mode with Web Audio + localStorage
  useEffect(() => {
    setAudioMuted(officeMode);
    try {
      localStorage.setItem('fusion_office_mode', officeMode ? '1' : '0');
    } catch {
      // ignore storage errors
    }
  }, [officeMode]);

  // Sync document title for stealth / office modes
  useEffect(() => {
    if (bossKeyActive) {
      document.title = BOSS_TITLE;
    } else if (officeMode) {
      document.title = OFFICE_TITLE;
    } else {
      document.title = GAME_TITLE;
    }
  }, [officeMode, bossKeyActive]);

  // Global keyboard shortcuts: F2 / Alt+B = Boss Key, Alt+M = Office Silent Mode
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'F2' || (e.altKey && (e.key === 'b' || e.key === 'B'))) {
        e.preventDefault();
        setBossKeyActive((v) => !v);
      } else if (e.altKey && (e.key === 'm' || e.key === 'M')) {
        e.preventDefault();
        setOfficeMode((v) => !v);
      } else if (e.key === 'Escape') {
        if (bossKeyActive) setBossKeyActive(false);
        else if (showRules) setShowRules(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [bossKeyActive, showRules]);

  const handleDispatch = useCallback((action: GameAction) => {
    setGameState((prev) => {
      if (!prev) return prev;
      const next = dispatchAction(prev, action);
      if (next !== prev) {
        if (action.type === 'MOVE_PIECE') {
          if (prev.board[action.toId]) sfx.combat();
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
      return next;
    });
    if (action.type === 'MOVE_PIECE' || action.type === 'END_TURN') {
      setSelectedPieceNodeId(null);
      setDdzShaArmed(false);
    }
    if (action.type === 'END_TURN') {
      setPlayerTargetSession(null);
    }
  }, []);

  // AI loop (pauses cleanly when Boss Key or Opening Dice/Dingque modals are active!)
  useEffect(() => {
    if (!gameState || bossKeyActive || openingStep !== 'none' || !isWaitingForBot(gameState)) {
      return;
    }
    if (timerRef.current) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => {
      const botAction = computeBotAction(gameState);
      if (botAction) {
        handleDispatch(botAction);
      }
    }, aiSpeed);

    return () => {
      if (timerRef.current) window.clearTimeout(timerRef.current);
    };
  }, [gameState, bossKeyActive, openingStep, aiSpeed, handleDispatch]);

  // Timed countdown for opening General Pick (20s) and Mahjong 定缺 (15s), pauses under Boss Key!
  useEffect(() => {
    if (!gameState || bossKeyActive || (openingStep !== 'general' && openingStep !== 'dingque')) {
      return;
    }
    const id = window.setInterval(() => {
      setPickTimeLeft((prev) => {
        if (prev <= 1) {
          window.clearInterval(id);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [gameState, bossKeyActive, openingStep]);

  useEffect(() => {
    if (!gameState || bossKeyActive || pickTimeLeft > 0) return;
    if (openingStep === 'general') {
      const autoGen = generalCandidates[0] ?? gameState.players[0].generalId;
      handleDispatch({ type: 'SET_GENERAL', seat: 0, generalId: autoGen });
      setPickTimeLeft(DINGQUE_PICK_SECONDS);
      setOpeningStep('dingque');
    } else if (openingStep === 'dingque') {
      const autoSuit = chooseBestDingque(gameState.players[0].mahjongHand);
      handleDispatch({ type: 'SET_DINGQUE', seat: 0, suit: autoSuit });
      setOpeningStep('none');
    }
  }, [pickTimeLeft, openingStep, gameState, bossKeyActive, generalCandidates, handleDispatch]);

  const handleSelectTargetSeat = useCallback(
    (seat: Seat) => {
      setPlayerTargetSession((prev) => {
        if (!prev || !prev.eligibleSeats.includes(seat)) return prev;
        if (prev.maxTargets === 1) {
          if (prev.cardId) {
            handleDispatch({
              type: 'PLAY_SGS_CARD',
              seat: 0,
              cardId: prev.cardId,
              targetSeat: seat,
            });
          }
          return null;
        }
        // Multi-target (铁索连环: 0~2 seats; 0 selected = recast!)
        const already = prev.selectedSeats.includes(seat);
        const nextSeats = already
          ? prev.selectedSeats.filter((x) => x !== seat)
          : prev.selectedSeats.length >= prev.maxTargets
            ? [...prev.selectedSeats.slice(1), seat]
            : [...prev.selectedSeats, seat];
        sfx.click();
        return { ...prev, selectedSeats: nextSeats };
      });
    },
    [handleDispatch]
  );

  const handleConfirmPlayerTarget = useCallback(() => {
    setPlayerTargetSession((prev) => {
      if (!prev || !prev.cardId) return null;
      if (prev.kind === 'tiesuo') {
        if (prev.selectedSeats.length === 0) {
          handleDispatch({ type: 'PLAY_SGS_CARD', seat: 0, cardId: prev.cardId, recast: true });
        } else {
          handleDispatch({
            type: 'PLAY_SGS_CARD',
            seat: 0,
            cardId: prev.cardId,
            targetSeat: prev.selectedSeats[0],
            secondTargetSeat: prev.selectedSeats[1],
          });
        }
      }
      return null;
    });
  }, [handleDispatch]);

  const handleStart = (config: GameConfig) => {
    const initial = createInitialState({ ...config, deferFirstTurn: true });
    if (config.enableGenerals) {
      const botGens = new Set([initial.players[1].generalId]);
      const pool = PLAYABLE_GENERAL_IDS.filter((id) => !botGens.has(id) && id !== config.playerGeneral);
      for (let i = pool.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [pool[i], pool[j]] = [pool[j], pool[i]];
      }
      const picks = [config.playerGeneral, ...pool.slice(0, 4)].filter((id) => id !== 'none');
      setGeneralCandidates(picks);
    } else {
      setGeneralCandidates([]);
    }
    setGameState(initial);
    setSelectedPieceNodeId(null);
    setBoardTargetSession(null);
    setOpeningStep('dice');
  };

  const targetHighlightIds = useMemo(() => {
    if (!gameState || !boardTargetSession) return new Set<string>();
    const s = boardTargetSession;
    if (s.trickName === '决斗') {
      if (s.step === 'pick_mine') return new Set(getNonFlagNodes(gameState.board, 0));
      if (s.step === 'pick_enemy') {
        const ids: string[] = [];
        for (const e of gameState.players) {
          if (!e.eliminated && isEnemy(0, e.seat)) {
            if (gameState.enableGenerals && e.generalId === 'zhugeliang' && e.mainHand.length === 0) continue;
            ids.push(...getTrickEligibleTargets(gameState.board, e.seat));
          }
        }
        return new Set(ids);
      }
    } else if (s.trickName === '火攻') {
      const ids: string[] = [];
      for (const e of gameState.players) {
        if (!e.eliminated && isEnemy(0, e.seat) && e.mainHand.length > 0) {
          ids.push(...getTrickEligibleTargets(gameState.board, e.seat));
        }
      }
      return new Set(ids);
    } else if (s.trickName === '借刀杀人') {
      if (s.step === 'pick_armed_enemy_piece') {
        const ids: string[] = [];
        for (const e of gameState.players) {
          if (!e.eliminated && isEnemy(0, e.seat) && e.equipment.weapon) {
            ids.push(...getMobileNonFlagNodes(gameState.board, e.seat));
          }
        }
        return new Set(ids);
      }
      if (s.step === 'pick_victim_piece' && s.sourceSeat !== undefined) {
        const ids: string[] = [];
        for (const pl of gameState.players) {
          if (!pl.eliminated && pl.seat !== s.sourceSeat) {
            ids.push(...getTrickEligibleTargets(gameState.board, pl.seat));
          }
        }
        return new Set(ids);
      }
    }
    return new Set<string>();
  }, [gameState, boardTargetSession]);

  const handleNodeClick = (nodeId: string) => {
    if (!gameState) return;

    // 0. Interactive Board Targeting for 决斗 / 火攻 / 借刀杀人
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
        handleDispatch({
          type: 'PLAY_SGS_CARD',
          seat: 0,
          cardId: boardTargetSession.cardId,
          targetSeat: piece.owner,
          sourceNodeId: boardTargetSession.sourceNodeId,
          targetNodeId: nodeId,
        });
        setBoardTargetSession(null);
        return;
      }

      if (boardTargetSession.trickName === '火攻') {
        handleDispatch({
          type: 'PLAY_SGS_CARD',
          seat: 0,
          cardId: boardTargetSession.cardId,
          targetSeat: piece.owner,
          targetNodeId: nodeId,
        });
        setBoardTargetSession(null);
        return;
      }

      if (boardTargetSession.trickName === '借刀杀人') {
        if (boardTargetSession.step === 'pick_armed_enemy_piece') {
          setBoardTargetSession({
            ...boardTargetSession,
            step: 'pick_victim_piece',
            sourceNodeId: nodeId,
            sourceSeat: piece.owner,
          });
          sfx.click();
          return;
        }
        handleDispatch({
          type: 'PLAY_SGS_CARD',
          seat: 0,
          cardId: boardTargetSession.cardId,
          targetSeat: boardTargetSession.sourceSeat,
          sourceNodeId: boardTargetSession.sourceNodeId,
          targetNodeId: nodeId,
        });
        setBoardTargetSession(null);
        return;
      }
    }

    // 1. Missile launch targeting
    if (
      gameState.pendingPrompt?.kind === 'MISSILE_TARGET' &&
      gameState.pendingPrompt.queue[0] === 0
    ) {
      handleDispatch({ type: 'LAUNCH_MISSILE', seat: 0, targetNodeId: nodeId });
      return;
    }

    // 1b. 南蛮入侵 / 万箭齐发 / 火攻·藤甲引燃 outside-camp piece pick
    if (
      gameState.pendingPrompt?.kind === 'PICK_OUTSIDE_PIECE' &&
      gameState.pendingPrompt.pickerSeat === 0
    ) {
      handleDispatch({ type: 'PICK_OUTSIDE_PIECE', seat: 0, targetNodeId: nodeId });
      return;
    }

    // 2. Normal军棋 movement for Seat 0
    if (gameState.pendingPrompt || gameState.currentSeat !== 0 || gameState.turnPhase !== 'action') return;
    const me = gameState.players[0];
    const hasMoveQuota = getRemainingChessMoves(gameState, 0) > 0;
    const canBonusAttack = canBonusAttackWithChess(gameState, 0);
    if (!hasMoveQuota && !canBonusAttack) return;

    const clickedPiece = gameState.board[nodeId];
    if (selectedPieceNodeId) {
      if (selectedPieceNodeId === nodeId) {
        setSelectedPieceNodeId(null);
        return;
      }
      const legal = getLegalMoves(
        gameState.board,
        selectedPieceNodeId,
        0,
        me.engineerBuffRounds > 0
      );
      if (legal.includes(nodeId) && (hasMoveQuota || Boolean(gameState.board[nodeId]))) {
        const targetOcc = gameState.board[nodeId];
        handleDispatch({
          type: 'MOVE_PIECE',
          seat: 0,
          fromId: selectedPieceNodeId,
          toId: nodeId,
          useDdzStack: targetOcc && ddzShaArmed ? true : undefined,
          shaCardId: targetOcc && !ddzShaArmed && selectedShaCardIds.length === 1 ? selectedShaCardIds[0] : undefined,
          shaCardIds:
            targetOcc && !ddzShaArmed && selectedShaCardIds.length === 2
              ? [selectedShaCardIds[0], selectedShaCardIds[1]]
              : undefined,
        });
        setSelectedShaCardIds([]);
        return;
      }
    }
    if (clickedPiece && clickedPiece.owner === 0) {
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
          onStart={handleStart}
        />
      ) : (
        <div className="game-layout">
          {/* Top toolbar */}
          <header className="top-bar">
            <div className="top-title">
              <strong>{officeMode ? '协作调度矩阵 · 视图 A' : '五合一终极牌桌 · 双人 vs AI'}</strong>
              <span className="turn-chip">
                第 {gameState.turn} 回合 · 当前：{SEAT_NAMES[gameState.currentSeat]}
              </span>
              {gameState.phase === 'ended' && (
                <span className="winner-chip">{gameState.winReason}</span>
              )}
            </div>
            <div className="top-controls">
              <button
                className={`btn btn-sm ${officeMode ? 'btn-primary' : ''}`}
                onClick={() => setOfficeMode((v) => !v)}
                title="Alt+M 切换上班静音模式（零声音 + 低调皮肤 + 伪装标题）"
              >
                {officeMode ? '🔇 静音已开' : '🔊 上班静音'}
              </button>
              <button
                className="btn btn-sm"
                onClick={() => setBossKeyActive(true)}
                title="F2 或 Alt+B 一键切换报表看板并暂停 AI"
              >
                📊 老板键(F2)
              </button>
              <button
                className={`btn btn-sm ${godView ? 'btn-gold' : ''}`}
                onClick={() => setGodView((v) => !v)}
              >
                {godView ? '👁 透视中' : '透视暗棋'}
              </button>
              <select
                className="speed-select"
                value={aiSpeed}
                onChange={(e) => setAiSpeed(Number(e.target.value))}
                title="AI 行动速度"
              >
                <option value={220}>AI 极快</option>
                <option value={520}>AI 正常</option>
                <option value={950}>AI 悠闲</option>
              </select>
              <button className="btn btn-sm" onClick={() => setShowRules(true)}>规则说明</button>
              <button className="btn btn-sm" onClick={() => setGameState(null)}>重新开局</button>
            </div>
          </header>

          {/* Main grid */}
          <div className="main-grid">
            <div className="play-area">
              <PlayerPanels
                state={gameState}
                officeMode={officeMode}
                playerTargetSession={playerTargetSession}
                onSelectTargetSeat={handleSelectTargetSeat}
                onCatchUno={(targetSeat) =>
                  handleDispatch({ type: 'CATCH_UNO', catcherSeat: 0, targetSeat })
                }
              />

              <div className="board-center">
                <LuzhanqiBoard
                  state={gameState}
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
                onDispatch={handleDispatch}
                onSelectShaCards={setSelectedShaCardIds}
                onArmDdzSha={setDdzShaArmed}
                boardTargetSession={boardTargetSession}
                onStartBoardTargeting={(session) => {
                  setSelectedPieceNodeId(null);
                  setPlayerTargetSession(null);
                  setBoardTargetSession(session);
                }}
                onCancelBoardTargeting={() => setBoardTargetSession(null)}
                playerTargetSession={playerTargetSession}
                onStartPlayerTargeting={(session) => {
                  setSelectedPieceNodeId(null);
                  setBoardTargetSession(null);
                  setPlayerTargetSession(session);
                }}
                onSelectTargetSeat={handleSelectTargetSeat}
                onConfirmPlayerTarget={handleConfirmPlayerTarget}
                onCancelPlayerTargeting={() => setPlayerTargetSession(null)}
                officeMode={officeMode}
              />
            </div>

            {/* Right Battle Log */}
            <aside className="log-sidebar">
              <div className="log-head">
                <strong>{officeMode ? '节点事件流' : '战局实况'}</strong>
                <span className="deck-counts">
                  主牌 {gameState.mainDeck.length} · 麻将墙 {gameState.mahjongWall.length}
                </span>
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
                <h2>{gameState.winnerTeam === 0 ? '🎉 胜利！' : '⚔ 对局结束'}</h2>
                <p>{gameState.winReason}</p>
                <div className="end-stats">
                  <div>总回合：{gameState.turn}</div>
                  <div>我方倍率：×{gameState.multiplier}</div>
                  <div>我方胡牌：{gameState.players[0].huCount} 次（导弹命中 {gameState.players[0].missileHits} 次）</div>
                </div>
                <button className="btn btn-primary btn-lg" onClick={() => setGameState(null)}>
                  再来一局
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
              setPickTimeLeft(DINGQUE_PICK_SECONDS);
              setOpeningStep('dingque');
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
                <span className={`timer-badge ${pickTimeLeft <= 5 ? 'timer-urgent' : ''}`}>
                  剩余 {pickTimeLeft}s
                </span>
              </div>
              <div className="timer-bar-wrap">
                <div
                  className={`timer-bar-fill ${pickTimeLeft <= 5 ? 'timer-urgent' : ''}`}
                  style={{ width: `${pct}%` }}
                />
              </div>
              <p className="dice-note">
                先手已定（{SEAT_SHORT[gameState.openingDice.winnerSeat]}军率先行动）！请在倒计时结束前选定本局主将（超时自动选择第 1 位）。
              </p>
              <div className="general-pick-grid">
                {generalCandidates.map((gid, idx) => {
                  const g = GENERALS[gid];
                  return (
                    <button
                      key={gid}
                      className={`gen-card gen-pick-card ${idx === 0 ? 'default-pick' : ''}`}
                      onClick={() => {
                        handleDispatch({ type: 'SET_GENERAL', seat: 0, generalId: gid });
                        setPickTimeLeft(DINGQUE_PICK_SECONDS);
                        setOpeningStep('dingque');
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
      {gameState && openingStep === 'dingque' && (() => {
        const myMj = sortMahjongHand(gameState.players[0].mahjongHand);
        const rec = chooseBestDingque(myMj);
        const counts: Record<MahjongSuit, number> = { wan: 0, tiao: 0, tong: 0 };
        for (const t of myMj) counts[t.suit] += 1;
        const pct = Math.max(0, Math.min(100, (pickTimeLeft / DINGQUE_PICK_SECONDS) * 100));
        return (
          <div className="modal-backdrop">
            <div className="modal-card dingque-modal">
              <div className="timed-modal-head">
                <h2>🀄 四川血流麻将 · 限时定缺</h2>
                <span className={`timer-badge ${pickTimeLeft <= 5 ? 'timer-urgent' : ''}`}>
                  剩余 {pickTimeLeft}s
                </span>
              </div>
              <div className="timer-bar-wrap">
                <div
                  className={`timer-bar-fill ${pickTimeLeft <= 5 ? 'timer-urgent' : ''}`}
                  style={{ width: `${pct}%` }}
                />
              </div>
              <p className="dice-note">
                已发牌完毕！请根据你的 <strong>{myMj.length}</strong> 张麻将手牌选择一门作为缺门（超时自动选推荐缺门 <strong>缺{SUIT_LABEL[rec]}</strong>）。
              </p>
              <div className="dq-preview-strip">
                {myMj.map((t) => (
                  <div key={t.id} className={`mj-tile suit-${t.suit} dq-tile`}>
                    <span className="mj-val">{t.value}</span>
                    <span className="mj-suit">{SUIT_LABEL[t.suit]}</span>
                  </div>
                ))}
              </div>
              <div className="dq-btn-row">
                {(['wan', 'tiao', 'tong'] as MahjongSuit[]).map((suit) => {
                  const isRec = suit === rec;
                  return (
                    <button
                      key={suit}
                      className={`btn btn-lg dq-suit-btn suit-${suit} ${isRec ? 'btn-primary recommended' : ''}`}
                      onClick={() => {
                        handleDispatch({ type: 'SET_DINGQUE', seat: 0, suit });
                        setOpeningStep('none');
                      }}
                    >
                      <span className="dq-btn-title">
                        缺{SUIT_LABEL[suit]}
                        {isRec && <span className="dq-rec-tag">推荐</span>}
                      </span>
                      <span className="dq-btn-count">{counts[suit]} 张</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        );
      })()}
      {showRules && <RulesModal onClose={() => setShowRules(false)} />}
      {bossKeyActive && <BossKeyOverlay onDismiss={() => setBossKeyActive(false)} />}
    </div>
  );
};

export default App;
