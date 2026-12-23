import React from 'react';

interface Props {
  onClose: () => void;
}

export const RulesModal: React.FC<Props> = ({ onClose }) => {
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h2>五合一终极牌桌（双人 vs AI 版）— 规则速查</h2>
          <button className="btn btn-sm" onClick={onClose}>关闭</button>
        </div>
        <div className="modal-body rules-grid">
          <section>
            <h3>1. 无血量纯棋战（经典双人军棋 12×5 = 60 节点）</h3>
            <ul>
              <li>南军(你) 对决 北军(AI)，每人 25 枚标准军棋，前线含 <strong>3 条铁路/公路通道</strong>与 <strong>2 处山界</strong>（山界不可直穿）。</li>
              <li><strong>军旗濒死求桃</strong>：军旗即将被扛走或被导弹击中时，本人可弹窗用 <strong>【桃】/【酒】/ 叠层</strong> 自救并<strong>反杀扛旗敌子</strong>（或拦截导弹）！</li>
              <li><strong>玩家自选弃牌</strong>：回合结束超过武将手牌上限（3/4 张）时，由你亲自点选手牌弃置，<strong>绝不随机替你弃牌</strong>。</li>
              <li><strong>军棋移动必须出【杀】才能吃子！</strong>未出【杀】、或被敌方【闪】/防具/空城挡住则无法吃子，<strong>棋子必须退回敌方前一格子</strong>。<strong>每回合限 1 杀 1 酒</strong>（<strong>张飞【咆哮】/诸葛连弩</strong>无限【杀】，且<strong>本回合有多少张可用【杀】就能移动多少次棋子</strong>；【酒】/【古锭刀】对空手牌/进攻马/防御马统一仅对<strong>师长以下棋子等级 ±1</strong>）。</li>
              <li><strong>军棋联动奖励</strong>：工兵/飞机步兵<strong>排雷</strong>立即摸 2 张主牌；斩杀敌方<strong>司令/军长</strong>获 +1 额外基本牌；<strong>行营与本方后两排</strong>严格免疫所有锦囊伤害（麻将导弹与斗地主炸弹空袭不受限）。</li>
              <li><strong>装备联动</strong>：<strong>进攻马(+1级)/防御马(-1级)</strong>仅对<strong>师长以下棋子</strong>生效；<strong>青龙偃月刀</strong>出杀被【闪】或【八卦阵】抵消退回时，返还【杀】次数并获 +1 军棋追击移动；<strong>寒冰剑</strong>击杀敌子可弃敌 1 张主牌。</li>
              <li><strong>手牌上限按武将原版体力上限决定</strong>（3 张或 4 张，白板统帅 4 张）。</li>
              <li><strong>完整回合节奏</strong>：判定 → 摸牌(4主牌+1麻将) → 出牌(军棋+三国杀/斗地主/UNO) → 弃牌(按武将上限，吕蒙【克己】可跳过) → <strong>回合结束阶段(必打 1 张麻将，任何技能不可跳过！)</strong> → 下回合。</li>
              <li>回合顺序严格按座位方向进行（<strong>仅 UNO 反转 / 跳过 改变顺序</strong>）；麻将吃/碰/杠/胡<strong>绝不打乱回合顺序</strong>。</li>
            </ul>
          </section>

          <section>
            <h3>2. 主牌堆（376 张混洗融合牌）</h3>
            <ul>
              <li><strong>160 张三国杀军争篇</strong>（含火杀、雷杀、酒、铁索连环、火攻、兵粮寸断、藤甲、白银狮子、古锭刀、朱雀羽扇等）。</li>
              <li><strong>108 张四人斗地主扑克</strong>（2 副完整扑克：104 张花色牌 + 2 小王 + 2 大王，可与三国杀牌混搭出牌型）。</li>
              <li><strong>108 张标准 UNO 牌</strong>（76 张数字牌 0–9 + 32 张功能牌）；其中 <strong>UNO 2–9 可作扑克牌混搭打斗地主牌型</strong>（0、1 仅限按 UNO 出牌）。</li>
              <li><strong>三者洗在一起，每回合从中摸 4 张主牌，不限制每回合出牌量！</strong></li>
            </ul>
          </section>

          <section>
            <h3>3. 四人斗地主 & 跟牌惩罚</h3>
            <ul>
              <li><strong>飞机</strong>（含带单/带对）：全体步兵获得 <strong>空降工兵 BUFF（2回合）</strong>，铁路任意拐弯 + 可排雷！</li>
              <li><strong>炸弹/王炸</strong>：倍率 ×2，并立即获得 1~2 发炸弹空袭摧毁敌方棋子！</li>
              <li><strong>顺子/连对</strong>：接龙胜出后本回合 +1 次军棋移动。</li>
              <li><strong>连对</strong>：连揭敌方 2 枚暗棋；<strong>炸弹(6炸+)</strong>：2 发空袭；<strong>王炸</strong>：清空己方判定区所有延时锦囊。</li>
              <li><strong>无人能接的奖励</strong>：默认<strong>同时给予 +1 额外军棋移动 与 +1 斗地主叠层</strong>（跨回合叠加，每层可自由当作 ⚔杀 / 🛡闪 / 🍶酒 / 🍑桃 / 🀄麻将摸切；<strong>严禁远程【杀】狙杀</strong>）。</li>
            </ul>
          </section>

          <section>
            <h3>4. 四川血流麻将（108 张）</h3>
            <ul>
              <li>开局选定一门<strong>定缺</strong>（手牌与副露含定缺不能胡）。</li>
              <li><strong>每回合必须打出一张麻将牌（吕蒙【克己】也必须打！）</strong>。</li>
              <li>采用<strong>血流成河</strong>规则：胡牌后不退场，可反复自摸/点炮胡牌。</li>
              <li><strong>每次胡牌发射导弹</strong>：普通胡（1~2 番）发射 <strong>1 枚</strong>；大番胡（≥4 番）升级为 <strong>双发导弹</strong>！</li>
              <li><strong>碰与杠规则</strong>（四川血流无吃牌）：<strong>碰</strong>完后先打 1 张手牌（可被其他家胡/碰/杠）；<strong>明杠 / 暗杠 / 补杠</strong>均补摸 <strong>1 张麻将</strong>（支持<strong>杠上开花 ×2番</strong>！）并额外摸 <strong>2 张主牌</strong>，绝不打乱回合顺序。</li>
            </ul>
          </section>

          <section>
            <h3>5. UNO 规则融合</h3>
            <ul>
              <li>花色映射：<strong>♥ 红、♦ 黄、♣ 绿、♠ 蓝、王=万能</strong>。</li>
              <li><strong>双人 UNO 反转</strong>：按 UNO 牌打出时，<code>反转</code> 等效于 <code>跳过</code>（可被【无懈可击】抵消）；反制单体锦囊时效果不变。</li>
              <li><strong>上次 UNO 牌指示卡</strong>：实时显示上一张 UNO 出牌面、当前颜色与出牌方。</li>
              <li>同色/同点数/同功能牌可连续按 UNO 打出；<code>反转</code>翻转行动方向，<code>跳过</code>跳过下家，<code>+2/+4</code><strong>立即为自己加摸 2/4 张主牌！</strong></li>
              <li><strong>UNO 颜色顺风增益【杀】</strong>：当前色红→红桃【杀】变火杀；蓝→黑桃【杀】变雷杀；黄→方块【杀】破防；绿→梅花【杀】命中摸 1 张主牌。</li>
              <li><strong>【无懈可击】</strong>已正式实装：可抵消敌方任意锦囊（含群体锦囊）以及 <strong>UNO 跳过</strong>！</li>
              <li>剩 1 张主牌请点<strong>“喊 UNO!”</strong>，<strong>每喊一次 UNO 获得 +1 UNO 叠层</strong>（可自由当作 <strong>🍑桃复活棋子</strong> 或 <strong>🍶酒师长以下+1级</strong>），否则可被抓包罚摸 2 张；<strong>所有复活渠道均支持玩家自选要复活哪一枚阵亡棋子</strong>；打空主牌触发<strong>UNO 清手爆破</strong>（不自动摸 4 张，避免无限摸牌且方便诸葛亮【空城】）！</li>
            </ul>
          </section>

          <section>
            <h3>6. 上班静音模式 & 快捷键</h3>
            <ul>
              <li><strong>🔇 上班静音（Alt+M）</strong>：完全静音 + 浅色报表皮肤 + 关闭闪烁动画 + 伪装浏览器标题。</li>
              <li><strong>📊 老板键（F2 或 Alt+B）</strong>：一键切换为 Q4 研发进度看板并暂停 AI，再按 F2/Esc 恢复。</li>
            </ul>
          </section>
        </div>
      </div>
    </div>
  );
};
