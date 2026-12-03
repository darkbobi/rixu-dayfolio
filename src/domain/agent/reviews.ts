import { z } from 'zod';
import type { TaskCard } from '../schemas';
import type { CardEvent } from '../sync';
import { AgentActionSchema, isRuleAction } from './schemas';

export const ReviewKindSchema = z.enum(['daily', 'weekly', 'monthly']);
export type ReviewKind = z.infer<typeof ReviewKindSchema>;
export const reviewLabels = { daily: '日复盘', weekly: '周复盘', monthly: '月复盘' };
const count = z.number().int().nonnegative();
const text = z.string().trim().min(1).max(1200);
const frequency = z.array(z.strictObject({ value: z.string(), count })).max(3);
export const ReviewMetricsSchema = z.strictObject({
  createdCount: count,
  completedCount: count,
  lateCount: count,
  postponedCount: count,
  deletedCount: count,
  completionRate: count.max(100),
  stalledCards: z
    .array(
      z.strictObject({ cardId: z.string(), title: z.string(), postponeCount: count, isLate: z.boolean() }),
    )
    .max(5),
  peakHours: z.array(z.string()).max(3),
  contextHighlights: z.strictObject({ mood: frequency, weather: frequency, place: frequency }),
});
export type ReviewMetrics = z.infer<typeof ReviewMetricsSchema>;
export const ReviewNarrativeSchema = z.strictObject({
  title: z.string().trim().min(1).max(40),
  summary: z.array(text).min(2).max(4),
  highlights: z.array(text).max(5),
  frictionPoints: z.array(text).max(5),
  memoryNotes: z.array(text).min(1).max(3),
});
export const ReviewContentSchema = ReviewNarrativeSchema.extend({
  kind: ReviewKindSchema,
  metrics: ReviewMetricsSchema,
  mode: z.enum(['llm', 'stats_only']),
  proposals: z
    .array(AgentActionSchema.refine((action) => !isRuleAction(action)))
    .max(10)
    .default([]),
});
export const ReviewRecordSchema = z.strictObject({
  id: z.uuid(),
  periodStart: z.iso.date(),
  periodEnd: z.iso.date(),
  createdAt: z.iso.datetime({ offset: true }),
  content: ReviewContentSchema,
});
export type ReviewRecord = z.infer<typeof ReviewRecordSchema>;
export const ReviewListSchema = z.array(ReviewRecordSchema).max(30);
export const GenerateReviewSchema = z.strictObject({ kind: ReviewKindSchema, date: z.iso.date().optional() });
export const DeletedReviewSchema = z.strictObject({ id: z.uuid() });
const hour = z.number().int().min(0).max(23);
export const WebhookUrlSchema = z.string().trim().max(500).pipe(z.url({protocol:/^https$/})).refine(raw=>{
  try {
    const url=new URL(raw);
    return !url.username && !url.password && !url.hash;
  } catch { return false; }
},'请使用不带账户信息的 HTTPS 地址');
export const WebhookTestSchema=z.strictObject({message:z.string().min(1)});
export const ReviewSettingsSchema = z.strictObject({
  webhookEnabled:z.boolean().default(false),
  webhookProvider:z.enum(['feishu','dingtalk','wecom','generic']).default('feishu'),
  webhookUrl:z.string().trim().pipe(z.union([z.literal(''),WebhookUrlSchema])).default(''),
  dailyEnabled: z.boolean().default(false),
  dailyHour: hour.default(22),
  weeklyEnabled: z.boolean().default(false),
  weeklyDayOfWeek: z.number().int().min(0).max(6).default(0),
  weeklyHour: hour.default(21),
  timezone: z
    .string()
    .min(1)
    .max(80)
    .regex(/^[A-Za-z]/, '请填写地区时区，例如 Asia/Shanghai')
    .refine((zone) => {
      try {
        new Intl.DateTimeFormat('en', { timeZone: zone });
        return true;
      } catch {
        return false;
      }
    }, '请填写有效时区')
    .default('Asia/Shanghai'),
}).refine(settings=>!settings.webhookEnabled || !!settings.webhookUrl, '请填写推送地址');
export type ReviewSettings = z.infer<typeof ReviewSettingsSchema>;

