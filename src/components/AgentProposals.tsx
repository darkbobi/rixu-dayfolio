import { useState } from 'react';
import { describeAgentAction } from '@/domain/agent/executor';
import { Icon } from './Icons';
import type { AgentAction } from '@/domain/agent/schemas';
import type { TaskCard } from '@/domain/schemas';

export type ApplyResult = {
  summary: string;
  errors: string[];
  roundId?: string;
  ruleSummary?: string;
  notifyWithCardUndo?: (message: string) => void;
};
export type ApplyProposals = (actions: AgentAction[]) => ApplyResult | Promise<ApplyResult>;

export function ProposalReceipt({ result, undoneRounds }: { result: ApplyResult; undoneRounds: ReadonlySet<string> }) {
  const undone = !!result.roundId && undoneRounds.has(result.roundId);
  const summary = undone ? result.ruleSummary : result.summary;
  return <div className="proposal-result" data-outcome={undone ? 'undone' : result.errors.length ? 'warning' : 'applied'} role="status">
    <strong><Icon name={undone ? 'undo' : result.errors.length ? 'flag' : 'check'} />{undone ? '卡片改动已撤销' : result.errors.length ? '请核对结果' : '已应用'}</strong>
    <span>{[summary, ...result.errors].filter(Boolean).join('\n')}</span>
  </div>;
}

interface Props {
  undoneRounds: ReadonlySet<string>;
  rules: readonly { id: string; name: string }[];
  disabled: boolean;
  actions: AgentAction[];
  cards: readonly TaskCard[];
  onApply: ApplyProposals;
}

export function AgentProposals({ actions, cards, rules, disabled, onApply, undoneRounds }: Props) {
  const [previewCards] = useState(cards);
  const [selected, setSelected] = useState(actions.map(() => true));
  const [result, setResult] = useState<ApplyResult | null>(null);
  const [busy, setBusy] = useState(false);
  const count = selected.filter(Boolean).length;

  async function apply() {
    setBusy(true);
    try { setResult(await onApply(actions.filter((_, i) => selected[i]))); }
    catch { setResult({ summary: '应用中断', errors: ['请查看工作台与规则列表，核对本轮改动。'] }); }
    finally { setBusy(false); }
  }

  return <fieldset className="agent-proposals" disabled={disabled || busy}>
    <legend className="visually-hidden">建议的改动</legend>
    <div className="proposal-head">
      <Icon name="layers" />
      <strong>建议的改动</strong>
      {!result && <small> · 待确认</small>}
      <span className="count-badge">{actions.length} 项</span>
    </div>
    {actions.map((action, i) => {
      const { kind, title, detail } = describeAgentAction(action, previewCards, rules);
      return <label key={i} className="proposal-row">
        <input type="checkbox" checked={selected[i]} disabled={!!result}
          onChange={() => setSelected(values => values.map((value, index) => index === i ? !value : value))} />
        <span className="proposal-copy">
          <span><small className="proposal-kind">{kind}</small><strong>{title}</strong></span>
          {detail && <span className="proposal-detail">{detail}</span>}
        </span>
      </label>;
    })}
    {result ? <ProposalReceipt result={result} undoneRounds={undoneRounds} /> :
      <button type="button" className="primary" disabled={!count} onClick={() => void apply()}>
        <Icon name="seal" />{busy ? '正在应用…' : '应用所选（' + count + ' 项）'}
      </button>}
  </fieldset>;
}
