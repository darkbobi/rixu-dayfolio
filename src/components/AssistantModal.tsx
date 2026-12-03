'use client';

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { FormattedText } from './FormattedText';
import { useModalFocus } from './useModalFocus';
import { confirmDiscard } from './useUnsavedChanges';
import { InboxPanel } from './InboxPanel';
import { ReviewModal } from './ReviewModal';
import type { ApplyResult } from './AgentProposals';
import { GenerationRulesPanel } from './GenerationRulesPanel';
import { replaceRuleFields, type GenerationRule } from '@/domain/agent/rules';
import { isRuleAction, type AgentAction } from '@/domain/agent/schemas';
import { listRules, createRule, updateRule, deleteRule } from '@/lib/rulesClient';
import { AgentProposals, type ApplyProposals } from './AgentProposals';
import type { AgentChatResponse } from '@/domain/agent/schemas';
import type { LookPreset } from '@/domain/lookPresets';
import { getAgentStatus, streamAgentChat } from '@/lib/agentClient';
import { formatDaySummary } from '@/domain/assistant';
import { dayKey } from '@/domain/schedule';
import type { TaskCard } from '@/domain/schemas';
import { Icon } from './Icons';

const tabs = [
  { id: 'chat', label: '对话' },
  { id: 'review', label: '复盘' },
  { id: 'rules', label: '生成规则' },
  { id: 'inbox', label: '快捷收件箱' },
] as const;
type Tab = typeof tabs[number]['id'];

interface LogMessage {
  id: number;
  text: string;
  ask: boolean;
  response?: AgentChatResponse;
  history?: boolean;
}

interface AssistantModalProps {
  open: boolean;
  cards: readonly TaskCard[];
  onClose: () => void;
  onExecute: (command: string, scopeDay: string) => { reply: string; resolvedDay: string };
  personal: boolean;
  undoneRounds: ReadonlySet<string>;
  receipts: Readonly<Record<string,ApplyResult>>;
  remember(key: string, result: ApplyResult): void;
  account: string | null;
  presets: LookPreset[];
  onApply: ApplyProposals;
  toast: React.ReactNode;
  onRuleFeedback(message: string): void;
  onQuickAdd: (date: string) => void;
}

