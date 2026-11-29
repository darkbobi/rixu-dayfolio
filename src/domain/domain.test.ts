import { describe, expect, it } from 'vitest';
import { executeAssistantCommand } from './assistant';
import { mergeImportedCards, parseBackupJson, serializeBackup } from './backup';
import {
  completeCard,
  filterCards,
  postponeCard,
  restoreCard,
  seedSampleCards,
  softDeleteCard,
  uncompleteCard,
  upsertCard,
  visibleCards,
} from './cards';
import { applyPlacement, computePagePiles, pilesInColumn, renamePile } from './piles';
import { checkSchedule, classifyTask } from './schedule';
import { migrateRawRecords } from '../storage/migrate';

const FIXED_NOW = new Date('2026-11-25T12:00:00').getTime();

function makeIdSeq() {
  let n = 0;
  return () => `id-${++n}`;
}

describe('schedule', () => {
  it('validates schedule boundaries correctly', () => {
    expect(checkSchedule(null, null)).toBe('请填写开始时间或截止日期。');
    expect(checkSchedule('2026-11-26T10:00', '2026-11-25')).toBe('截止不能早于开始时间。');
    expect(checkSchedule('2026-11-25T14:00', '2026-11-25T12:00')).toBe('截止不能早于开始时间。');
    expect(checkSchedule('2026-11-25T10:00', '2026-11-25')).toBe('');
    expect(checkSchedule('2026-11-25T10:00', '2026-11-25T18:00')).toBe('');
  });

  it('classifies tasks into active, late, and done', () => {
    expect(classifyTask({ completed: '2026-11-25T10:00:00.000Z', deadline: '2026-11-20' }, FIXED_NOW)).toBe('done');
    expect(classifyTask({ completed: null, deadline: null }, FIXED_NOW)).toBe('active');
    expect(classifyTask({ completed: null, deadline: '2026-11-25' }, FIXED_NOW)).toBe('active');
    expect(classifyTask({ completed: null, deadline: '2026-11-24' }, FIXED_NOW)).toBe('late');
    expect(classifyTask({ completed: null, deadline: '2026-11-25T11:59' }, FIXED_NOW)).toBe('late');
    expect(classifyTask({ completed: null, deadline: '2026-11-25T12:01' }, FIXED_NOW)).toBe('active');
  });
});

describe('cards lifecycle', () => {
  it('supports create, complete, uncomplete, soft-delete, and restore', () => {
    const makeId = makeIdSeq();
    const created = upsertCard(
      [],
      null,
      {
        title: '整理周报',
        start: '2026-11-25T14:00',
        deadline: '2026-11-25T18:00',
        body: '汇总本周进度',
        mood: '专注中',
      },
      { now: FIXED_NOW, makeId },
    );

    expect(created.card.serial).toBe(1);
    expect(created.card.schemaVersion).toBe(2);
    expect(created.card.deletedAt).toBeNull();
    expect(created.records).toHaveLength(1);

    const done = completeCard(created.records, created.card.id, FIXED_NOW + 1000);
    expect(done.card.completed).not.toBeNull();
    expect(classifyTask(done.card, FIXED_NOW + 1000)).toBe('done');

    const undone = uncompleteCard(done.records, created.card.id, FIXED_NOW + 2000);
    expect(undone.card.completed).toBeNull();
    expect(classifyTask(undone.card, FIXED_NOW + 2000)).toBe('active');

    const removed = softDeleteCard(undone.records, created.card.id, FIXED_NOW + 3000);
    expect(visibleCards(removed.records)).toHaveLength(0);
    expect(removed.deleted.deletedAt).not.toBeNull();

    const restored = restoreCard(removed.records, created.card.id, FIXED_NOW + 4000);
    expect(visibleCards(restored.records)).toHaveLength(1);
    expect(restored.restored.deletedAt).toBeNull();
  });
});

