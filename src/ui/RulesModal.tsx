import React from 'react';

interface Props {
  onClose: () => void;
}

export const RulesModal: React.FC<Props> = ({ onClose }) => {
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h2>五合一终极牌桌（2人极速版）— 规则速查</h2>
          <button className="btn btn-sm" onClick={onClose}>关闭</button>
        </div>
        <div className="modal-body rules-grid">
          <section>
            <h3>1. 1v1 双人军棋（60 节点）</h3>
            <ul>
              <li>南军与北军正面交锋，2 处【山界】与 3 条开放战线；每人 25 枚标准军棋，<strong>无血量纯棋战</strong>。</li>
              <li><strong>每回合 1 次基础移动 + 1 次免费【杀】</strong>：免费【杀】攻击后消耗本回合移动力，不赠送额外走子；被【闪】/防具挡掉则退回前一格。</li>
              <li><strong>张飞【咆哮】/诸葛连弩</strong>：基础走空位仍限 1 次；额外打出【杀】牌可获得 <strong>仅限进攻吃子</strong> 的追击移动。</li>
              <li><strong>延时锦囊 &amp; 八卦阵判定 + 司马懿【鬼才】</strong>：明确翻牌判定动画，司马懿可用 <strong>三国杀牌或扑克牌</strong> 改判！</li>
              <li><strong>张辽【突袭】（摸牌阶段）</strong>：少摸 1 张牌，从对手处抽取 1 张主牌。</li>
              <li><strong>棋子复活（自选位置）</strong>：先选阵亡棋子，再在<strong>本方棋盘范围内点击任意空位（含行营）</strong>放置；若本方棋盘位置已全部占满则无法复活。</li>
              <li><strong>手牌上限 = 武将体力上限 + UNO叠层</strong>（每喊 1 次 UNO，上限 +1，且可当桃/酒使用）。</li>
            </ul>
          </section>
          <section>
            <h3>2. 极速麻将（72 张，无定缺！）</h3>
            <ul>
              <li>仅保留 <strong>万 + 条（共 72 张，无筒子、无需定缺）</strong>，起手 <strong>10 张牌</strong>，11 张即可胡牌（3 副面子 + 1 对将）！</li>
              <li>节奏大幅加快，仍采用血流规则与回合结束必打 1 张麻将，胡牌发射 1~2 枚导弹。</li>
            </ul>
          </section>
          <section>
            <h3>3. 房间大厅 &amp; 1v1 联机</h3>
            <ul>
              <li>支持 <strong>1人 vs 1AI</strong> 单人挑战，或进入 <strong>「🌐 房间大厅 &amp; 建房」</strong> 创建公开/私密房邀请 1 位好友 <strong>2人联机 1v1</strong>！</li>
              <li>掉线时房主可一键点击 <strong>「🤖 AI 接管」</strong> 顺畅续玩。</li>
            </ul>
          </section>
          <section>
            <h3>4. 上班静音模式 &amp; 快捷键</h3>
            <ul>
              <li><strong>🔇 上班静音（Alt+M）</strong>：完全静音 + 浅色皮肤 + 关闭美术动效。</li>
              <li><strong>📊 老板键（F2 或 Alt+B）</strong>：一键伪装看板并暂停 AI。</li>
            </ul>
          </section>
        </div>
      </div>
    </div>
  );
};
