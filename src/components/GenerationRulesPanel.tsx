import { useEffect, useRef, useState } from 'react';
import { GenerationRuleDraftSchema, MAX_GENERATION_RULES, replaceRuleFields, type GenerationRule, type GenerationRuleDraft } from '@/domain/agent/rules';
import type { LookPreset } from '@/domain/lookPresets';
import { EDITIONS, PATTERNS, THEMES } from '@/domain/constants';
import { CardEditionSchema, CardPatternSchema, CardThemeSchema } from '@/domain/schemas';
import { Icon } from './Icons';
import { PanelEmpty } from './PanelEmpty';
import { confirmDiscard, useUnsavedChanges } from './useUnsavedChanges';
import { createRule, deleteRule, updateRule } from '@/lib/rulesClient';

interface Props {
  account: string | null;
  online: boolean;
  presets: readonly LookPreset[];
  rules: GenerationRule[] | null;
  onSaved(rules: GenerationRule[]): void;
  onDirtyChange(dirty: boolean): void;
  error: string;
  retry(): void;
}
const textFields = [
  ['defaultPileName', '默认卡摞', 40], ['defaultPlace', '默认地点', 80], ['defaultMood', '默认心情', 32],
  ['bodyTemplate', '正文模板', 1000], ['instructions', '补充要求', 300],
] as const;
export function GenerationRulesPanel({account, online, presets, rules, onSaved, onDirtyChange, error, retry}: Props) {
  const [draft, setDraft] = useState<GenerationRuleDraft | null>(null);
  const [id, setId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [pendingToggle, setPendingToggle] = useState<{ id: string; enabled: boolean } | null>(null);
  const [feedback, setFeedback] = useState('');
  const nameInput = useRef<HTMLInputElement>(null);
  const [startingDraft, setStartingDraft] = useState<GenerationRuleDraft | null>(null);
  const editing = draft !== null;
  const dirty = editing && JSON.stringify(draft) !== JSON.stringify(startingDraft);
  useUnsavedChanges(dirty, onDirtyChange);
  const listRef = useRef<HTMLElement>(null);
  const previousEditor = useRef(false);
  useEffect(() => {
    if (editing) nameInput.current?.focus();
    else if (previousEditor.current) listRef.current?.querySelector<HTMLButtonElement>('button[data-rule="' + (id ?? 'new') + '"]')?.focus();
    previousEditor.current = editing;
  }, [editing, id]);
  function edit(rule?: GenerationRule) {
    setId(rule?.id ?? null);
    const initial = rule ? GenerationRuleDraftSchema.strip().parse(rule) : { name: '', trigger: '', enabled: true };
    setStartingDraft(initial);
    setDraft(initial);
    setFeedback('');
  }
  async function save(operation: () => Promise<GenerationRule[]>, message: string) {
    if (busy) return;
    setBusy(true);
    try {
      onSaved(await operation());
      setDraft(null);
      setFeedback(message);
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : '保存失败，请重试。');
    } finally { setBusy(false); }
  }
  async function toggleRule(rule: GenerationRule, enabled: boolean) {
    if (!account || busy) return;
    setPendingToggle({ id: rule.id, enabled });
    try {
      await save(() => updateRule(account, rule.id, { enabled }), enabled ? '规则已启用。' : '规则已停用。');
    } finally {
      setPendingToggle(null);
    }
  }

  return <section ref={listRef} className="form-body rules-panel" aria-label="生成规则">
    {!account || !online ? <PanelEmpty icon="layers" title="卡片生成规则">{account ? '联网后即可查看和保存生成规则。' : '登录云同步后即可跨设备保存自定义生成规则。'}</PanelEmpty> :
      draft ? <form onSubmit={event => {
        event.preventDefault();
        void save(() => id ? updateRule(account, id, replaceRuleFields(draft)) : createRule(account, draft), '生成规则已保存。');
      }}>
        <fieldset className="rule-fields" disabled={busy}>
          <legend>{id ? '编辑规则' : '新建规则'}</legend>
          <div className="field-section">
            <label>规则名称<input ref={nameInput} required maxLength={24} value={draft.name}
              onChange={e => setDraft({...draft, name:e.target.value})} /></label>
            <label>适用场景<input required maxLength={120} value={draft.trigger} placeholder="例如：整理实验和文献时"
              onChange={e => setDraft({...draft, trigger:e.target.value})} /></label>
          </div>
          <div className="field-section">
            <h4>卡片默认设置</h4>
            <label>外观预设<select value={draft.presetName ? 'preset:' + draft.presetName : draft.look ? 'custom' : ''}
              onChange={e => {
                const value = e.target.value;
                const preset = presets.find(p => 'preset:' + p.name === value);
                setDraft({...draft, presetName:preset?.name, look:preset?.look ?? (value === 'custom' ? draft.look ?? {theme:'amber',pattern:'orbit'} : undefined)});
              }}>
              <option value="">随任务选择</option><option value="custom">自选搭配</option>
              {draft.presetName && !presets.some(p => p.name === draft.presetName) &&
                <option value={'preset:' + draft.presetName}>{draft.presetName}（已移除）</option>}
              {presets.map(p => <option key={p.id} value={'preset:' + p.name}>{p.name}</option>)}
            </select></label>
            {!draft.presetName && draft.look && <>
              <label>配色<select value={draft.look.theme} onChange={e => draft.look && setDraft({...draft,look:{...draft.look,theme:CardThemeSchema.parse(e.target.value)}})}>
                {CardThemeSchema.options.map(t => <option key={t} value={t}>{THEMES[t].name}</option>)}</select></label>
              <label>线纹<select value={draft.look.pattern} onChange={e => draft.look && setDraft({...draft,look:{...draft.look,pattern:CardPatternSchema.parse(e.target.value)}})}>
                {CardPatternSchema.options.map(t => <option key={t} value={t}>{PATTERNS[t]}</option>)}</select></label>
              <label>版式<select value={draft.look.edition ?? 'relief'} onChange={e => draft.look && setDraft({...draft,look:{...draft.look,edition:CardEditionSchema.parse(e.target.value)}})}>
                {CardEditionSchema.options.map(t => <option key={t} value={t}>{EDITIONS[t]}</option>)}</select></label>
            </>}
            {textFields.map(([key, label, max]) => <label key={key}>{label}
              {key === 'bodyTemplate' || key === 'instructions' ?
                <textarea maxLength={max} value={draft[key] ?? ''} onChange={e => setDraft({...draft,[key]:e.target.value || undefined})} /> :
                <input maxLength={max} value={draft[key] ?? ''} onChange={e => setDraft({...draft,[key]:e.target.value || undefined})} />}
            </label>)}
          </div>
          <div className="rule-actions"><button type="button" className="outline" onClick={() => { if (confirmDiscard(dirty)) setDraft(null); }}>取消</button>
            <button className="primary">保存规则</button></div>
        </fieldset>
      </form> : <>
        {rules && <div className="panel-toolbar"><h3>卡片生成规则</h3><button type="button" className="outline" disabled={busy || rules.length >= MAX_GENERATION_RULES} data-rule="new" onClick={() => edit()}><Icon name="plus" />新建规则</button></div>}
        {error && <p role="alert">{error} <button type="button" onClick={retry}>重新加载</button></p>}
        {!error && !rules && <p role="status">正在读取规则…</p>}
        {rules?.length === 0 && <PanelEmpty icon="layers" title="还没有生成规则。">保存常用的配色、卡摞与正文模板。</PanelEmpty>}
        {rules?.map(rule => {
          const preset = presets.find(item => item.name === rule.presetName);
          const look = preset?.look ?? rule.look;
          const palette = look && THEMES[look.theme];
          const appearance = rule.presetName
            ? rule.presetName + (preset ? '' : '（已移除）')
            : palette?.name ?? '随任务选择';
          return <article className="rule-card" key={rule.id}>
            <span className="rule-swatch" title={palette?.name ?? '随任务选择'} aria-hidden="true"
              style={palette && { background: palette.light, color: palette.ink }}><Icon name="layers" /></span>
            <div className="rule-copy">
              <h4>{rule.name}</h4>
              <p>{rule.trigger}</p>
              <div className="rule-badges">
                <span className="paper-badge"><Icon name="palette" />{appearance}</span>
                {rule.defaultPileName && <span className="paper-badge"><Icon name="stack" />{rule.defaultPileName}</span>}
              </div>
            </div>
            <div className="rule-controls">
              <label title={rule.enabled ? '停用规则' : '启用规则'}>
                <input className="paper-switch" type="checkbox" checked={pendingToggle?.id === rule.id ? pendingToggle.enabled : rule.enabled}
                  aria-label={'启用规则「' + rule.name + '」'} disabled={busy}
                  onChange={event => void toggleRule(rule, event.currentTarget.checked)} />
              </label>
              <button className="icon" disabled={busy} type="button" data-rule={rule.id}
                aria-label={'编辑' + rule.name} title="编辑" onClick={() => edit(rule)}><Icon name="edit" /></button>
              <button className="icon delete-rule" disabled={busy} type="button"
                aria-label={'删除' + rule.name} title="删除" onClick={() => {
                  if (window.confirm('删除生成规则「' + rule.name + '」？')) void save(() => deleteRule(account,rule.id), '规则已删除。');
                }}><Icon name="trash" /></button>
            </div>
          </article>;
        })}
      </>}
    {feedback && <p role="status">{feedback}</p>}
  </section>;
}
