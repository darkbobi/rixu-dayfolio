import { completeCard, postponeCard, softDeleteCard, uncompleteCard, upsertCard, type CardUpsertFields } from '../cards';
import { EDITIONS, PATTERNS, THEMES } from '../constants';
import type { LookPreset } from '../lookPresets';
import { computePagePiles } from '../piles';
import { classifyTask, editionOf } from '../schedule';
import { TaskCardSchema, type CardLook, type TaskCard } from '../schemas';
import { AgentActionSchema, isRuleAction, type RuleAction, type AgentAction } from './schemas';

type Draft = CardUpsertFields & { presetName?: string };
function resolveFields({ presetName, ...fields }: Draft, presets: readonly LookPreset[]) {
  if (fields.look === undefined) delete fields.look;
  if (!presetName) return fields;
  const preset = presets.find(p => p.name === presetName);
  if (!preset) throw new Error('找不到外观预设「' + presetName + '」');
  return { ...fields, look: preset.look };
}

function organize(records: TaskCard[], ids: readonly string[], name: string, now: number, makeId: () => string) {
  const members = new Set(ids);
  const selected = records.filter(c => members.has(c.id) && !c.deletedAt);
  if (selected.length !== members.size) throw new Error('部分卡片已不存在');
  const layouts = new Map<string, NonNullable<TaskCard['layout']>>();
  for (const page of new Set(selected.map(c => classifyTask(c, now)))) {
    const piles = computePagePiles(records, page, now);
    const destination = piles.find(p => p.name === name);
    const layout = { page, name, pile: destination?.key ?? makeId(), rank: destination?.rank ?? (piles.at(-1)?.rank ?? -1) + 1,
      column: destination?.column ?? 0 };
    for (const card of selected.filter(c => classifyTask(c, now) === page)) layouts.set(card.id, layout);
  }
  return records.map(c => {
    const layout = layouts.get(c.id);
    return layout ? { ...c, layout, updatedAt: new Date(now).toISOString() } : c;
  });
}

function execute(records: TaskCard[], presets: readonly LookPreset[], action: Exclude<AgentAction, RuleAction>, now: number, makeId: () => string) {
  switch (action.type) {
    case 'create_card': {
      const { type, pileName, ...draft } = action;
      void type;
      const added = upsertCard(records, null, resolveFields(draft, presets), { now, makeId });
      return pileName ? organize(added.records, [added.card.id], pileName, now, makeId) : added.records;
    }
    case 'create_deck': {
      let next = records;
      const ids = [];
      const common = resolveFields({ look: action.look, presetName: action.presetName }, presets);
      for (const draft of action.cards) {
        const added = upsertCard(next, null, { ...common, ...resolveFields(draft, presets) }, { now, makeId });
        next = added.records;
        ids.push(added.card.id);
      }
      return organize(next, ids, action.pileName, now, makeId);
    }
    case 'update_card': return upsertCard(records, action.cardId, resolveFields(action.changes, presets), { now }).records;
    case 'postpone_card': return postponeCard(records, action.cardId, action.days, now).records;
    case 'complete_card': return completeCard(records, action.cardId, now).records;
    case 'uncomplete_card': return uncompleteCard(records, action.cardId, now).records;
    case 'soft_delete_card': return softDeleteCard(records, action.cardId, now).records;
    case 'organize_piles': return organize(records, action.cardIds, action.pileName, now, makeId);
  }
}

