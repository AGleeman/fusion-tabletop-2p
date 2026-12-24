import React from 'react';
import { GameState, SEAT_NAMES, Seat, SgsCard } from '../engine/types';
import { getSeatPieceCount } from '../engine/boardTopology';
import { getEffectiveHandLimit } from '../engine/gameEngine';
import { GENERALS } from '../engine/generals';
import { SUIT_LABEL, formatTile } from '../engine/mahjong';
import { rankLabel, suitSymbol } from '../engine/junzhengDeck';
import { GeneralPortrait } from './GeneralPortrait';

export interface InspectInfo {
  title: string;
  subtitle?: string;
  description: string;
}

export interface PlayerTargetSession {
  kind: 'tiesuo' | 'single_trick';
  label: string;
  cardId?: string;
  minTargets: number;
  maxTargets: number;
  eligibleSeats: Seat[];
  selectedSeats: Seat[];
}

interface Props {
  state: GameState;
  mySeat?: Seat;
  officeMode: boolean;
  playerTargetSession?: PlayerTargetSession | null;
  onSelectTargetSeat?: (seat: Seat) => void;
  onCatchUno: (targetSeat: Seat) => void;
  onInspect?: (info: InspectInfo) => void;
}

function EquipMiniSlot({
  icon,
  label,
  card,
  onInspect,
}: {
  icon: string;
  label: string;
  card: SgsCard | null;
  onInspect?: (info: InspectInfo) => void;
}) {
  return (
    <div
      className={`opp-eq-slot ${card ? 'filled tappable' : 'empty'} hover-tip-wrap`}
      onClick={
        card && onInspect
          ? (e) => {
              e.stopPropagation();
              onInspect({
                title: `${suitSymbol(card.suit)}${rankLabel(card.rank)} ${card.name}`,
                subtitle: `装备 · ${label}`,
                description: card.description,
              });
            }
          : undefined
      }
    >
      <span className="eq-icon">{icon}</span>
      <span className="eq-name">{card ? card.name : label}</span>
      {card && (
        <div className="hover-tip-card tip-below">
          <div className="ht-title">
            {suitSymbol(card.suit)}{rankLabel(card.rank)} {card.name}
          </div>
          <div className="ht-desc">{card.description}</div>
        </div>
      )}
    </div>
  );
}

