import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { upsertCard } from '../domain/cards';
import { initialPresets } from '../domain/lookPresets';
import { LocalStorageRepository } from './localRepository';

const repository = new LocalStorageRepository();
const a = { id: crypto.randomUUID(), username: '甲' };
const b = { id: crypto.randomUUID(), username: '乙' };
const card = upsertCard([], null, { title: '个人任务', deadline: '2026-12-01' }).card;
beforeEach(() => {
  const values = new Map<string, string>();
  vi.stubGlobal('window', {
    localStorage: {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
    },
    dispatchEvent: vi.fn(),
  });
});
afterEach(() => vi.unstubAllGlobals());
it('从旧工作台合并，示例与默认外观不会进入请求', () => {
  window.localStorage.setItem('rixu.workbench.v1', JSON.stringify([card]));
  repository.save('sample', [{ ...card, id: 'sample' }]);
  const preset = { id: 'custom', name: '晚风', look: card.look };
  repository.savePreset(preset);
  repository.activate(a);
  expect(repository.request(a.id)).toMatchObject({ cards: [card], presets: [preset], since: null });
  repository.activate(null);
  repository.activate(b);
  expect(repository.request(b.id)).toMatchObject({ cards: [], presets: [], events: [] });
  repository.activate(null);
  repository.activate(a);
  expect(repository.load('personal')).toEqual([card]);
});
it('只确认已发送的事件，保留飞行中的卡片与预设修改', () => {
  repository.activate(a);
  repository.save('personal', [card]);
  const sent = repository.request(a.id);
  const newer = {
    ...card,
    title: '修改中',
    updatedAt: new Date(Date.parse(card.updatedAt) + 1).toISOString(),
  };
  repository.save('personal', [newer]);
  repository.savePreset({ id: 'custom', name: '晨风', look: card.look });
  repository.acknowledge(a.id, sent, { ...sent, serverTime: card.updatedAt });
  const next = repository.request(a.id);
  expect(next.cards).toEqual([newer]);
  expect(next.events.map((event) => event.type)).toEqual(['updated']);
  expect(next.presets).toHaveLength(1);
  expect(repository.loadPresets()).toHaveLength(initialPresets.length + 1);
});
it('覆盖恢复留下墓碑，旧标签页不能误删刚拉取的卡', () => {
  repository.activate(a);
  repository.save('personal', [card]);
  const sent = repository.request(a.id);
  const cloud = { ...card, id: 'cloud' };
  repository.acknowledge(a.id, sent, { ...sent, cards: [cloud], serverTime: card.updatedAt });
  repository.save('personal', [], [card]);
  expect(repository.load('personal')?.find((item) => item.id === cloud.id)).toEqual(cloud);
  expect(repository.request(a.id).events.map((event) => event.type)).toEqual(['deleted']);
});