describe('piles placement', () => {
  it('自定义摞名随备份和整摞移动保留，拆出的卡可独立命名', () => {
    const cards = seedSampleCards(FIXED_NOW);
    const pile = computePagePiles(cards, 'active', FIXED_NOW).find(item => item.cards.length > 1)!;
    const first = pile.cards[0]!;
    const named = renamePile(cards, 'active', pile.key, '  读书会  ', FIXED_NOW);
    const restored = parseBackupJson(serializeBackup(named));
    const moved = applyPlacement(restored, 'active', first.id, pile.key, { mode: 'place', whole: true, column: 1 }, FIXED_NOW);
    expect(moved.find(card => card.id === first.id)?.layout).toMatchObject({ name: '读书会', column: 1 });
    const split = applyPlacement(moved, 'active', first.id, pile.key, { mode: 'place', whole: false, column: 0 }, FIXED_NOW);
    expect(split.find(card => card.id === first.id)?.layout?.name).toBeUndefined();
    expect(computePagePiles(split, 'active', FIXED_NOW).find(item => item.key === pile.key)?.name).toBe('读书会');
  });

  it('筛选时从左列开始交替摆放，清除筛选后使用原列', () => {
    const piles = ['甲', '乙', '丙'].map((key, rank) => ({ key, rank, column: 1 as const, cards: [] }));
    expect(pilesInColumn(piles, 0, true)).toEqual([piles[0], piles[2]]);
    expect(pilesInColumn(piles, 1, true)).toEqual([piles[1]]);
    expect(pilesInColumn(piles, 0, false)).toEqual([]);
    expect(pilesInColumn(piles, 1, false)).toEqual(piles);
  });

  it('stacks two cards into one pile and splits a card back out', () => {
    const makeId = makeIdSeq();
    const r1 = upsertCard(
      [],
      null,
      { title: '任务甲', start: '2026-11-25T14:00', deadline: '2026-11-26' },
      { now: FIXED_NOW, makeId },
    );
    const r2 = upsertCard(
      r1.records,
      null,
      { title: '任务乙', start: '2026-11-25T15:00', deadline: '2026-11-26' },
      { now: FIXED_NOW, makeId },
    );

    const beforePiles = computePagePiles(r2.records, 'active', FIXED_NOW);
    expect(beforePiles).toHaveLength(2);

    const sourcePile = beforePiles.find((p) => p.cards.some((c) => c.id === r2.card.id))!;
    const targetPile = beforePiles.find((p) => p.cards.some((c) => c.id === r1.card.id))!;

    const merged = applyPlacement(
      r2.records,
      'active',
      r2.card.id,
      sourcePile.key,
      { mode: 'insert', key: targetPile.key, targetId: r1.card.id, after: true },
      FIXED_NOW + 1000,
      makeId,
    );
    const mergedPiles = computePagePiles(merged, 'active', FIXED_NOW + 1000);
    expect(mergedPiles).toHaveLength(1);
    expect(mergedPiles[0]?.cards.map((c) => c.id)).toEqual([r1.card.id, r2.card.id]);

    const split = applyPlacement(
      merged,
      'active',
      r2.card.id,
      mergedPiles[0]!.key,
      { mode: 'place', column: 1, whole: false },
      FIXED_NOW + 2000,
      makeId,
    );
    const splitPiles = computePagePiles(split, 'active', FIXED_NOW + 2000);
    expect(splitPiles).toHaveLength(2);
  });
});

describe('migration and backup', () => {
  it('losslessly migrates legacy v1 records into schema v2', () => {
    const legacy = [
      {
        id: 'legacy-1',
        serial: 1,
        title: '旧版卡片',
        start: '2026-11-25T09:00',
        deadline: '2026-11-25T18:00',
        body: '保留旧数据',
        look: { theme: 'sage', pattern: 'terrain' },
        completed: null,
      },
    ];
    const migrated = migrateRawRecords(legacy, FIXED_NOW);
    expect(migrated).toHaveLength(1);
    expect(migrated[0]?.schemaVersion).toBe(2);
    expect(migrated[0]?.deletedAt).toBeNull();
    expect(migrated[0]?.createdAt).toBeTruthy();
  });

  it('exports, parses, and merges backups safely', () => {
    const sample = seedSampleCards(FIXED_NOW, makeIdSeq());
    const json = serializeBackup(sample, FIXED_NOW);
    const parsed = parseBackupJson(json, FIXED_NOW);
    expect(parsed).toHaveLength(sample.length);

    const extra = upsertCard(
      [],
      null,
      { title: '本地新增', start: '2026-11-26T10:00', deadline: null },
      { now: FIXED_NOW, makeId: () => 'local-only-id' },
    ).records;

    const merged = mergeImportedCards(extra, parsed, 'merge', FIXED_NOW);
    expect(merged).toHaveLength(sample.length + 1);

    const replaced = mergeImportedCards(extra, parsed, 'replace', FIXED_NOW);
    expect(replaced).toHaveLength(sample.length);
  });
});

