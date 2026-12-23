import React from 'react';

interface Props {
  onDismiss: () => void;
}

const ROWS = [
  { id: 'PRJ-2041', name: '核心网关高可用切换', owner: '林致远', stage: '联调验收', progress: 86, status: '正常', eta: '2026-12-28' },
  { id: 'PRJ-2044', name: '结算对账批处理优化', owner: '陈思明', stage: '灰度发布', progress: 92, status: '正常', eta: '2026-12-26' },
  { id: 'PRJ-2049', name: '多端配置中心迁移', owner: '王嘉禾', stage: '风险评审', progress: 64, status: '关注', eta: '2027-01-06' },
  { id: 'PRJ-2052', name: '权限矩阵审计日志归档', owner: '赵若琳', stage: '开发测试', progress: 78, status: '正常', eta: '2026-12-30' },
  { id: 'PRJ-2055', name: 'Q4 指标看板性能压测', owner: '周文浩', stage: '压测复盘', progress: 81, status: '正常', eta: '2026-12-29' },
  { id: 'PRJ-2060', name: '灾备演练脚本标准化', owner: '许晴', stage: '方案定稿', progress: 55, status: '待排期', eta: '2027-01-12' },
];

export const BossKeyOverlay: React.FC<Props> = ({ onDismiss }) => {
  return (
    <div className="boss-overlay" role="dialog" aria-label="Q4研发项目进度看板">
      <div className="boss-header">
        <div className="boss-brand">
          <span className="boss-logo">OA</span>
          <div>
            <div className="boss-title">2026 Q4 研发项目进度与资源调度看板</div>
            <div className="boss-sub">数据更新时间：2026-12-23 14:30 · 部门内部协作视图</div>
          </div>
        </div>
        <div className="boss-tabs">
          <span className="boss-tab active">总览</span>
          <span className="boss-tab">里程碑</span>
          <span className="boss-tab">工时分布</span>
          <span className="boss-tab">风险台账</span>
        </div>
      </div>

      <div className="boss-body">
        <div className="boss-kpis">
          <div className="boss-kpi">
            <div className="kpi-label">在研重点专项</div>
            <div className="kpi-value">18</div>
            <div className="kpi-note">环比上周 +2</div>
          </div>
          <div className="boss-kpi">
            <div className="kpi-label">整体里程碑达成率</div>
            <div className="kpi-value">84.2%</div>
            <div className="kpi-note">目标基线 82.0%</div>
          </div>
          <div className="boss-kpi">
            <div className="kpi-label">本周待关闭风险项</div>
            <div className="kpi-value">3</div>
            <div className="kpi-note">P2: 1 · P3: 2</div>
          </div>
          <div className="boss-kpi">
            <div className="kpi-label">资源负载均衡度</div>
            <div className="kpi-value">0.91</div>
            <div className="kpi-note">区间正常</div>
          </div>
        </div>

        <div className="boss-card">
          <div className="boss-card-title">重点专项跟踪清单</div>
          <table className="boss-table">
            <thead>
              <tr>
                <th>编号</th>
                <th>专项名称</th>
                <th>负责人</th>
                <th>当前阶段</th>
                <th>完成进度</th>
                <th>状态</th>
                <th>预计完成</th>
              </tr>
            </thead>
            <tbody>
              {ROWS.map((r) => (
                <tr key={r.id}>
                  <td className="mono">{r.id}</td>
                  <td>{r.name}</td>
                  <td>{r.owner}</td>
                  <td>{r.stage}</td>
                  <td>
                    <div className="boss-bar-wrap">
                      <div className="boss-bar" style={{ width: `${r.progress}%` }} />
                    </div>
                    <span className="mono small">{r.progress}%</span>
                  </td>
                  <td>
                    <span className={`boss-status ${r.status === '关注' ? 'warn' : r.status === '待排期' ? 'muted' : 'ok'}`}>
                      {r.status}
                    </span>
                  </td>
                  <td className="mono">{r.eta}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="boss-notes">
          <div className="boss-card">
            <div className="boss-card-title">会议纪要摘要</div>
            <ul>
              <li>周五 16:00 前完成核心网关回滚演练脚本复核，由林致远牵头输出验证记录。</li>
              <li>结算对账批处理在预发环境耗时下降 37%，待观察连续 3 日峰值表现。</li>
              <li>多端配置中心涉及历史兼容字段，下周二组织跨团队评审会确认灰度名单。</li>
            </ul>
          </div>
        </div>
      </div>

      <button className="boss-return-btn" onClick={onDismiss} title="恢复视图 (F2 / Esc)">
        视图同步中 · F2
      </button>
    </div>
  );
};