function describeFields(f: Draft) {
  const look = (l: CardLook) => [THEMES[l.theme].name, PATTERNS[l.pattern], EDITIONS[editionOf(l)]].join('／');
  return [f.title && '「' + f.title + '」', f.start !== undefined && ('开始 ' + (f.start ?? '清空')),
    f.deadline !== undefined && ('截止 ' + (f.deadline ?? '清空')), f.presetName ?? (f.look && look(f.look)),
    f.body !== undefined && ('正文 ' + (f.body || '清空')), f.mood !== undefined && ('心情 ' + (f.mood || '清空')),
    f.place !== undefined && ('地点 ' + (f.place || '清空'))].filter(Boolean).join(' · ');
}
export function describeAgentAction(
  action: AgentAction, records: readonly TaskCard[], rules: readonly { id: string; name: string }[] = [],
): { kind: string; title: string; detail?: string } {
  const cardTitle = (id: string) => records.find(card => card.id === id)?.title ?? '已移除的卡片';
  switch (action.type) {
    case 'delete_generation_rule':
      return { kind: '删除云端规则', title: rules.find(rule => rule.id === action.ruleId)?.name ?? action.ruleId };
    case 'upsert_generation_rule': {
      const rule = action.rule;
      const oldName = rules.find(item => item.id === action.ruleId)?.name;
      return {
        kind: action.ruleId ? '更新云端规则' : '新建云端规则', title: rule.name,
        detail: [rule.enabled ? '启用' : '停用', oldName && oldName !== rule.name && '原名称：' + oldName,
          '适用场景：' + rule.trigger, describeFields({ look: rule.look, presetName: rule.presetName, place: rule.defaultPlace, mood: rule.defaultMood }),
          rule.defaultPileName && '归入「' + rule.defaultPileName + '」', rule.bodyTemplate && '正文模板：' + rule.bodyTemplate,
          rule.instructions && '补充要求：' + rule.instructions].filter(Boolean).join('\n'),
      };
    }
    case 'create_card': {
      const { title, pileName, ...fields } = action;
      return { kind: '新建卡片', title, detail: [describeFields(fields), pileName && '归入「' + pileName + '」'].filter(Boolean).join(' · ') };
    }
    case 'create_deck':
      return { kind: '建立卡摞', title: action.pileName, detail: [
        describeFields({ look: action.look, presetName: action.presetName }), ...action.cards.map(describeFields),
      ].filter(Boolean).join('\n') };
    case 'organize_piles':
      return { kind: '整理卡摞', title: action.pileName, detail: action.cardIds.map(id => '「' + cardTitle(id) + '」').join('、') };
    case 'update_card':
      return { kind: '更新卡片', title: cardTitle(action.cardId), detail: describeFields(action.changes) };
    case 'postpone_card':
      return { kind: '顺延卡片', title: cardTitle(action.cardId), detail: '截止日期推迟 ' + action.days + ' 天' };
    case 'soft_delete_card': return { kind: '删除卡片', title: cardTitle(action.cardId) };
    case 'complete_card': return { kind: '完成卡片', title: cardTitle(action.cardId) };
    case 'uncomplete_card': return { kind: '撤销完成', title: cardTitle(action.cardId) };
  }
}
export function applyAgentProposals(records: readonly TaskCard[], presets: readonly LookPreset[], actions: readonly unknown[], now: number, makeId: () => string) {
  let next = [...records], appliedCount = 0;
  const errors: string[] = [];
  for (const [i, raw] of actions.entries()) {
    try {
      const parsed = AgentActionSchema.safeParse(raw);
      if (!parsed.success) throw new Error('提案参数有误');
      if (isRuleAction(parsed.data)) throw new Error('生成规则需保存到云端');
      next = execute(next, presets, parsed.data, now, makeId);
      appliedCount++;
    } catch (error) {
      errors.push('第 ' + (i + 1) + ' 项：' + (error instanceof Error ? error.message : '未能应用'));
    }
  }
  return { records: next, appliedCount, summary: '已应用 ' + appliedCount + ' 项改动', errors };
}

// Keep unrelated edits. A changed member makes the whole undo stale.
export function undoAgentRound(before: readonly TaskCard[], after: readonly TaskCard[], latest: readonly TaskCard[], now: number) {
  const originals = new Map(before.map(c => [c.id, c]));
  const changed = after.filter(c => originals.get(c.id) !== c);
  const current = new Map(latest.map(c => [c.id, c]));
  const touched = new Set(changed.map(c => c.id));
  const normalized = (c?: TaskCard) => c && JSON.stringify(TaskCardSchema.parse(c));
  if (changed.some(c => normalized(current.get(c.id)) !== normalized(c))) throw new Error('卡片已有新的改动，本轮无法撤销');
  const stamp = new Date(now).toISOString();
  const restored = before.flatMap(old => {
    const card = current.get(old.id);
    return touched.has(old.id) ? [{ ...old, updatedAt: stamp }] : card ? [card] : [];
  });
  return [...restored, ...latest.filter(c => !originals.has(c.id)).map(c =>
    touched.has(c.id) ? { ...c, updatedAt: stamp, deletedAt: stamp } : c)];
}
