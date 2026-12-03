import { z } from 'zod';
import { CardLookSchema } from '../schemas';

export const MAX_GENERATION_RULES = 30;
const shortName = z.string().trim().min(1).max(24);
const defaults = {
  presetName: shortName,
  look: CardLookSchema.strict(),
  defaultPileName: z.string().trim().min(1).max(40),
  bodyTemplate: z.string().max(1000),
  defaultPlace: z.string().max(80),
  defaultMood: z.string().max(32),
  instructions: z.string().max(300),
};
const required = z.strictObject({
  name: shortName,
  trigger: z.string().trim().min(1).max(120),
  enabled: z.boolean(),
});
export const GenerationRuleDraftSchema = required.extend(z.strictObject(defaults).partial().shape);
export const GenerationRuleSchema = GenerationRuleDraftSchema.extend({
  id: z.uuid(),
  updatedAt: z.iso.datetime({ offset: true }),
});
export const GenerationRuleListSchema = z.array(GenerationRuleSchema).max(MAX_GENERATION_RULES);
export const RuleUpdateSchema = required.partial().extend({
  presetName: defaults.presetName.nullish(), look: defaults.look.nullish(),
  defaultPileName: defaults.defaultPileName.nullish(), bodyTemplate: defaults.bodyTemplate.nullish(),
  defaultPlace: defaults.defaultPlace.nullish(), defaultMood: defaults.defaultMood.nullish(),
  instructions: defaults.instructions.nullish(),
}).refine(patch => Object.keys(patch).length > 0, '请选择需要修改的内容');
export type GenerationRule = z.infer<typeof GenerationRuleSchema>;
export type GenerationRuleDraft = z.infer<typeof GenerationRuleDraftSchema>;
export type RuleUpdate = z.infer<typeof RuleUpdateSchema>;

// An edit replaces the displayed defaults. A toggle only sends the enabled flag.
export function replaceRuleFields(draft: GenerationRuleDraft): RuleUpdate {
  return { ...draft, presetName: draft.presetName ?? null, look: draft.look ?? null,
    defaultPileName: draft.defaultPileName ?? null, bodyTemplate: draft.bodyTemplate ?? null,
    defaultPlace: draft.defaultPlace ?? null, defaultMood: draft.defaultMood ?? null,
    instructions: draft.instructions ?? null };
}
