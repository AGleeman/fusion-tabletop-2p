import React from 'react';
import { SgsCard } from '../engine/types';
import { rankLabel, suitSymbol } from '../engine/junzhengDeck';
import { UNO_COLOR_HEX } from '../engine/uno';

function SgsEmblem({ card }: { card: SgsCard }) {
  const n = card.name;
  if (n === '杀') {
    return (
      <svg viewBox="0 0 36 36" className="cv-svg">
        <path d="M8 28 L26 10 M21 9 L27 9 L27 15 M11 21 L15 25" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" fill="none" />
      </svg>
    );
  }
  if (n === '火杀' || n === '火攻') {
    return (
      <svg viewBox="0 0 36 36" className="cv-svg">
        <path d="M18 5 C24 12, 28 17, 25 24 C23 29, 13 29, 11 24 C8 18, 12 14, 15 11 C15 15, 17 16, 18 14 C19 10, 18 7, 18 5 Z" fill="#ea580c" stroke="#9a3412" strokeWidth="1.6" />
      </svg>
    );
  }
  if (n === '雷杀' || n === '闪电') {
    return (
      <svg viewBox="0 0 36 36" className="cv-svg">
        <polygon points="20,4 9,20 17,20 15,32 27,15 19,15" fill="#eab308" stroke="#854d0e" strokeWidth="1.5" strokeLinejoin="round" />
      </svg>
    );
  }
  if (n === '闪' || card.category === 'armor') {
    return (
      <svg viewBox="0 0 36 36" className="cv-svg">
        <path d="M18 5 L29 9 L27 21 C25 27 18 31 18 31 C18 31 11 27 9 21 L7 9 Z" fill="#3b82f6" fillOpacity="0.25" stroke="#1d4ed8" strokeWidth="2.2" />
      </svg>
    );
  }
  if (n === '桃' || n === '桃园结义') {
    return (
      <svg viewBox="0 0 36 36" className="cv-svg">
        <path d="M18 29 C8 23, 7 12, 14 9 C16 8, 18 10, 18 12 C18 10, 20 8, 22 9 C29 12, 28 23, 18 29 Z" fill="#f43f5e" stroke="#be123c" strokeWidth="1.6" />
        <path d="M18 9 C20 5, 24 4, 26 6 C23 8, 20 9, 18 9 Z" fill="#22c55e" />
      </svg>
    );
  }
  if (n === '酒') {
    return (
      <svg viewBox="0 0 36 36" className="cv-svg">
        <rect x="13" y="6" width="10" height="5" rx="2" fill="#92400e" />
        <path d="M11 11 H25 C28 16, 28 27, 22 30 H14 C8 27, 8 16, 11 11 Z" fill="#d97706" stroke="#78350f" strokeWidth="1.8" />
        <circle cx="18" cy="21" r="4" fill="#fef3c7" opacity="0.85" />
      </svg>
    );
  }
  if (n === '铁索连环') {
    return (
      <svg viewBox="0 0 36 36" className="cv-svg">
        <ellipse cx="14" cy="20" rx="7" ry="4.5" transform="rotate(-35 14 20)" fill="none" stroke="currentColor" strokeWidth="2.6" />
        <ellipse cx="22" cy="16" rx="7" ry="4.5" transform="rotate(-35 22 16)" fill="none" stroke="currentColor" strokeWidth="2.6" />
      </svg>
    );
  }
  if (card.category === 'weapon') {
    return (
      <svg viewBox="0 0 36 36" className="cv-svg">
        <path d="M9 27 L27 9 M22 9 L27 14 M11 19 L17 25" stroke="#475569" strokeWidth="3" strokeLinecap="round" fill="none" />
        <circle cx="10" cy="26" r="2.2" fill="#b45309" />
      </svg>
    );
  }
  if (card.category === 'horse_plus' || card.category === 'horse_minus') {
    return (
      <svg viewBox="0 0 36 36" className="cv-svg">
        <path d="M11 28 V19 L15 11 L21 8 L24 13 L21 15 L23 20 L25 28" fill="none" stroke="#92400e" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }
  // Scroll icon for tricks / delay tricks
  return (
    <svg viewBox="0 0 36 36" className="cv-svg">
      <rect x="9" y="8" width="18" height="20" rx="2" fill="#fde68a" stroke="#92400e" strokeWidth="1.8" />
      <line x1="13" y1="14" x2="23" y2="14" stroke="#92400e" strokeWidth="1.8" />
      <line x1="13" y1="19" x2="23" y2="19" stroke="#92400e" strokeWidth="1.8" />
      <line x1="13" y1="24" x2="19" y2="24" stroke="#92400e" strokeWidth="1.8" />
    </svg>
  );
}

const CAT_LABEL: Record<string, string> = {
  basic: '基本',
  trick: '锦囊',
  delay: '延时',
  weapon: '武器',
  armor: '防具',
  horse_plus: '防御马',
  horse_minus: '进攻马',
};

function unoActionGlyph(card: SgsCard): string {
  if (card.unoNumber !== undefined) return String(card.unoNumber);
  switch (card.unoAction) {
    case 'skip': return '⊘';
    case 'reverse': return '⇄';
    case 'draw2': return '+2';
    case 'wild': return '★';
    case 'wild4': return '+4';
    default: return '◎';
  }
}

interface CardVisualProps {
  card: SgsCard;
  selected?: boolean;
  unoReady?: boolean;
  dimmed?: boolean;
  skillLit?: boolean;
  officeMode?: boolean;
  onClick?: () => void;
}

export const CardVisual: React.FC<CardVisualProps> = ({
  card,
  selected = false,
  unoReady = false,
  dimmed = false,
  skillLit = false,
  officeMode = false,
  onClick,
}) => {
  const isRedSuit = card.suit === 'heart' || card.suit === 'diamond';
  const suitChar = suitSymbol(card.suit);
  const rankStr = rankLabel(card.rank);
  const unoHex = UNO_COLOR_HEX[card.unoColor];

  // 1. UNO Action Card — unmistakable bold colored card with tilted white oval!
  if (card.category === 'uno') {
    const isWild = card.unoColor === 'wild';
    const bgStyle: React.CSSProperties | undefined = officeMode
      ? undefined
      : isWild
        ? { background: 'linear-gradient(135deg, #ef4444 0%, #eab308 35%, #22c55e 68%, #3b82f6 100%)' }
        : { background: unoHex };
    const glyph = unoActionGlyph(card);
    const bottomLabel =
      card.unoNumber !== undefined
        ? card.unoNumber >= 2
          ? '可当扑克'
          : 'UNO数字'
        : card.name.replace('UNO', '') || 'UNO';
    return (
      <button
        type="button"
        disabled={dimmed}
        onClick={dimmed ? undefined : onClick}
        className={`card-v card-uno ${selected ? 'selected' : ''} ${unoReady ? 'uno-ready' : ''} ${dimmed ? 'card-dimmed' : ''} ${skillLit ? 'card-skill-lit' : ''}`}
        style={bgStyle}
        title={`${card.name} — ${card.description}`}
      >
        <span className="uno-corner tl">{glyph}</span>
        <span className="uno-oval">
          <strong className="uno-glyph" style={{ color: officeMode ? '#1e293b' : isWild ? '#111827' : unoHex }}>
            {glyph}
          </strong>
        </span>
        <span className="uno-bottom-tag">{bottomLabel}</span>
      </button>
    );
  }

  // 2. Pure Four-Player Dou Dizhu Poker Card / Joker — classic white playing card!
  if (card.category === 'poker' || card.category === 'joker') {
    const isBigJoker = card.rank === 15;
    const isSmallJoker = card.rank === 14;
    const suitClass = isBigJoker || isRedSuit ? 'pk-red' : isSmallJoker ? 'pk-dark' : 'pk-black';
    return (
      <button
        type="button"
        disabled={dimmed}
        onClick={dimmed ? undefined : onClick}
        className={`card-v card-poker ${suitClass} ${selected ? 'selected' : ''} ${unoReady ? 'uno-ready' : ''} ${dimmed ? 'card-dimmed' : ''} ${skillLit ? 'card-skill-lit' : ''}`}
        title={card.description}
      >
        <div className="pk-corner tl">
          <span className="pk-r">{isBigJoker ? '大' : isSmallJoker ? '小' : rankStr}</span>
          <span className="pk-s">{card.category === 'joker' ? '王' : suitChar}</span>
        </div>
        <div className="pk-center">
          {card.category === 'joker' ? (
            <svg viewBox="0 0 36 36" className="cv-svg">
              <path d="M6 25 L8 11 L14 18 L18 8 L22 18 L28 11 L30 25 Z" fill={isBigJoker ? '#dc2626' : '#334155'} />
              <rect x="7" y="26" width="22" height="3.5" rx="1.5" fill={isBigJoker ? '#b91c1c' : '#1e293b'} />
            </svg>
          ) : (
            <span className="pk-pip">{suitChar}</span>
          )}
        </div>
        <span className="pk-tag">{card.category === 'joker' ? '王牌' : '扑克'}</span>
      </button>
    );
  }

  // 3. Sanguosha Junzheng Card — warm parchment emblem card with crisp suit/rank + UNO color dot!
  return (
    <button
      type="button"
      disabled={dimmed}
      onClick={dimmed ? undefined : onClick}
      className={`card-v card-sgs cat-${card.category} ${selected ? 'selected' : ''} ${unoReady ? 'uno-ready' : ''} ${dimmed ? 'card-dimmed' : ''} ${skillLit ? 'card-skill-lit' : ''}`}
      title={`${card.name} — ${card.description}`}
    >
      <div className="sgs-top">
        <span className={`sgs-sr ${isRedSuit && !officeMode ? 'red-suit' : ''}`}>
          {suitChar}{rankStr}
        </span>
        <span className="sgs-uno-dot" style={{ background: officeMode ? '#64748b' : unoHex }} />
      </div>
      <div className="sgs-emblem">
        <SgsEmblem card={card} />
      </div>
      <div className="sgs-name">{card.name}</div>
      <span className="sgs-cat-tag">{CAT_LABEL[card.category] || '军争'}</span>
    </button>
  );
};

export const UnoMiniCard: React.FC<{ card: SgsCard; officeMode: boolean }> = ({ card, officeMode }) => {
  const unoHex = UNO_COLOR_HEX[card.unoColor];
  const isWild = card.unoColor === 'wild';
  if (card.category === 'uno') {
    const bg = officeMode
      ? '#e2e8f0'
      : isWild
        ? 'linear-gradient(135deg,#ef4444,#eab308,#22c55e,#3b82f6)'
        : unoHex;
    return (
      <span className="uno-mini-card is-uno" style={{ background: bg }}>
        <span className="uno-mini-oval" style={{ color: officeMode ? '#1e293b' : isWild ? '#111827' : unoHex }}>
          {unoActionGlyph(card)}
        </span>
        <span className="uno-mini-txt">{card.name.replace('UNO', '')}</span>
      </span>
    );
  }
  const isRed = card.suit === 'heart' || card.suit === 'diamond';
  return (
    <span className="uno-mini-card is-std" style={{ borderLeftColor: officeMode ? '#64748b' : unoHex }}>
      <span className={isRed && !officeMode ? 'red-suit' : ''}>
        {card.category === 'joker' ? card.name : `${suitSymbol(card.suit)}${rankLabel(card.rank)}`}
      </span>
      {card.category !== 'poker' && card.category !== 'joker' && (
        <strong className="uno-mini-txt">{card.name}</strong>
      )}
    </span>
  );
};
