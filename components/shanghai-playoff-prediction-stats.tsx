import { ShanghaiTeamMark } from "@/components/shanghai-prediction-shared";
import type { PlayoffPredictionStats, PredictionTeam } from "@/lib/shanghai-prediction-types";

export function ShanghaiPlayoffPredictionStats({ stats, teams, loading, error, onRetry }: {
  stats: PlayoffPredictionStats | null;
  teams: ReadonlyMap<string, PredictionTeam>;
  loading: boolean;
  error: string;
  onRetry: () => void;
}) {
  const sections = stats ? [
    { title: "冠军预测", items: stats.champion },
    { title: "总决赛入选率", items: stats.grandFinalists },
    { title: "最终四强入选率", items: stats.finalFour },
  ] : [];

  return <section className="sh-playoff-stats" aria-label="淘汰赛预测统计">
    <header><div><p>PREDICTION INSIGHTS</p><h3>预测统计</h3>{stats && <small className="sh-playoff-stats-count">{stats.participantCount} 份完整预测</small>}</div></header>
    {loading ? <p className="sh-playoff-stats-message" role="status">正在读取预测统计…</p>
      : error ? <div className="sh-playoff-stats-message" role="alert"><p>预测统计暂时无法读取</p><button type="button" onClick={onRetry}>重试</button></div>
        : !stats?.participantCount ? <p className="sh-playoff-stats-message">还没有完整预测数据<br /><small>完成并保存预测后，大家的选择趋势会显示在这里。</small></p>
          : <div className="sh-playoff-stats-body">
            {sections.map((section) => <section key={section.title} className="sh-playoff-stats-stage">
              <h4>{section.title}</h4>
              <ol>{section.items.map((item, index) => {
                const team = teams.get(item.teamId);
                const percentage = Math.round(item.count / stats.participantCount * 100);
                return <li key={item.teamId} className={item.count === 0 ? "is-zero" : index === 0 ? "is-leading" : undefined}>
                  <span className="sh-playoff-stats-orb">{team ? <ShanghaiTeamMark team={team} size={item.count === 0 ? 22 : 28} /> : item.teamId}</span>
                  <div className="sh-playoff-stats-team">
                    <div><strong>{team?.shortName ?? item.teamId}</strong><span><b>{percentage}%</b><small>· {item.count} 人</small></span></div>
                    <span className="sh-playoff-stats-bar" aria-label={`${team?.shortName ?? item.teamId} ${percentage}%，${item.count} 人`}><i style={{ width: `${percentage}%` }} /></span>
                  </div>
                </li>;
              })}</ol>
            </section>)}
            <small className="sh-playoff-stats-note">基于已保存预测统计 · 各队入选率独立计算</small>
          </div>}
  </section>;
}
