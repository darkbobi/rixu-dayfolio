import { describe, expect, it } from 'vitest';
import { upsertCard } from './cards';
import { initialPresets } from './lookPresets';
import { diffCardEvents, mergeSyncedCards, pickNewerPresets, SyncRequestSchema } from './sync';

const now = Date.UTC(2026, 10, 28);
const card = upsertCard(
  [],
  null,
  { title: '读书', deadline: '2026-11-30' },
  { now, makeId: () => 'one' },
).card;
const later = new Date(now + 1).toISOString();
describe('卡片同步', () => {
  it('按时间合并，冲突时保留墓碑，更新的恢复可覆盖墓碑', () => {
    const deleted = { ...card, deletedAt: card.updatedAt };
    expect(mergeSyncedCards([deleted], [card])).toEqual([deleted]);
    expect(mergeSyncedCards([card], [deleted])).toEqual([deleted]);
    const restored = { ...card, updatedAt: later };
    expect(mergeSyncedCards([restored], [deleted])).toEqual([restored]);
    expect(mergeSyncedCards([deleted], [restored])).toEqual([restored]);
  });
  it('旧预设库无法覆盖新库，显式清空也会同步', () => {
    const old = { presets: initialPresets, presetsUpdatedAt: card.updatedAt };
    const empty = { presets: [], presetsUpdatedAt: later };
    expect(pickNewerPresets(old, empty)).toEqual(empty);
    expect(pickNewerPresets(empty, old)).toEqual(empty);
  });
  it('记录创建、修改、完成、撤回、顺延、删除和恢复', () => {
    const sequence = [
      card,
      { ...card, title: '阅读' },
      { ...card, completed: later },
      card,
      { ...card, deadline: '2026-12-01' },
      { ...card, deletedAt: later },
      card,
    ];
    expect(
      sequence.flatMap((item, i) =>
        diffCardEvents(sequence.slice(Math.max(0, i - 1), i), [item], now + i).map((e) => e.type),
      ),
    ).toEqual(['created', 'updated', 'completed', 'uncompleted', 'postponed', 'deleted', 'restored']);
    expect(diffCardEvents([card], [card], now)).toEqual([]);
    expect(diffCardEvents([card], [], now).map(event=>event.type)).toEqual(['deleted']);
  });
  it('拒绝无效冲突时间', () => {
    expect(
      SyncRequestSchema.safeParse({
        since: null,
        cards: [{ ...card, updatedAt: '坏日期' }],
        presets: [],
        presetsUpdatedAt: null,
        events: [],
      }).success,
    ).toBe(false);
  });
});
