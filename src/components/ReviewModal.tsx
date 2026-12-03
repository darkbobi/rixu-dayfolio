import { useEffect, useState } from 'react';
import {
  ReviewSettingsSchema,
  reviewLabels,
  type ReviewKind,
  type ReviewRecord,
  type ReviewSettings,
} from '@/domain/agent/reviews';
import { Icon } from './Icons';
import { PanelEmpty } from './PanelEmpty';
import { FormattedText } from './FormattedText';
import { useUnsavedChanges } from './useUnsavedChanges';
import type { TaskCard } from '@/domain/schemas';
import {
  testWebhook,
  listReviews,
  generateReview,
  deleteReview,
  getReviewSettings,
  saveReviewSettings,
} from '@/lib/reviewsClient';
import { AgentProposals, ProposalReceipt, type ApplyProposals, type ApplyResult } from './AgentProposals';

interface Props {
  account: string | null;
  online: boolean;
  personal: boolean;
  cards: readonly TaskCard[];
  onApply: ApplyProposals;
  onDirtyChange(dirty: boolean): void;
  undoneRounds: ReadonlySet<string>;
  receipts: Readonly<Record<string, ApplyResult>>;
  remember(key: string, result: ApplyResult): void;
}

export function ReviewModal({
  account,
  online,
  personal,
  cards,
  onApply,
  onDirtyChange,
  receipts,
  undoneRounds,
  remember,
}: Props) {
  const [list, setList] = useState<ReviewRecord[]>([]);
  const [selected, setSelected] = useState('');
  const [savedPrefs, setSavedPrefs] = useState<ReviewSettings | null>(null);
  const [edits, setPrefs] = useState<ReviewSettings | null>(null);
  const prefs = edits ?? savedPrefs;
  useUnsavedChanges(JSON.stringify(prefs) !== JSON.stringify(savedPrefs), onDirtyChange);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [reload, setReload] = useState(0);
  useEffect(() => {
    if (!account || !online) return;
    const controller = new AbortController();
    void Promise.all([listReviews(account, controller.signal), getReviewSettings(account, controller.signal)])
      .then(([items, settings]) => {
        if (controller.signal.aborted) return;
        setList(items);
        setSavedPrefs(settings);
        setMessage('');
      })
      .catch((error) => {
        if (!controller.signal.aborted) setMessage(error instanceof Error ? error.message : '读取复盘失败。');
      });
    return () => controller.abort();
  }, [account, online, reload]);
  async function perform(work: () => Promise<void>) {
    setBusy(true);
    setMessage('');
    try {
      await work();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : '暂时无法保存，请稍后重试。');
    } finally {
      setBusy(false);
    }
  }
  const active = list.find((item) => item.id === selected) ?? list[0];
  const report = active?.content;
  const key = active ? active.id + '@' + active.createdAt : '';
  const result = receipts[key];
  const hours = Array.from({ length: 24 }, (_, hour) => (
    <option key={hour} value={hour}>
      {String(hour).padStart(2, '0')}:00
    </option>
  ));
  return (
    <section className="form-body review-panel" aria-label="工作台复盘">
      {!account || !online ? (
        <PanelEmpty icon="calendar" title="复盘手记">
          {account ? '联网后即可查看云端复盘，本地工作台仍可使用。' : '登录云同步后即可开启云端定期复盘。'}
        </PanelEmpty>
      ) : (
        <>
          <div className="review-toolbar">
            {active && <nav className="review-history" aria-label="历史复盘">
              {list.map(item => <button key={item.id} type="button" disabled={busy}
                aria-pressed={active.id === item.id} title={item.content.title}
                onClick={() => setSelected(item.id)}>
                {reviewLabels[item.content.kind]} · <time dateTime={item.periodStart}>{item.periodStart.slice(5)}</time>
                <span className="visually-hidden"> 至 {item.periodEnd}，{item.content.title}</span>
              </button>)}
            </nav>}
            <div className="review-tools">
              <span><Icon name="calendar" />立即复盘</span>
              <div className="rule-actions" role="group" aria-label="立即生成复盘">
                {(['daily', 'weekly', 'monthly'] as const).map((kind: ReviewKind) => (
                  <button
                    key={kind}
                    type="button"
                    className="outline"
                    aria-label={{ daily: '生成今日复盘', weekly: '生成本周复盘', monthly: '生成本月复盘' }[kind]}
                    disabled={busy || !prefs}
                    onClick={() =>
                      void perform(async () => {
                        const saved = await generateReview(account, kind);
                        setList((prev) => [saved, ...prev.filter((r) => r.id !== saved.id)].slice(0, 30));
                        setSelected(saved.id);
                        setMessage('复盘已保存。');
                      })
                    }
                  >
                    {{ daily: '今日', weekly: '本周', monthly: '本月' }[kind]}
                  </button>
                ))}
              </div>
            </div>
          </div>
          {prefs && (
            <details className="settings-card">
              <summary><Icon name="clock" />定时与推送</summary>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void perform(async () => {
                    const saved=await saveReviewSettings(account,prefs);
                    setSavedPrefs(saved);
                    setPrefs(null);
                    setMessage('定时设置已保存。');
                  });
                }}
              >
                <fieldset className="rule-fields" disabled={busy}>
                  <label>
                    <input
                      type="checkbox" className="paper-switch"
                      checked={prefs.dailyEnabled}
                      onChange={(e) => setPrefs({ ...prefs, dailyEnabled: e.target.checked })}
                    />
                    每日自动复盘
                  </label>
                  <label>
                    每日复盘时刻
                    <select
                      value={prefs.dailyHour}
                      onChange={(e) => setPrefs({ ...prefs, dailyHour: Number(e.target.value) })}
                    >
                      {hours}
                    </select>
                  </label>
                  <label>
                    <input
                      type="checkbox" className="paper-switch"
                      checked={prefs.weeklyEnabled}
                      onChange={(e) => setPrefs({ ...prefs, weeklyEnabled: e.target.checked })}
                    />
                    每周自动复盘
                  </label>
                  <label>
                    每周复盘日期
                    <select
                      value={prefs.weeklyDayOfWeek}
                      onChange={(e) => setPrefs({ ...prefs, weeklyDayOfWeek: Number(e.target.value) })}
                    >
                      {['日', '一', '二', '三', '四', '五', '六'].map((day, i) => (
                        <option key={day} value={i}>
                          星期{day}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    每周复盘时刻
                    <select
                      value={prefs.weeklyHour}
                      onChange={(e) => setPrefs({ ...prefs, weeklyHour: Number(e.target.value) })}
                    >
                      {hours}
                    </select>
                  </label>
                  <label>
                    时区
                    <input
                      required
                      value={prefs.timezone}
                      onChange={(e) => setPrefs({ ...prefs, timezone: e.target.value })}
                    />
                  </label>
                  <label><input type="checkbox" className="paper-switch" checked={prefs.webhookEnabled} onChange={e=>setPrefs({...prefs,webhookEnabled:e.target.checked})}/>复盘推送</label>
                  <label>推送平台<select value={prefs.webhookProvider} onChange={e=>setPrefs({...prefs,webhookProvider:ReviewSettingsSchema.shape.webhookProvider.parse(e.target.value)})}>
                    <option value="feishu">飞书</option><option value="dingtalk">钉钉</option><option value="wecom">企业微信</option><option value="generic">通用格式</option>
                  </select></label>
                  <label>推送地址<input type="password" autoComplete="off" required={prefs.webhookEnabled} value={prefs.webhookUrl}
                    onChange={e=>setPrefs({...prefs,webhookUrl:e.target.value})} /></label>
                  <button type="button" className="outline" disabled={!savedPrefs?.webhookUrl || savedPrefs.webhookUrl!==prefs.webhookUrl || savedPrefs.webhookProvider!==prefs.webhookProvider}
                    onClick={()=>void perform(async()=>setMessage((await testWebhook(account)).message))}>发送测试消息</button>
                  <button type="submit" className="primary">
                    保存定时设置
                  </button>
                </fieldset>
              </form>
            </details>
          )}
          {busy && <p role="status">正在处理…</p>}
          {message && (
            <p role="status">
              {message} {!prefs && <button onClick={() => setReload((n) => n + 1)}>重新读取</button>}
            </p>
          )}
          {!prefs && !message && <p role="status">正在读取复盘…</p>}
          {!list.length && prefs && <PanelEmpty icon="calendar" title="还没有复盘，可以从今天开始。" />}
          {active && report && (
            <>
              <article className="review-detail">
                <header className="review-byline">
                  <span className="report-kind">{reviewLabels[report.kind]}</span>
                  <h3>{report.title}</h3>
                  <p><time>{active.periodStart}</time> 至 <time>{active.periodEnd}</time>
                    <span className="paper-badge">{report.mode === 'llm' ? '智能复盘' : '统计复盘'}</span>
                  </p>
                </header>
                <dl className="review-metrics">
                  {[
                    ['完成数', report.metrics.completedCount],
                    ['完成率', report.metrics.completionRate + '%'],
                    ['顺延次数', report.metrics.postponedCount],
                    ['逾期数', report.metrics.lateCount],
                  ].map(([name, value]) => (
                    <div key={name}>
                      <dt>{name}</dt>
                      <dd>{value}</dd>
                    </div>
                  ))}
                </dl>
                <small>
                  完成率按本期有记录、排期或逾期的卡片计算，每张卡只计一次。逾期按卡片保存的截止时间回看。
                </small>
                <div className="review-summary"><FormattedText text={report.summary.join('\n\n')} /></div>
                {(
                  [
                    ['本期亮点', report.highlights],
                    ['卡壳观察', report.frictionPoints],
                    ['长期习惯观察', report.memoryNotes],
                  ] as const
                ).map(
                  ([title, items]) =>
                    items.length > 0 && (
                      <section key={title} className="review-observation">
                        <h4>{title}</h4>
                        <ul>
                          {items.map((t, i) => (
                            <li key={i}><FormattedText text={t} /></li>
                          ))}
                        </ul>
                      </section>
                    ),
                )}
                {report.proposals.length > 0 && (
                  <section>
                    <h4>顺手整理工作台</h4>
                    {!personal && <p>请在个人工作台确认整理建议。</p>}
                    {result ? (
                      <ProposalReceipt result={result} undoneRounds={undoneRounds} />
                    ) : (
                      <AgentProposals
                        key={key}
                        undoneRounds={undoneRounds}
                        actions={report.proposals}
                        cards={cards}
                        rules={[]}
                        disabled={busy || !personal}
                        onApply={async (actions) => {
                          const applied = await onApply(actions);
                          remember(key, { summary: applied.summary, errors: applied.errors, roundId: applied.roundId });
                          return applied;
                        }}
                      />
                    )}
                  </section>
                )}
              </article>
              <button
                type="button"
                className="danger"
                disabled={busy}
                onClick={() => {
                  if (window.confirm('删除这篇复盘？'))
                    void perform(async () => {
                      await deleteReview(account, active.id);
                      setList((prev) => prev.filter((r) => r.id !== active.id));
                      setMessage('复盘已删除。');
                    });
                }}
              >
                删除复盘
              </button>
            </>
          )}
        </>
      )}
    </section>
  );
}
