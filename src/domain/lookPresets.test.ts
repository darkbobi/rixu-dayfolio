import { describe, expect, it } from 'vitest';
import { initialPresets, LookLibrarySchema, sameLook, saveLookPreset, type LookPreset } from './lookPresets';

const mist: LookPreset = { id: 'one', name: '晨雾', look: { theme: 'blue', edition: 'glass', pattern: 'terrain' } };

describe('命名外观预设', () => {
  it('首次提供六种合法搭配', () => {
    expect(LookLibrarySchema.parse(initialPresets)).toHaveLength(6);
  });
  it('保存完整搭配并按标识编辑，保留已应用的外观', () => {
    const items = saveLookPreset([], { ...mist, name: ' 晨雾 ' });
    const applied = items[0]?.look;
    const changed = saveLookPreset(items, { ...mist, name: '暮色', look: { ...mist.look, theme: 'lilac' } });
    expect(changed).toHaveLength(1);
    expect(changed[0]?.name).toBe('暮色');
    expect(items[0]?.name).toBe('晨雾');
    expect(applied).toEqual(mist.look);
  });
  it('拒绝空名、重名和损坏的存储记录', () => {
    expect(() => saveLookPreset([], { ...mist, name: ' ' })).toThrow();
    expect(() => saveLookPreset([mist], { ...mist, id: 'two' })).toThrow();
    expect(LookLibrarySchema.safeParse([{ ...mist, look: {} }]).success).toBe(false);
  });
  it('未指定版式的旧卡也能识别渐变浮雕预设', () => {
    const look = { theme: 'amber', pattern: 'orbit' } as const;
    expect(sameLook(look, { ...look, edition: 'relief' })).toBe(true);
  });
});
