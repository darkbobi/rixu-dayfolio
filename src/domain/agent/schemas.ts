import { z } from 'zod';
import { LookLibrarySchema } from '../lookPresets';
import { CardLookSchema, TaskCardSchema, TaskStatusSchema } from '../schemas';
import { GenerationRuleDraftSchema } from './rules';
import { checkSchedule } from '../schedule';

const day = z.iso.date();
const stamp = z.union([day, z.iso.datetime({ local: true, precision: -1 }).refine(s => s.length === 16)]);
const id = z.string().min(1);
const pileName = z.string().trim().min(1).max(40);
const appearance = {
  look: CardLookSchema.strict().optional(),
  presetName: z.string().trim().min(1).max(24).optional(),
};
const fields = z.strictObject({
  title: z.string().trim().min(1).max(100),
  start: stamp.nullable().optional(), deadline: stamp.nullable().optional(),
  body: z.string().max(16000).optional(), mood: z.string().max(32).optional(),
  place: z.string().max(80).optional(), ...appearance,
});
const newCard = fields.refine(f => !checkSchedule(f.start ?? null, f.deadline ?? null), '请提供有效的起止日期');
const target = z.strictObject({ cardId: id });
export const writeTools = {
  upsert_generation_rule: z.strictObject({ ruleId: z.uuid().optional(), rule: GenerationRuleDraftSchema }),
  delete_generation_rule: z.strictObject({ ruleId: z.uuid() }),
  create_card: fields.extend({ pileName: pileName.optional() }).refine(f => !checkSchedule(f.start ?? null, f.deadline ?? null), '请提供有效的起止日期'),
  create_deck: z.strictObject({ pileName, cards: z.array(newCard).min(2).max(30), ...appearance }),
  update_card: target.extend({ changes: fields.partial().refine(f => Object.keys(f).length > 0, '请指定更新内容') }),
  postpone_card: target.extend({ days: z.number().int().min(1).max(3650) }),
  complete_card: target, uncomplete_card: target, soft_delete_card: target,
  organize_piles: z.strictObject({ cardIds: z.array(id).min(1).max(200), pileName }),
};
export const AgentActionSchema = z.discriminatedUnion('type', [
  writeTools.upsert_generation_rule.extend({ type: z.literal('upsert_generation_rule') }),
  writeTools.delete_generation_rule.extend({ type: z.literal('delete_generation_rule') }),
  writeTools.create_card.safeExtend({ type: z.literal('create_card') }),
  writeTools.create_deck.extend({ type: z.literal('create_deck') }),
  writeTools.update_card.extend({ type: z.literal('update_card') }),
  writeTools.postpone_card.extend({ type: z.literal('postpone_card') }),
  target.extend({ type: z.literal('complete_card') }),
  target.extend({ type: z.literal('uncomplete_card') }),
  target.extend({ type: z.literal('soft_delete_card') }),
  writeTools.organize_piles.extend({ type: z.literal('organize_piles') }),
]);
export type AgentAction = z.infer<typeof AgentActionSchema>;
export type AgentProposal = AgentAction;
export type RuleAction = Extract<AgentAction, { type: 'upsert_generation_rule' | 'delete_generation_rule' }>;
export function isRuleAction(action: AgentAction): action is RuleAction {
  return action.type === 'upsert_generation_rule' || action.type === 'delete_generation_rule';
}
export const RangeSchema = z.strictObject({ from: day, to: day }).refine(
  r => r.from <= r.to && Date.parse(r.to) - Date.parse(r.from) <= 30 * 86400000, '请选择最多三十一天的区间');
export const FilterSchema = z.strictObject({ status: TaskStatusSchema.optional(), from: day.optional(),
  to: day.optional(), keyword: z.string().optional(), pileName: pileName.optional() })
  .refine(f => !f.from || !f.to || f.from <= f.to, '结束日期早于开始日期');
export const readTools = { list_cards: FilterSchema, get_card_detail: target, analyze_schedule: RangeSchema };
const proposals = z.array(AgentActionSchema).max(50);
const toolTrace = z.array(z.string().max(300)).max(50);
export const AgentMessageSchema = z.strictObject({ role: z.enum(['user','assistant']),
  content: z.string().min(1).max(16000), proposals: proposals.optional(), toolTrace: toolTrace.optional() });
export const AgentChatRequestSchema = z.strictObject({ messages: z.array(AgentMessageSchema).min(1).max(30),
  scopeDay: day, clientTime: z.iso.datetime({ offset: true }), cards: z.array(TaskCardSchema.strict()), presets: LookLibrarySchema });
export const AgentChatResponseSchema = z.strictObject({ reply: z.string().min(1).max(16000), proposals, toolTrace,
  usage: z.strictObject({ totalTokens: z.number().int().nonnegative() }).optional() });
export const AgentStatusSchema = z.strictObject({ available: z.boolean(), remainingToday: z.number().int().nonnegative().optional() });
export type AgentChatRequest = z.infer<typeof AgentChatRequestSchema>;
export type AgentChatResponse = z.infer<typeof AgentChatResponseSchema>;
