import React from 'react';
import { GeneralId } from '../engine/types';
import { GENERALS } from '../engine/generals';

interface Props {
  generalId: GeneralId;
  size?: 'sm' | 'md' | 'lg';
  officeMode?: boolean;
}

const KINGDOM_BG: Record<string, [string, string, string]> = {
  '魏': ['#1e3a5f', '#0f1f36', '#60a5fa'],
  '蜀': ['#6b1f1b', '#3a0e0c', '#f87171'],
  '吴': ['#1c4d3a', '#0c271d', '#34d399'],
  '群': ['#443a2e', '#241e17', '#d8b263'],
};

function PortraitArt({ id }: { id: GeneralId }) {
  switch (id) {
    case 'caocao': // 曹操：帝王冕冠 + 倚天剑
      return (
        <g>
          <path d="M18 62 C18 46, 54 46, 54 62 Z" fill="#1e293b" stroke="#d8b263" strokeWidth="1.5" />
          <circle cx="36" cy="34" r="11" fill="#f1cfa8" />
          <path d="M23 27 H49 L46 18 H26 Z" fill="#111827" stroke="#d8b263" strokeWidth="1.4" />
          <rect x="20" y="21" width="32" height="3" fill="#d8b263" />
          <line x1="23" y1="24" x2="23" y2="30" stroke="#fde68a" strokeWidth="1.1" />
          <line x1="49" y1="24" x2="49" y2="30" stroke="#fde68a" strokeWidth="1.1" />
          <path d="M30 41 Q36 46 42 41" fill="#1f2937" />
          <line x1="54" y1="16" x2="48" y2="56" stroke="#e2e8f0" strokeWidth="2.5" strokeLinecap="round" />
          <line x1="47" y1="45" x2="55" y2="46" stroke="#d8b263" strokeWidth="2.5" />
        </g>
      );
    case 'simayi': // 司马懿：暗紫兜帽 + 鬼谋羽扇
      return (
        <g>
          <path d="M18 62 C20 44, 52 44, 54 62 Z" fill="#312e81" stroke="#a5b4fc" strokeWidth="1.3" />
          <circle cx="36" cy="34" r="10.5" fill="#e9cdb0" />
          <path d="M22 33 Q36 10 50 33 L46 21 H26 Z" fill="#1e1b4b" stroke="#818cf8" strokeWidth="1.3" />
          <path d="M32 39 L36 47 L40 39" fill="#1e293b" />
          <path d="M51 35 Q60 22 57 12 Q47 18 46 31 Z" fill="#6366f1" stroke="#c7d2fe" strokeWidth="1" />
        </g>
      );
    case 'guojia': // 郭嘉：儒士发髻 + 雪白披风
      return (
        <g>
          <path d="M16 62 C18 43, 54 43, 56 62 Z" fill="#e0f2fe" stroke="#60a5fa" strokeWidth="1.4" />
          <circle cx="36" cy="34" r="10.5" fill="#f6dcc3" />
          <path d="M25 30 Q36 16 47 30 Q43 22 36 22 Q29 22 25 30 Z" fill="#1e293b" />
          <rect x="33" y="14" width="6" height="8" rx="3" fill="#1e293b" stroke="#93c5fd" strokeWidth="1" />
          <circle cx="36" cy="18" r="2" fill="#38bdf8" />
        </g>
      );
    case 'zhangliao': // 张辽：铁盔红缨 + 钩镰刀
      return (
        <g>
          <path d="M16 62 C18 45, 54 45, 56 62 Z" fill="#334155" stroke="#94a3b8" strokeWidth="1.5" />
          <circle cx="36" cy="35" r="10.5" fill="#ecc49d" />
          <path d="M24 31 Q36 15 48 31 Z" fill="#475569" stroke="#cbd5e1" strokeWidth="1.2" />
          <path d="M36 12 Q45 14 42 22 Q37 18 36 12 Z" fill="#ef4444" />
          <line x1="55" y1="10" x2="51" y2="60" stroke="#94a3b8" strokeWidth="2.4" />
          <path d="M55 12 Q64 16 58 26 L53 20 Z" fill="#e2e8f0" />
        </g>
      );
    case 'liubei': // 刘备：仁德冠帽 + 双股剑
      return (
        <g>
          <path d="M17 62 C19 45, 53 45, 55 62 Z" fill="#7f1d1d" stroke="#d8b263" strokeWidth="1.5" />
          <circle cx="36" cy="34" r="11" fill="#f3d2b3" />
          <path d="M25 27 H47 L44 17 H28 Z" fill="#166534" stroke="#d8b263" strokeWidth="1.3" />
          <circle cx="36" cy="22" r="2.2" fill="#fde047" />
          <line x1="16" y1="20" x2="25" y2="54" stroke="#cbd5e1" strokeWidth="2" />
          <line x1="56" y1="20" x2="47" y2="54" stroke="#cbd5e1" strokeWidth="2" />
        </g>
      );
    case 'guanyu': // 关羽：绿巾赤面 + 长髯 + 青龙刀
      return (
        <g>
          <path d="M16 62 C18 45, 54 45, 56 62 Z" fill="#15803d" stroke="#d8b263" strokeWidth="1.5" />
          <circle cx="36" cy="33" r="10.5" fill="#dc5a47" />
          <path d="M24 28 Q36 14 48 28 L49 23 H23 Z" fill="#16a34a" stroke="#fde047" strokeWidth="1" />
          <path d="M30 40 Q36 60 42 40 Z" fill="#111827" />
          <line x1="54" y1="8" x2="50" y2="62" stroke="#78350f" strokeWidth="2.6" />
          <path d="M54 9 Q65 18 53 28 Z" fill="#94a3b8" stroke="#f8fafc" strokeWidth="1" />
        </g>
      );
    case 'zhangfei': // 张飞：豹头环眼 + 络腮胡 + 丈八蛇矛
      return (
        <g>
          <path d="M15 62 C17 44, 55 44, 57 62 Z" fill="#27272a" stroke="#f87171" strokeWidth="1.5" />
          <circle cx="36" cy="33" r="11.5" fill="#d9a882" />
          <circle cx="32" cy="31" r="2.2" fill="#111827" />
          <circle cx="40" cy="31" r="2.2" fill="#111827" />
          <path d="M24 35 Q28 52 36 53 Q44 52 48 35 Q42 42 36 40 Q30 42 24 35 Z" fill="#09090b" />
          <path d="M55 8 C59 13, 52 17, 56 23 L52 60" stroke="#e2e8f0" strokeWidth="2.6" fill="none" strokeLinecap="round" />
        </g>
      );
    case 'zhugeliang': // 诸葛亮：纶巾 + 白鹤羽扇
      return (
        <g>
          <path d="M18 62 C20 44, 52 44, 54 62 Z" fill="#f8fafc" stroke="#94a3b8" strokeWidth="1.4" />
          <circle cx="36" cy="34" r="10" fill="#f4d7bb" />
          <path d="M24 27 Q36 13 48 27 L46 21 H26 Z" fill="#334155" stroke="#d8b263" strokeWidth="1.2" />
          <rect x="33" y="13" width="6" height="9" rx="2" fill="#1e293b" />
          <path d="M50 42 Q63 29 58 14 Q45 22 45 38 Z" fill="#ffffff" stroke="#cbd5e1" strokeWidth="1.3" />
        </g>
      );
    case 'zhaoyun': // 赵云：银盔亮甲 + 龙胆银枪
      return (
        <g>
          <path d="M16 62 C18 45, 54 45, 56 62 Z" fill="#e2e8f0" stroke="#64748b" strokeWidth="1.4" />
          <circle cx="36" cy="34" r="10.5" fill="#f3d4b7" />
          <path d="M24 30 Q36 13 48 30 Z" fill="#f1f5f9" stroke="#94a3b8" strokeWidth="1.3" />
          <path d="M35 12 Q47 16 44 26 Q38 19 35 12 Z" fill="#38bdf8" />
          <line x1="56" y1="9" x2="48" y2="62" stroke="#cbd5e1" strokeWidth="2.2" />
          <polygon points="56,6 52,16 59,17" fill="#ffffff" stroke="#38bdf8" strokeWidth="1" />
        </g>
      );
    case 'lumeng': // 吕蒙：赤甲白衣 + 大刀
      return (
        <g>
          <path d="M16 62 C18 44, 54 44, 56 62 Z" fill="#991b1b" stroke="#f8fafc" strokeWidth="1.8" />
          <circle cx="36" cy="34" r="10.5" fill="#edd0b2" />
          <path d="M25 29 Q36 16 47 29 Z" fill="#166534" stroke="#d8b263" strokeWidth="1.3" />
          <rect x="24" y="27" width="24" height="3.5" fill="#d8b263" />
        </g>
      );
    case 'huangyueying': // 黄月英：钗环发髻 + 木牛机关
      return (
        <g>
          <path d="M18 62 C20 45, 52 45, 54 62 Z" fill="#be185d" stroke="#fde68a" strokeWidth="1.4" />
          <circle cx="36" cy="34" r="10" fill="#fae1cc" />
          <path d="M24 33 Q24 17 36 17 Q48 17 48 33 Q42 23 36 23 Q30 23 24 33 Z" fill="#18181b" />
          <circle cx="29" cy="19" r="3.2" fill="#facc15" />
          <line x1="25" y1="18" x2="47" y2="23" stroke="#d8b263" strokeWidth="1.8" />
        </g>
      );
    case 'sunquan': // 孙权：紫髯碧眼 + 锦绣龙袍
      return (
        <g>
          <path d="M16 62 C18 45, 54 45, 56 62 Z" fill="#065f46" stroke="#fbbf24" strokeWidth="1.6" />
          <circle cx="36" cy="34" r="10.8" fill="#f0d0b0" />
          <circle cx="32" cy="32" r="1.6" fill="#059669" />
          <circle cx="40" cy="32" r="1.6" fill="#059669" />
          <path d="M25 27 H47 L43 16 H29 Z" fill="#92400e" stroke="#fbbf24" strokeWidth="1.3" />
          <path d="M31 40 Q36 48 41 40" fill="#7e22ce" />
        </g>
      );
    default: // 白板统帅
      return (
        <g>
          <path d="M18 62 C20 45, 52 45, 54 62 Z" fill="#57534e" stroke="#d8b263" strokeWidth="1.5" />
          <circle cx="36" cy="34" r="10.5" fill="#e7c6a5" />
          <path d="M25 29 Q36 15 47 29 Z" fill="#44403c" stroke="#d8b263" strokeWidth="1.2" />
        </g>
      );
  }
}