function formatter(zone: string) {
  return new Intl.DateTimeFormat('sv-SE', {
    timeZone: zone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });
}
export function localReviewTime(now: number, timezone: string) {
  return formatter(timezone).format(now).replace(' ', 'T');
}
export function reviewPeriodForDay(kind: ReviewKind, day: string) {
  const start = new Date(z.iso.date().parse(day) + 'T00:00:00Z');
  const end = new Date(start);
  if (kind === 'weekly') {
    start.setUTCDate(start.getUTCDate() - ((start.getUTCDay() + 6) % 7));
    end.setTime(start.getTime() + 6 * 86400000);
  } else if (kind === 'monthly') {
    start.setUTCDate(1);
    end.setUTCMonth(end.getUTCMonth() + 1, 0);
  }
  return { periodStart: start.toISOString().slice(0, 10), periodEnd: end.toISOString().slice(0, 10) };
}
export function computeReviewPeriod(kind: ReviewKind, now: number, timezone: string) {
  return reviewPeriodForDay(kind, localReviewTime(now, timezone).slice(0, 10));
}

// The cohort includes cards touched, scheduled or overdue in the period. Completion means
// at least one recorded completion, so repeated completions do not inflate the rate.
export function reviewActivity(
  cards: readonly TaskCard[],
  events: readonly CardEvent[],
  periodStart: string,
  periodEnd: string,
  now: number,
  timezone = 'Asia/Shanghai',
) {
  const clock = formatter(timezone);
  const local = (instant: number | string) => {
    // Older backups may contain a local calendar date or a wall-clock completion stamp.
    if (typeof instant === 'string' && /^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}(?::\d{2})?)?$/.test(instant))
      return instant;
    const epoch = typeof instant === 'number' ? instant : Date.parse(instant);
    return Number.isFinite(epoch) ? clock.format(epoch).replace(' ', 'T') : '';
  };
  const current = local(now);
  const cutoff = current.slice(0, 10) <= periodEnd ? current : periodEnd + 'T23:59:59';
  const inPeriod = (stamp: string) =>
    stamp >= periodStart && stamp <= cutoff && stamp.slice(0, 10) <= periodEnd;
  const asOfCutoff = (stamp: string) => {
    const wall = local(stamp);
    if (wall.slice(0, 10) > periodEnd || !wall) return false;
    return /(?:Z|[+-]\d{2}:\d{2})$/i.test(stamp) ? Date.parse(stamp) <= now : wall <= cutoff;
  };
  const created = new Set<string>(),
    completed = new Set<string>(),
    deleted = new Set<string>(),
    cohort = new Set<string>();
  const delays = new Map<string, number>(),
    hours = new Map<number, number>();
  const seen = new Set<string>();
  let postponedCount = 0;
  for (const event of events) {
    if (seen.has(event.id) || Date.parse(event.at) > now) continue;
    const stamp = local(event.at);
    // Absolute time was checked above. Comparing wall-clock minutes here would
    // discard real events during the repeated hour at the end of daylight saving.
    if (stamp.slice(0, 10) < periodStart || stamp.slice(0, 10) > periodEnd) continue;
    seen.add(event.id);
    cohort.add(event.cardId);
    if (event.type === 'created') created.add(event.cardId);
    if (event.type === 'deleted') deleted.add(event.cardId);
    if (event.type === 'postponed') {
      postponedCount++;
      delays.set(event.cardId, (delays.get(event.cardId) ?? 0) + 1);
    }
    if (event.type === 'completed') {
      completed.add(event.cardId);
      const bucket = Math.floor(Number(stamp.slice(11, 13)) / 2) * 2;
      hours.set(bucket, (hours.get(bucket) ?? 0) + 1);
    }
  }
  let lateCount = 0;
  const stalled = [];
  const periodCards: TaskCard[] = [];
  for (const card of cards) {
    const born = local(card.createdAt);
    if (!asOfCutoff(card.createdAt) || current.slice(0, 10) < periodStart) continue;
    const finished = card.completed && asOfCutoff(card.completed) ? local(card.completed) : '';
    const removed = card.deletedAt && asOfCutoff(card.deletedAt) ? local(card.deletedAt) : '';
    if (born >= periodStart) created.add(card.id);
    if (finished >= periodStart) completed.add(card.id);
    if (removed >= periodStart) deleted.add(card.id);
    const due =
      card.deadline?.length === 10
        ? card.deadline + 'T23:59:59'
        : card.deadline?.length === 16
          ? card.deadline + ':00'
          : card.deadline;
    const late =
      !!due && due < cutoff && !finished && !removed;
    if (late) lateCount++;
    const postponeCount = delays.get(card.id) ?? 0;
    if ((late || postponeCount) && !removed)
      stalled.push({ cardId: card.id, title: card.title, postponeCount, isLate: late, deadline: due ?? '' });
    if (removed && removed < periodStart && !cohort.has(card.id)) continue;
    const spansPeriod =
      !!card.start && !!card.deadline && card.start <= cutoff && card.deadline >= periodStart;
    if (
      spansPeriod ||
      late ||
      created.has(card.id) ||
      completed.has(card.id) ||
      deleted.has(card.id) ||
      cohort.has(card.id) ||
      (card.start && inPeriod(card.start)) ||
      (card.deadline && inPeriod(card.deadline))
    ) {
      cohort.add(card.id);
      periodCards.push(card);
    }
  }
  const top = (field: 'mood' | 'weather' | 'place') => {
    const values = new Map<string, number>();
    for (const card of periodCards) {
      const value = card[field]?.trim();
      if (value) values.set(value, (values.get(value) ?? 0) + 1);
    }
    return [...values]
      .sort(([a, x], [b, y]) => y - x || a.localeCompare(b))
      .slice(0, 3)
      .map(([value, count]) => ({ value, count }));
  };
  const label = (h: number) => String(h).padStart(2, '0') + ':00';
  const peakHours = [...hours]
    .sort(([a, x], [b, y]) => y - x || a - b)
    .slice(0, 3)
    .map(([h]) => label(h) + '-' + label(h + 2));
  const stalledCards = stalled
    .sort(
      (a, b) =>
        b.postponeCount - a.postponeCount ||
        Number(b.isLate) - Number(a.isLate) ||
        a.deadline.localeCompare(b.deadline) ||
        a.cardId.localeCompare(b.cardId),
    )
    .slice(0, 5)
    .map(({ cardId, title, postponeCount, isLate }) => ({ cardId, title, postponeCount, isLate }));
  const metrics = ReviewMetricsSchema.parse({
    createdCount: created.size,
    completedCount: completed.size,
    deletedCount: deleted.size,
    postponedCount,
    lateCount,
    completionRate: cohort.size ? Math.round((completed.size * 100) / cohort.size) : 0,
    peakHours,
    stalledCards,
    contextHighlights: { mood: top('mood'), weather: top('weather'), place: top('place') },
  });
  return { metrics, periodCards };
}
export function computeReviewMetrics(...args: Parameters<typeof reviewActivity>) {
  return reviewActivity(...args).metrics;
}
export function buildFallbackReviewContent(
  kind: ReviewKind,
  periodStart: string,
  periodEnd: string,
  metrics: ReviewMetrics,
) {
  const peak = metrics.peakHours[0];
  return ReviewContentSchema.parse({
    kind,
    title: reviewLabels[kind] + ' · 工作台手记',
    mode: 'stats_only',
    metrics,
    summary: [
      periodStart +
        ' 至 ' +
        periodEnd +
        '，新建了 ' +
        metrics.createdCount +
        ' 张卡，完成过 ' +
        metrics.completedCount +
        ' 张。',
      '本期记录了 ' +
        metrics.postponedCount +
        ' 次顺延。统计截止时，仍有 ' +
        metrics.lateCount +
        ' 张卡逾期。',
    ],
    highlights: peak ? ['完成记录较集中在 ' + peak + '。'] : [],
    frictionPoints: metrics.stalledCards.map(
      (c) =>
        '「' +
        c.title +
        '」' +
        (c.postponeCount ? '本期顺延了 ' + c.postponeCount + ' 次。' : '已过截止时间。'),
    ),
    memoryNotes: [
      peak
        ? '本期完成记录最集中的时段是 ' + peak + '，后续可对照是否延续。'
        : '本期缺少完成时段记录，暂时保留观察。',
    ],
    proposals: [],
  });
}