describe('assistant commands', () => {
  it('executes add, rename, note, complete, uncomplete, and delete commands', () => {
    const makeId = makeIdSeq();
    const added = executeAssistantCommand([], '新增 15:00 写测试', '2026-11-25', FIXED_NOW, makeId);
    expect(added.mutated).toBe(true);
    expect(visibleCards(added.records)).toHaveLength(1);

    const renamed = executeAssistantCommand(added.records, '改名 写测试 为 补齐单测', '2026-11-25', FIXED_NOW, makeId);
    expect(renamed.mutated).toBe(true);
    expect(visibleCards(renamed.records)[0]?.title).toBe('补齐单测');

    const noted = executeAssistantCommand(
      renamed.records,
      '改正文 补齐单测 为 覆盖核心领域逻辑',
      '2026-11-25',
      FIXED_NOW,
      makeId,
    );
    expect(visibleCards(noted.records)[0]?.body).toBe('覆盖核心领域逻辑');

    const completed = executeAssistantCommand(noted.records, '完成 补齐单测', '2026-11-25', FIXED_NOW, makeId);
    expect(visibleCards(completed.records)[0]?.completed).not.toBeNull();

    const undone = executeAssistantCommand(completed.records, '撤销完成 补齐单测', '2026-11-25', FIXED_NOW, makeId);
    expect(visibleCards(undone.records)[0]?.completed).toBeNull();

    const deleted = executeAssistantCommand(undone.records, '删除 补齐单测', '2026-11-25', FIXED_NOW, makeId);
    expect(visibleCards(deleted.records)).toHaveLength(0);
  });
});

describe('筛选和顺延', () => {
  const { card } = upsertCard([], null, { title: 'Alpha', deadline: '2026-11-24' }, { now: FIXED_NOW });

  it.each(['title', 'body', 'mood', 'weather', 'place'])('匹配字段 %s，支持组合筛选', (field) => {
    const match = { ...card, [field]: 'A Studio', start: '2026-11-25T08:00' };
    const due = { ...card, deadline: '2026-11-25' };
    expect(filterCards([card, due, match], '  TUD ', true, FIXED_NOW)).toEqual([match]);
    expect(filterCards([card, due, match], '', true, FIXED_NOW)).toEqual([due, match]);
    expect(filterCards([card], ' alpha ', false, FIXED_NOW)).toEqual([card]);
  });

  it('顺延全天截止，逾期任务回到待办', () => {
    const next = postponeCard([card], card.id, 1, FIXED_NOW + 1000).card;
    expect(next.deadline).toBe('2026-11-26');
    expect(next.start).toBeNull();
    expect(next.updatedAt).toBe(new Date(FIXED_NOW + 1000).toISOString());
    expect(classifyTask(next, FIXED_NOW)).toBe('active');
  });

  it('自定义天数可跨年并保留原截止时刻', () => {
    const next = postponeCard([{ ...card, deadline: '2026-11-24T17:45' }], card.id, 40, FIXED_NOW).card;
    expect(next.deadline).toBe('2027-01-04T17:45');
  });

  it.each([0, -1, 1.5, NaN, Infinity, Number.MAX_SAFE_INTEGER])('拒绝无效天数 %s', (days) => {
    expect(() => postponeCard([card], card.id, days, FIXED_NOW)).toThrow();
  });

  it.each([
    ['2026-12-10T09:15', '2026-12-02T09:15', '2026-12-02T09:15'],
    ['2026-12-10', '2026-12-02', '2026-12-02T18:00'],
    [null, '2026-12-02', '2026-12-02T18:00'],
  ] as const)('跨月并校正开始时间 %s', (old, deadline, start) => {
    const next = postponeCard([{ ...card, start: '2026-12-08T18:00', deadline: old }], card.id, 7, FIXED_NOW).card;
    expect(next.deadline).toBe(deadline);
    expect(next.start).toBe(start);
    expect(checkSchedule(next.start, next.deadline)).toBe('');
  });
});