export function AssistantModal({ open, cards, onClose, onExecute, onQuickAdd, account, presets, onApply, toast, onRuleFeedback, personal, undoneRounds, receipts, remember }: AssistantModalProps) {
  const dialogRef = useModalFocus(open);
  const logRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const [tab, setTab] = useState<Tab>('chat');
  const dirty = useRef(false);
  const reportDirty = useCallback((value: boolean) => { dirty.current = value; }, []);
  const following = useRef(true);
  const [awayFromBottom, setAwayFromBottom] = useState(false);
  const [online, setOnline] = useState(() => navigator.onLine);
  const [rules, setRules] = useState<GenerationRule[] | null>(null);
  const [ruleError, setRuleError] = useState('');
  const [revision, setRevision] = useState(0);
  const [applying, setApplying] = useState(false);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  const readRequest = useRef<AbortController | null>(null);
  const [cloud, setCloud] = useState(false);
  const [partial,setPartial]=useState('');
  const [step,setStep]=useState('');
  const [busy, setBusy] = useState(false);
  const pending = useRef<AbortController | null>(null);
  useEffect(() => {
    let status: AbortController | undefined;
    const refresh = () => {
      status?.abort();
      setOnline(navigator.onLine);
      const controller = new AbortController();
      status = controller;
      if (!account || !navigator.onLine) {
        pending.current?.abort();
        setCloud(false);
        return;
      }
      void getAgentStatus(account, controller.signal).then(r => {
        if (!controller.signal.aborted) setCloud(r.available);
      }).catch(() => { if (!controller.signal.aborted) setCloud(false); });
    };
    refresh();
    window.addEventListener('online', refresh);
    window.addEventListener('offline', refresh);
    return () => {
      status?.abort();
      pending.current?.abort();
      window.removeEventListener('online', refresh);
      window.removeEventListener('offline', refresh);
    };
  }, [account]);
  const msgSeq = useRef(1);

  const [scopeDay, setScopeDay] = useState(() => dayKey(new Date()));
  const [prompt, setPrompt] = useState('');
  const [messages, setMessages] = useState<LogMessage[]>([]);
  const localSummary = useMemo(() => cloud ? '' : formatDaySummary(cards, scopeDay, false), [cards, scopeDay, cloud]);

  useLayoutEffect(() => {
    const input = inputRef.current;
    if (!input || tab !== 'chat') return;
    input.style.height = 'auto';
    input.style.height = input.scrollHeight + 2 + 'px';
  }, [prompt, tab, cloud]);

  useLayoutEffect(() => {
    const log = logRef.current;
    if (tab === 'chat' && following.current && log) log.scrollTop = log.scrollHeight;
  }, [messages, partial, step, busy, tab, cloud]);

  function selectTab(next: Tab) {
    if (next !== tab && !confirmDiscard(dirty.current)) {
      dialogRef.current?.querySelector<HTMLButtonElement>('#tab-' + tab)?.focus();
      return;
    }
    setTab(next);
    dialogRef.current?.querySelector<HTMLButtonElement>('#tab-' + next)?.focus();
  }

  const needRules = tab === 'rules' || messages.some(m => m.response?.proposals.some(isRuleAction));
  useEffect(() => {
    if (!account || !online || !needRules) return;
    const controller = new AbortController();
    readRequest.current = controller;
    void listRules(account, controller.signal).then(items => {
      if (!controller.signal.aborted) { setRules(items); setRuleError(''); }
    }).catch(error => {
      if (!controller.signal.aborted) setRuleError(error instanceof Error ? error.message : '规则读取失败。');
    });
    return () => controller.abort();
  }, [account, online, needRules, tab, revision]);
  function acceptRules(items: GenerationRule[]) {
    readRequest.current?.abort();
    setRules(items);
    setRuleError('');
  }
  async function applySelected(actions: AgentAction[]) {
    const metadata = actions.filter(isRuleAction);
    const cardActions = actions.filter(action => !isRuleAction(action));
    if (!metadata.length) return onApply(cardActions);
    setApplying(true);
    try {
      const cardResult = cardActions.length ? await onApply(cardActions) : null;
      const errors = [...(cardResult?.errors ?? [])];
      let saved = 0;
      for (const action of metadata) {
        try {
          if (!account || !navigator.onLine) throw new Error('请联网并登录后保存规则。');
          const latest = action.type === 'delete_generation_rule' ? await deleteRule(account, action.ruleId) :
            action.ruleId ? await updateRule(account, action.ruleId, replaceRuleFields(action.rule)) :
              await createRule(account, action.rule);
          acceptRules(latest);
          saved++;
        } catch (error) {
          errors.push((action.type === 'delete_generation_rule' ? '删除规则' : '保存「' + action.rule.name + '」') +
            '：' + (error instanceof Error ? error.message : '保存失败'));
        }
      }
      const message = '云端规则已保存 ' + saved + ' 项' + (saved < metadata.length ? '，' + (metadata.length - saved) + ' 项未确认保存' : '');
      if (mounted.current) (cardResult?.notifyWithCardUndo ?? onRuleFeedback)(message);
      return { roundId: cardResult?.roundId, ruleSummary: message, summary: [cardResult?.summary, message].filter(Boolean).join('；'), errors };
    } finally { setApplying(false); }
  }
  const appendMessage = (text: string, ask: boolean, response?: AgentChatResponse, history = false) => {
    const id = ++msgSeq.current;
    setMessages((prev) => [...prev, { id, text, ask, response, history }]);
  };

  const runCommand = async (text: string) => {
    if (pending.current) return;
    appendMessage(text, true, undefined, cloud);
    if (cloud && account) {
      const controller = new AbortController();
      pending.current = controller;
      setBusy(true);
      const now = new Date();
      const offset = -now.getTimezoneOffset();
      const pad = (n: number) => String(n).padStart(2, '0');
      const local = new Date(now.getTime() + offset * 60000).toISOString().slice(0, -1);
      const clientTime = local + (offset < 0 ? '-' : '+') + pad(Math.floor(Math.abs(offset) / 60)) + ':' + pad(Math.abs(offset) % 60);
      let received='';
      try {
        const response = await streamAgentChat({ scopeDay, clientTime, cards: [...cards], presets,
          messages: [...messages.filter(m => m.history).slice(-29).map(m => ({
            role: m.ask ? 'user' as const : 'assistant' as const, content: m.text, proposals: m.response?.proposals,
          })), { role: 'user', content: text }] }, account, {delta:text=>{received+=text;setPartial(received);},status:text=>{received='';setStep(text);setPartial('');}}, controller.signal);
        if (!controller.signal.aborted) appendMessage(response.reply, false, response, true);
      } catch (error) {
        appendMessage(controller.signal.aborted ? [received,'本轮已停止。'].filter(Boolean).join('\n') :
          error instanceof TypeError || error instanceof SyntaxError ? '连接中断或回复格式有误，请重试。' :
          error instanceof Error ? error.message : '连接失败，请重试。', false);
        if (!controller.signal.aborted) {
          const status = await getAgentStatus(account, controller.signal).catch(() => null);
          if (!status?.available) setCloud(false);
        }
      } finally {
        setPartial(''); setStep('');
        pending.current = null;
        setBusy(false);
      }
      return;
    }
    const result = onExecute(text, scopeDay);
    if (result.resolvedDay !== scopeDay) {
      setScopeDay(result.resolvedDay);
    }
    appendMessage(result.reply, false);
  };

  function close() {
    if (confirmDiscard(dirty.current)) onClose();
  }

  function fillTemplate(text: string) {
    setPrompt(text);
    const input = inputRef.current;
    input?.focus();
    requestAnimationFrame(() => input?.setSelectionRange(text.length, text.length));
  }

  function scrollToBottom() {
    following.current = true;
    setAwayFromBottom(false);
    const log = logRef.current;
    if (log) log.scrollTop = log.scrollHeight;
  }

  const shortcuts = (
    <>
      {!cloud && <div className="local-summary">
        <FormattedText text={localSummary} />
        <small id="dayHint">按开始日期查找。只设了截止日期的任务按截止日期查找。</small>
      </div>}
      <div id="aiActions">
        {cloud ? <>
          {['今天怎么安排更顺手', '把逾期卡片整理顺延'].map(text =>
            <button type="button" key={text} disabled={busy} onClick={() => void runCommand(text)}>{text}</button>)}
          {['帮我把这个目标拆成一摞卡：', '记住我的生成偏好：'].map(text =>
            <button type="button" className="template-chip" key={text} onClick={() => fillTemplate(text)}>{text.slice(0, -1)}…</button>)}
        </> : <button type="button" onClick={() => void runCommand('查看当天任务')}>查看当天任务</button>}
        <button type="button" onClick={() => onQuickAdd(scopeDay)}><Icon name="plus" />快速新建</button>
      </div>
      {!cloud && <details className="syntax local-help">
        <summary>查看支持的本地指令</summary>
        <ul>{['今天有什么', '查看全部', '查看 任务名', '新增 14:00 任务名', '完成 任务名', '撤销完成 任务名',
          '删除 任务名', '改名 原名 为 新名', '改正文 任务名 为 新正文'].map(line => <li key={line}>{line}</li>)}</ul>
      </details>}
    </>
  );

  return (
    <dialog ref={dialogRef} id="ai" aria-labelledby="aiTitle"
      onCancel={event => { event.preventDefault(); close(); }}
      onClick={event => { if (event.target === dialogRef.current) close(); }}>
      <header className="dialog-head">
        <div className="ai-heading">
          <Icon name="spark" />
          <h2 id="aiTitle">{tab === 'chat' ? (cloud ? '智能助手' : '本地指令') : '任务助手'}</h2>
        </div>
        <button type="button" className="icon" onClick={close} aria-label="关闭"><Icon name="close" /></button>
      </header>
      <div className="assistant-tabs segmented" role="tablist" aria-label="助手功能">
        {tabs.map(({ id, label }, index) => (
          <button key={id} type="button" role="tab" id={'tab-' + id} aria-controls={'panel-' + id}
            aria-selected={tab === id} tabIndex={tab === id ? 0 : -1}
            onClick={() => selectTab(id)}
            onKeyDown={event => {
              let target: number;
              switch (event.key) {
                case 'ArrowRight': target = (index + 1) % tabs.length; break;
                case 'ArrowLeft': target = (index + tabs.length - 1) % tabs.length; break;
                case 'Home': target = 0; break;
                case 'End': target = tabs.length - 1; break;
                default: return;
              }
              event.preventDefault();
              const next = tabs[target];
              if (next) selectTab(next.id);
            }}>{label}</button>
        ))}
      </div>

      {toast && <div className="assistant-feedback">{toast}</div>}
      <div id="panel-chat" role="tabpanel" tabIndex={0} aria-labelledby="tab-chat" hidden={tab !== 'chat'}>
        <div className="conversation-frame">
          <div id="conversation" ref={logRef} onScroll={event => {
            if (tab !== 'chat') return;
            const log = event.currentTarget;
            following.current = log.scrollHeight - log.clientHeight - log.scrollTop <= 64;
            setAwayFromBottom(!following.current);
          }}>
            {messages.length ? <details className="chat-shortcuts">
              <summary>快捷操作</summary>
              {shortcuts}
            </details> : <div className="chat-welcome">
              <span className="welcome-mark" aria-hidden="true"><Icon name="spark" /></span>
              <p className="chat-opening">{cloud ? '想怎样安排手上的卡片？' : '从这一天的任务开始'}</p>
              {shortcuts}
            </div>}
            <div role="log" aria-label="指令记录" className="message-list">
              {messages.map(m => (
                <div key={m.id} className={'message ' + (m.ask ? 'outgoing' : 'incoming')}>
                  {m.ask ? <p className="ask">{m.text}</p> : <>
                    <span className="speaker"><Icon name="spark" />日序</span>
                    <FormattedText text={m.text} />
                  </>}
                  {!!m.response?.toolTrace.length && <details className="syntax"><summary>查看本轮步骤</summary>
                    <ul>{m.response.toolTrace.map((text, i) => <li key={i}>{text}</li>)}</ul></details>}
                  {!!m.response?.proposals.length && <AgentProposals actions={m.response.proposals} cards={cards}
                    rules={rules ?? []} undoneRounds={undoneRounds} disabled={applying} onApply={applySelected} />}
                </div>
              ))}
            </div>
            {busy && <div className="stream-message"><span className="speaker"><Icon name="spark" />日序</span><span role="status" className="stream-step">{step || '正在整理…'}</span>
              {partial && <FormattedText text={partial} />}</div>}
          </div>
          {awayFromBottom && <button className="jump-bottom outline" type="button" onClick={scrollToBottom}>回到底部 ↓</button>}
        </div>
        <form id="aiForm" onSubmit={event => {
          event.preventDefault();
          const cmd = prompt.trim();
          if (!cmd || busy) return;
          setPrompt('');
          void runCommand(cmd);
        }}>
          <div className="composer-dock">
            <div className="command-label">
              <label htmlFor="prompt">{cloud ? '想怎样安排任务？' : '本地指令'}</label>
              {cloud ? <small>上档键＋回车换行</small> :
                <button type="button" onClick={() => fillTemplate('新增 14:00 整理笔记')}>填入示例</button>}
            </div>
            <textarea ref={inputRef} rows={1} id="prompt" required maxLength={16000}
              placeholder={cloud ? '例如：把这周逾期的卡顺延到周末' : '例如：新增 14:00 整理笔记'}
              value={prompt} onChange={event => setPrompt(event.target.value)}
              onKeyDown={event => {
                if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
                event.preventDefault();
                if (!busy) event.currentTarget.form?.requestSubmit();
              }} />
            <div className="send-row">
              <div className="assistant-context">
                <label htmlFor="aiDay" className="visually-hidden">任务日期</label>
                <input id="aiDay" type="date" disabled={busy} aria-describedby={cloud ? undefined : 'dayHint'}
                  value={scopeDay} onChange={event => {
                    const day = event.target.value || dayKey(new Date());
                    setScopeDay(day);
                    if (!cloud) appendMessage(formatDaySummary(cards, day, false), false);
                  }} />
                {cloud && <button type="button" disabled={busy || applying || !messages.length}
                  onClick={() => {
                    setMessages([]);
                    scrollToBottom();
                    inputRef.current?.focus();
                  }}>清空对话</button>}
              </div>
              {busy ? <button type="button" className="outline" onClick={() => pending.current?.abort()}>停止</button> :
                <button type="submit" className="primary" disabled={!prompt.trim()}><Icon name="arrow" />{cloud ? '发送' : '执行'}</button>}
            </div>
          </div>
        </form>
      </div>
      <div id="panel-review" role="tabpanel" tabIndex={0} aria-labelledby="tab-review" hidden={tab !== 'review'}>
        {tab === 'review' && <ReviewModal account={account} online={online} personal={personal} cards={cards}
          onApply={onApply} undoneRounds={undoneRounds} receipts={receipts} remember={remember} onDirtyChange={reportDirty} />}
      </div>
      <div id="panel-rules" role="tabpanel" tabIndex={0} aria-labelledby="tab-rules" hidden={tab !== 'rules'}>
        {tab === 'rules' && <GenerationRulesPanel account={account} online={online} presets={presets} rules={rules}
          error={ruleError} onSaved={acceptRules} retry={() => setRevision(n => n + 1)} onDirtyChange={reportDirty} />}
      </div>
      <div id="panel-inbox" role="tabpanel" tabIndex={0} aria-labelledby="tab-inbox" hidden={tab !== 'inbox'}>
        {tab === 'inbox' && <InboxPanel account={account} online={online} />}
      </div>
    </dialog>
  );
}
