import { expect, it } from 'vitest';
import { upsertCard, visibleCards } from '../cards';
import { initialPresets } from '../lookPresets';
import { diffCardEvents } from '../sync';
import { applyAgentProposals, undoAgentRound } from './executor';
import { analyzeSchedule, buildWorkspaceContext, getCardDetail, listCards } from './tools';

const day = '2026-11-30', now = Date.parse(day + 'T12:00');
const create = (title: string, from: string, to: string) => upsertCard([], null, {
  title, body: '一段私人的笔记', start: day + 'T' + from, deadline: day + 'T' + to,
}, { now }).card;
const a = create('读书', '09:00', '11:00'), b = create('散步', '10:00', '11:30'), c = create('午饭', '11:30', '12:30');
const cards = [a,b,c];
const apply = (actions: unknown[]) => applyAgentProposals(cards, initialPresets, actions, now, () => crypto.randomUUID());
it('组合检索、完整详情和精简索引', () => {
  const old = { ...c, completed: '2025-01-01', updatedAt: '2025-01-01' };
  const pile = { ...a, layout: { page: 'late' as const, pile: 'x', name: '日常', rank: 0 } };
  const records = [pile, b, old, { ...b, id: 'deleted', deletedAt: day }];
  expect(listCards(records, { status: 'late', keyword: '笔记', pileName: '日常', from: day, to: day }, now)).toMatchObject([{ id: a.id }]);
  expect(getCardDetail(records, a.id, now)?.body).toBe(a.body);
  expect(getCardDetail(records, 'deleted', now)).toBeNull();
  const context = buildWorkspaceContext(records, initialPresets, now);
  expect(context.cards.map(row => row.id)).toEqual([a.id, b.id]);
  expect(JSON.stringify(context)).not.toContain(a.body);
  expect(context.presets).toHaveLength(initialPresets.length);
});
it('相交时段与相接时段、空闲日和逾期积压', () => {
  const report = analyzeSchedule(cards, { from: day, to: '2026-12-01' }, now);
  expect(report.overdueCount).toBe(2);
  expect(report.days[0]).toMatchObject({ count: 3, conflicts: [{cardIds: [a.id,b.id]}],
    freeWindows: [{from: day+'T00:00', to: day+'T09:00'}, {from: day+'T12:30', to: day+'T24:00'}] });
  expect(report.days[1]?.count).toBe(0);
});
it('建单卡、拆卡、修改和理摞，经确认后可整轮撤销', () => {
  const result = apply([
    { type: 'create_card', title: '抄写', deadline: day, presetName:'晨雾' },
    { type: 'create_deck', pileName:'写作', presetName:'草木展签', cards: ['提纲','初稿'].map(title => ({title, deadline:day})) },
    { type: 'update_card', cardId:a.id, changes:{title:'重读', place:'家'} },
    { type: 'postpone_card', cardId:b.id, days:2 },
    { type: 'organize_piles', cardIds:[b.id,c.id], pileName:'生活' },
    { type: 'complete_card', cardId:a.id }, { type:'uncomplete_card', cardId:a.id },
    { type:'soft_delete_card', cardId:c.id },
  ]);
  expect(result.errors).toEqual([]);
  expect(result.appliedCount).toBe(8);
  expect(result.records.filter(c => c.layout?.name === '写作')).toMatchObject([{look:{theme:'sage'}},{look:{theme:'sage'}}]);
  expect(new Set(result.records.filter(c => c.layout?.name === '生活').map(c => c.layout?.pile)).size).toBe(1);
  const unrelated = create('新收到', '15:00', '16:00');
  const undone = undoAgentRound(cards, result.records, [...result.records, unrelated], now + 1000);
  expect(visibleCards(undone).map(c => c.title)).toEqual([...cards, unrelated].map(c => c.title));
  expect(undone[0]?.place).toBeUndefined();
  expect(diffCardEvents(result.records, undone, now+1000).filter(e => e.type === 'deleted')).toHaveLength(3);
  expect(() => undoAgentRound(cards,result.records,[],now)).toThrow();
});
it('逐项拒绝非法参数或已失效目标，拆卡中途失败时不落半摞', () => {
  const plainDeck = apply([{type:'create_deck', pileName:'新目标', cards:['一','二'].map(title => ({title,deadline:day}))}]);
  expect(plainDeck.records.slice(-2).map(c => c.look.theme)).toEqual(['amber','amber']);
  const result = apply([{type:'postpone_card', cardId:a.id, days:-1},
    {type:'complete_card', cardId:b.id, extra:true},
    {type:'update_card',cardId:a.id,changes:{deadline:'2026-02-31'}},
    {type:'create_deck',pileName:'计划',cards:[{title:'一',deadline:day},{title:'二',deadline:day,presetName:'不存在'}]},
    {type:'soft_delete_card',cardId:'missing'}]);
  expect(result.errors).toHaveLength(5);
  expect(result.records).toEqual(cards);
});