export const GeneralPortrait: React.FC<Props> = ({
  generalId,
  size = 'md',
  officeMode = false,
}) => {
  const def = GENERALS[generalId];
  const [c1, c2, accent] = KINGDOM_BG[def.kingdom] || KINGDOM_BG['群'];

  if (officeMode) {
    return (
      <div className={`gen-portrait gp-${size} is-office`} title={`${def.name} · ${def.summary}`}>
        <span>{def.name.slice(0, 2)}</span>
      </div>
    );
  }

  return (
    <div className={`gen-portrait gp-${size}`} style={{ borderColor: accent }} title={`${def.name}：${def.summary}`}>
      <svg viewBox="0 0 72 64" className="gp-svg">
        <defs>
          <linearGradient id={`bg_${generalId}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={c1} />
            <stop offset="100%" stopColor={c2} />
          </linearGradient>
        </defs>
        <rect x="0" y="0" width="72" height="64" fill={`url(#bg_${generalId})`} />
        <circle cx="36" cy="30" r="24" fill="rgba(255,248,220,0.08)" />
        <PortraitArt id={generalId} />
        {/* Corner kingdom seal */}
        <rect x="3" y="3" width="16" height="16" rx="3" fill={accent} fillOpacity="0.92" />
        <text x="11" y="15" textAnchor="middle" fontSize="11" fontWeight="900" fill="#1c1917">
          {def.kingdom}
        </text>
      </svg>
    </div>
  );
};
