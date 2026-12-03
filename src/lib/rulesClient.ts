import { z } from 'zod';
import { GenerationRuleDraftSchema, GenerationRuleListSchema, RuleUpdateSchema,
  type GenerationRuleDraft, type RuleUpdate } from '@/domain/agent/rules';
import { call } from './syncClient';

const route = (id: string) => {
  if (!z.uuid().safeParse(id).success) throw new Error('规则标识有误，请刷新列表。');
  return 'rules/' + id;
};
export function listRules(account: string, signal?: AbortSignal) {
  return call('rules', GenerationRuleListSchema, undefined, account, signal);
}
export function createRule(account: string, draft: GenerationRuleDraft) {
  const parsed = GenerationRuleDraftSchema.safeParse(draft);
  if (!parsed.success) throw new Error('请检查规则名称、适用场景及各字段长度。');
  return call('rules', GenerationRuleListSchema, parsed.data, account);
}
export function updateRule(account: string, id: string, patch: RuleUpdate) {
  const parsed = RuleUpdateSchema.safeParse(patch);
  if (!parsed.success) throw new Error('规则内容有误，请检查后重试。');
  return call(route(id), GenerationRuleListSchema, parsed.data, account, undefined, undefined, 'PUT');
}
export function deleteRule(account: string, id: string) {
  return call(route(id), GenerationRuleListSchema, undefined, account, undefined, undefined, 'DELETE');
}