export const PlayerPanels: React.FC<Props> = ({
  state,
  mySeat = 0,
  officeMode,
  playerTargetSession,
  onSelectTargetSeat,
  onCatchUno,
  onInspect,
}) => {
  const s: Seat = mySeat === 0 ? 1 : 0;
  const p = state.players[s];
  const gen = GENERALS[p.generalId];
  const pieces = getSeatPieceCount(state.board, s);
  const effLimit = getEffectiveHandLimit(p);
  const isCurrent = state.currentSeat === s && !state.pendingPrompt;
  const canCatch = p.mainHand.length === 1 && !p.unoCalled && !p.eliminated;
  const skipped = state.skipSeats.includes(s);
  const isTargetEligible = Boolean(playerTargetSession?.eligibleSeats.includes(s));
  const pickedIdx = playerTargetSession ? playerTargetSession.selectedSeats.indexOf(s) : -1;
  const isTargetPicked = pickedIdx !== -1;
  const dimForTarget = Boolean(playerTargetSession && !isTargetEligible);

  return (
    <div className="opponents-row opponents-row-2p">
      <div
        onClick={isTargetEligible ? () => onSelectTargetSeat?.(s) : undefined}
        className={`opp-card opp-card-2p seat-${s} enemy ${isCurrent ? 'current' : ''} ${p.eliminated ? 'eliminated' : ''} ${isTargetEligible ? 'targetable' : ''} ${isTargetPicked ? 'picked-target' : ''} ${dimForTarget ? 'not-targetable' : ''}`}
      >
        {isTargetEligible && (
          <div className={`target-pick-pill ${isTargetPicked ? 'picked' : ''}`}>
            {isTargetPicked ? `✓ 已选${playerTargetSession!.maxTargets > 1 ? ` ${pickedIdx + 1}` : ''}` : '🎯 点击选中'}
          </div>
        )}
        <div className="opp-top-grid">
          <div
            className="hover-tip-wrap tappable"
            onClick={
              onInspect
                ? (e) => {
                    e.stopPropagation();
                    onInspect({
                      title: `${gen.name} · [${gen.kingdom}]`,
                      subtitle: `手牌上限 ${effLimit}（基础${p.handLimit}${p.unoStack > 0 ? `+UNO叠层${p.unoStack}` : ''}） · ${gen.skillNames.join(' · ')}`,
                      description: gen.summary,
                    });
                  }
                : undefined
            }
          >
            <GeneralPortrait generalId={p.generalId} size="sm" officeMode={officeMode} />
            <div className="hover-tip-card tip-below">
              <div className="ht-title">
                {gen.name} · [{gen.kingdom}] · 手牌上限 {effLimit}
              </div>
              <div className="ht-skill">{gen.skillNames.join(' · ')}</div>
              <div className="ht-desc">{gen.summary}</div>
            </div>
          </div>

          <div className="opp-info">
            <div className="opp-head">
              <div className="opp-title">
                <span className="opp-dot" />
                <strong>{SEAT_NAMES[s]}</strong>
                {state.enableGenerals && <span className="opp-gen">{gen.name}</span>}
                {p.isBot && <span className="bot-tag">AI</span>}
              </div>
              <div className="opp-hp">
                {p.eliminated ? '已出局' : `棋:${pieces} · 亡:${p.fallenPieces.length}`}
              </div>
            </div>

            <div className="opp-stats">
              <span>主牌:{p.mainHand.length}/{effLimit}</span>
              <span>麻将:{p.mahjongHand.length}</span>
              {p.dingque && <span className="dq-tag">缺{SUIT_LABEL[p.dingque]}</span>}
              {p.huCount > 0 && <span className="hu-badge">胡×{p.huCount} 🚀</span>}
              {p.engineerBuffRounds > 0 && <span className="buff-badge">✈️工兵{p.engineerBuffRounds}</span>}
              {p.chained && <span className="chain-badge">⛓连环</span>}
              {skipped && <span className="skip-badge">⊘下回跳过</span>}
              {p.flagRevealed && !p.eliminated && <span className="flag-badge">🚩明旗</span>}
              {p.mainHand.length === 1 && p.unoCalled && <span className="uno-ok-badge">UNO!</span>}
              {p.unoStack > 0 && <span className="uno-ok-badge">🎴叠×{p.unoStack}</span>}
            </div>
          </div>
        </div>

        <div className="opp-equip-grid">
          <EquipMiniSlot icon="⚔" label="武器" card={p.equipment.weapon} onInspect={onInspect} />
          <EquipMiniSlot icon="🛡" label="防具" card={p.equipment.armor} onInspect={onInspect} />
          <EquipMiniSlot icon="🐎" label="+1马" card={p.equipment.horsePlus} onInspect={onInspect} />
          <EquipMiniSlot icon="🏇" label="-1马" card={p.equipment.horseMinus} onInspect={onInspect} />
        </div>

        <div className="opp-judge-row">
          <span className="zone-mini-label">判定区:</span>
          {p.delayTricks.length === 0 ? (
            <span className="judge-empty">无</span>
          ) : (
            p.delayTricks.map((d) => (
              <span
                key={d.id}
                className="judge-chip hover-tip-wrap tappable"
                onClick={
                  onInspect
                    ? (e) => {
                        e.stopPropagation();
                        onInspect({
                          title: `⏳ ${d.name}`,
                          subtitle: `延时锦囊（${SEAT_NAMES[s]}判定区）`,
                          description: d.description,
                        });
                      }
                    : undefined
                }
              >
                ⏳{d.name}
                <div className="hover-tip-card tip-below">
                  <div className="ht-title">{d.name}</div>
                  <div className="ht-desc">{d.description}</div>
                </div>
              </span>
            ))
          )}
          {p.mahjongMelds.map((m, idx) => {
            const label = m.type === 'peng' ? '碰' : m.type === 'an_gang' ? '暗杠' : m.type === 'bu_gang' ? '补杠' : '明杠';
            return (
              <span key={idx} className="opp-meld-set" title={`${label}：${formatTile(m.tiles[0])}`}>
                <span className="opp-meld-tag">{label}</span>
                {m.tiles.map((mt, ti) => {
                  const faceDown = m.type === 'an_gang' && (ti === 0 || ti === m.tiles.length - 1);
                  return (
                    <span key={mt.id || ti} className={`opp-meld-mini suit-${mt.suit} ${faceDown ? 'facedown' : ''}`}>
                      {faceDown ? '▪' : `${mt.value}${SUIT_LABEL[mt.suit]}`}
                    </span>
                  );
                })}
              </span>
            );
          })}
        </div>

        {canCatch && (
          <button
            className="btn btn-danger btn-xs catch-uno-btn"
            onClick={(e) => {
              e.stopPropagation();
              onCatchUno(s);
            }}
          >
            抓包忘喊 UNO (+2牌)
          </button>
        )}
      </div>
    </div>
  );
};
