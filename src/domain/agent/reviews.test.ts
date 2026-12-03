import { expect, it } from 'vitest';
import { upsertCard } from '../cards';
import type { CardEvent } from '../sync';
import {
  buildFallbackReviewContent,
  computeReviewMetrics,
  computeReviewPeriod,
  ReviewSettingsSchema,
} from './reviews';

const day = '2026-12-01';
const now = Date.parse('2026-12-01T15:00Z');
const card = (title: string, deadline: string) =>
  upsertCard(
    [],
    null,
    { title, deadline, mood: '专注', place: '书房', weather: '晴' },
    { now: Date.parse('2026-11-30T16:01Z') },
  ).card;
const event = (cardId: string, type: CardEvent['type'], at: string): CardEvent => ({
  id: crypto.randomUUID(),
  cardId,
  type,
  at,
  title: '读书',
});
it('按用户当地日期划分周一至周日、跨年和闰月', () => {
  const clock = Date.parse('2024-12-29T16:30Z');
  expect(computeReviewPeriod('weekly', clock, 'Asia/Shanghai')).toEqual({
    periodStart: '2024-12-30',
    periodEnd: '2025-01-05',
  });
  expect(computeReviewPeriod('daily', clock, 'America/Los_Angeles').periodStart).toBe('2024-12-29');
  expect(computeReviewPeriod('monthly', Date.parse('2024-03-01T01:00Z'), 'America/New_York').periodEnd).toBe(
    '2024-02-29',
  );
  expect(ReviewSettingsSchema.safeParse({ timezone: '未知时区' }).success).toBe(false);
});
it('按不同卡片统计完成率，按事件统计顺延与高峰时段，按卡汇总生活记录', () => {
  const a = { ...card('读书', day), completed: '2026-12-01T07:00:00Z' };
  const b = card('锻炼', '2026-11-30');
  const c = { ...card('散步', day), place: '公园', deletedAt: '2026-12-01T09:00:00Z' };
  const delay = event(b.id, 'postponed', '2026-11-30T17:00:00Z');
  const events = [
    delay,
    delay,
    event(b.id, 'postponed', '2026-12-01T03:00:00Z'),
    event(b.id, 'postponed', '2026-11-30T15:59:00Z'),
    event(a.id, 'completed', '2026-12-01T06:05:00Z'),
    event(a.id, 'completed', '2026-12-01T07:00:00Z'),
  ];
  const metrics = computeReviewMetrics([a, b, c], events, day, day, now);
  expect(metrics).toMatchObject({
    createdCount: 3,
    completedCount: 1,
    deletedCount: 1,
    completionRate: 33,
    lateCount: 1,
    postponedCount: 2,
    peakHours: ['14:00-16:00'],
    stalledCards: [{ cardId: b.id, postponeCount: 2, isLate: true }],
    contextHighlights: {
      mood: [{ value: '专注', count: 3 }],
      weather: [{ value: '晴', count: 3 }],
      place: [
        { value: '书房', count: 2 },
        { value: '公园', count: 1 },
      ],
    },
  });
});
it('夏令时回拨前完成的卡也计入回拨后的当日复盘', () => {
  const completed = '2026-11-01T05:50:00Z';
  const task = { ...card('散步','2026-10-31'), createdAt: '2026-10-30T00:00:00Z', completed };
  const m = computeReviewMetrics([task], [event(task.id, 'completed', completed)], '2026-11-01','2026-11-01',
    Date.parse('2026-11-01T06:10:00Z'), 'America/New_York');
  expect(m).toMatchObject({completedCount:1,lateCount:0,peakHours:['00:00-02:00']});
});
it('旧偏好默认关闭推送，拒绝不安全的地址与空启用配置',()=>{
  expect(ReviewSettingsSchema.parse({})).toMatchObject({webhookEnabled:false,webhookUrl:'',webhookProvider:'feishu'});
  for(const webhookUrl of ['', 'http://example.org', 'https://user:pass@example.org', '无效地址'])
    expect(ReviewSettingsSchema.safeParse({webhookEnabled:true,webhookUrl}).success).toBe(false);
  expect(ReviewSettingsSchema.safeParse({webhookEnabled:true,webhookUrl:'https://example.org/notify'}).success).toBe(true);
});
it('空周期有完整的保底复盘，空数据不推断个人习惯', () => {
  const metrics = computeReviewMetrics([], [], day, day, now);
  expect(metrics).toMatchObject({ completionRate: 0, completedCount: 0, peakHours: [], stalledCards: [] });
  expect(buildFallbackReviewContent('daily', day, day, metrics)).toMatchObject({
    kind: 'daily',
    mode: 'stats_only',
    metrics,
    proposals: [],
  });
});
