import React, { useMemo, useState } from 'react';
import {
  FormationStyle,
  GameConfig,
  GeneralId,
  PIECE_META,
  PieceKind,
} from '../engine/types';
import {
  campLocalToGlobal,
  generatePresetFormation,
  nodeId,
  validateCampFormation,
} from '../engine/boardTopology';
import { GENERALS, PLAYABLE_GENERAL_IDS } from '../engine/generals';
import { GeneralPortrait } from './GeneralPortrait';

interface Props {
  officeMode: boolean;
  onToggleOfficeMode: () => void;
  onStart: (config: GameConfig) => void;
}

const isCampLocal = (lr: number, lc: number) =>
  (lr === 1 && (lc === 1 || lc === 3)) ||
  (lr === 2 && lc === 2) ||
  (lr === 3 && (lc === 1 || lc === 3));

export const SetupScreen: React.FC<Props> = ({ officeMode, onToggleOfficeMode, onStart }) => {
  const [enableGenerals, setEnableGenerals] = useState(true);
  const [playerGeneral, setPlayerGeneral] = useState<GeneralId>('zhangfei');
  const [seedCounter, setSeedCounter] = useState(1);
  const [formation, setFormation] = useState<Record<string, PieceKind>>(() =>
    generatePresetFormation(0, 'balanced', 2026)
  );
  const [selectedCell, setSelectedCell] = useState<string | null>(null);

  const validation = useMemo(() => validateCampFormation(0, formation), [formation]);

  const applyPreset = (style: FormationStyle) => {
    const nextSeed = 2026 + seedCounter * 137;
    setSeedCounter((v) => v + 1);
    setFormation(generatePresetFormation(0, style, nextSeed));
    setSelectedCell(null);
  };

  const handleCellClick = (lr: number, lc: number) => {
    if (isCampLocal(lr, lc)) return;
    const id = nodeId(...campLocalToGlobal(0, lr, lc));
    if (!selectedCell) {
      if (formation[id]) setSelectedCell(id);
      return;
    }
    if (selectedCell === id) {
      setSelectedCell(null);
      return;
    }
    const next = { ...formation };
    const a = next[selectedCell];
    const b = next[id];
    if (b) {
      next[selectedCell] = b;
      next[id] = a;
    } else {
      next[id] = a;
      delete next[selectedCell];
    }
    setFormation(next);
    setSelectedCell(null);
  };

  return (
    <div className="setup-screen">
      <div className="setup-card">
        <header className="setup-header">
          <div>
            <h1>{officeMode ? '双节点协作工作台' : '五合一终极牌桌 · 双人 vs AI'}</h1>
            <p className="setup-sub">
              {officeMode
                ? '双节点对弈 · 376 项混洗主资源 · 108 项流转单元'
                : '经典双人军棋(12×5) × 三国杀军争(160) × 斗地主扑克(108) × 四川血流麻将(108) × 标准UNO(108)'}
            </p>
          </div>
          <label className="office-toggle-pill">
            <input type="checkbox" checked={officeMode} onChange={onToggleOfficeMode} />
            <span>🔇 上班静音模式（低调皮肤 + 零声音）</span>
          </label>
        </header>

        <div className="setup-grid">
          {/* Left: Formation editor */}
          <div className="setup-panel">
            <div className="panel-title-row">
              <h3>南军军棋布阵（点击两格互换）</h3>
              <span className={`valid-pill ${validation.valid ? 'ok' : 'err'}`}>
                {validation.valid ? '✓ 阵型合法' : `✗ ${validation.errors[0]}`}
              </span>
            </div>
            <div className="preset-row">
              <button className="btn btn-sm" onClick={() => applyPreset('balanced')}>经典均衡阵</button>
              <button className="btn btn-sm" onClick={() => applyPreset('aggressive')}>重兵强攻阵</button>
              <button className="btn btn-sm" onClick={() => applyPreset('defensive')}>铁桶防守阵</button>
              <button className="btn btn-sm" onClick={() => applyPreset('random')}>随机合法阵</button>
            </div>
            <div className="formation-grid">
              {Array.from({ length: 6 }, (_, lr) =>
                Array.from({ length: 5 }, (_, lc) => {
                  const id = nodeId(...campLocalToGlobal(0, lr, lc));
                  const camp = isCampLocal(lr, lc);
                  const hq = lr === 5 && (lc === 1 || lc === 3);
                  const kind = formation[id];
                  const isSel = selectedCell === id;
                  return (
                    <button
                      key={`${lr}-${lc}`}
                      disabled={camp}
                      onClick={() => handleCellClick(lr, lc)}
                      className={`fm-cell ${camp ? 'camp' : ''} ${hq ? 'hq' : ''} ${isSel ? 'sel' : ''} ${kind ? `kind-${kind}` : ''}`}
                      title={camp ? '行营（不可布子）' : hq ? '大本营' : `第${lr + 1}排第${lc + 1}列`}
                    >
                      {camp ? '行营' : kind ? PIECE_META[kind].label : hq ? '大本营' : '空'}
                    </button>
                  );
                })
              )}
            </div>
            <p className="hint-text">军旗须在大本营 · 地雷须在后两排 · 炸弹不可放第一排 · 行营留空</p>

            <div className="dingque-box">
              <span className="dq-label">🀄 四川血流麻将定缺将在开局发牌后弹窗选择（看清手牌再定缺）</span>
            </div>
          </div>

          {/* Right: General extension */}
          <div className="setup-panel">
            <div className="panel-title-row">
              <h3>可选规则：三国杀标准包武将</h3>
              <label className="switch-label">
                <input
                  type="checkbox"
                  checked={enableGenerals}
                  onChange={(e) => setEnableGenerals(e.target.checked)}
                />
                <span>{enableGenerals ? '已启用' : '关闭（全员白板统帅）'}</span>
              </label>
            </div>

            {enableGenerals ? (
              <div className="general-grid">
                {PLAYABLE_GENERAL_IDS.map((gid) => {
                  const g = GENERALS[gid];
                  const active = playerGeneral === gid;
                  return (
                    <button
                      key={gid}
                      onClick={() => setPlayerGeneral(gid)}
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
                <p>当前未启用武将扩展，双方均为【白板统帅】，专注于纯粹的双人军棋 × 军争卡牌 × 斗地主 × 血流麻将 × UNO 对决。</p>
              </div>
            )}

            <div className="setup-footer">
              <div className="quick-rules">
                <span>• 开局流程：物理蓄力掷骰定先手 → 限时 20 秒选将（5选1）→ 限时 15 秒看牌定缺</span>
                <span>• 初始发 8 张主牌，每回合摸 4 张 · 主牌上限按武将原版体力上限(3/4)</span>
                <span>• 无血量纯棋战 · 锦囊全面联动军棋营外棋子 · 回合结束必打 1 张麻将</span>
              </div>
              <button
                className="btn btn-primary btn-lg"
                disabled={!validation.valid}
                onClick={() =>
                  onStart({
                    enableGenerals,
                    playerGeneral,
                    southFormation: formation,
                  })
                }
              >
                开始双人对决 (VS AI)
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
