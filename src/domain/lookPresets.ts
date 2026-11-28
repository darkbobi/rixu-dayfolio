import { z } from 'zod';
import { CardLookSchema, type CardLook } from './schemas';
import { editionOf } from './schedule';

export const LookPresetSchema = z.object({
  id: z.string().min(1),
  name: z.string().trim().min(1, '请给预设起个名字').max(24, '名称最多二十四个字'),
  look: CardLookSchema,
});
export type LookPreset = z.infer<typeof LookPresetSchema>;

export const LookLibrarySchema = z.array(LookPresetSchema).refine(
  (items) => new Set(items.map((item) => item.id)).size === items.length &&
    new Set(items.map((item) => item.name)).size === items.length,
  '预设名称或标识重复',
);

export const initialPresets: LookPreset[] = [
  { id: 'wheat', name: '麦浪', look: { theme: 'amber', edition: 'relief', pattern: 'orbit' } },
  { id: 'gilded', name: '流金', look: { theme: 'cream', edition: 'gilt', pattern: 'bloom' } },
  { id: 'mist', name: '晨雾', look: { theme: 'blue', edition: 'glass', pattern: 'terrain' } },
  { id: 'gallery', name: '草木展签', look: { theme: 'sage', edition: 'grid', pattern: 'orbit' } },
  { id: 'ticket', name: '晚场票根', look: { theme: 'coral', edition: 'ticket', pattern: 'terrain' } },
  { id: 'night', name: '夜航', look: { theme: 'lilac', edition: 'foil', pattern: 'orbit' } },
];

export function sameLook(a: CardLook, b: CardLook) {
  return a.theme === b.theme && a.pattern === b.pattern && editionOf(a) === editionOf(b);
}

export class PresetNameError extends Error {}

export function saveLookPreset(items: readonly LookPreset[], draft: LookPreset): LookPreset[] {
  if (!draft.name.trim()) throw new PresetNameError('请给预设起个名字');
  const preset = LookPresetSchema.parse(draft);
  if (items.some((item) => item.id !== preset.id && item.name === preset.name)) {
    throw new PresetNameError('这个名称已经用过了，请换一个');
  }
  return items.some((item) => item.id === preset.id)
    ? items.map((item) => item.id === preset.id ? preset : item)
    : [...items, preset];
}
