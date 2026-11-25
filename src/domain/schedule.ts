import { EDITIONS } from './constants';
import type { CardEdition, CardLook, TaskCard, TaskStatus } from './schemas';

export function pad(n: number): string {
  return String(n).padStart(2, '0');
}

export function dayKey(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function localStamp(d: Date): string {
  return `${dayKey(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function isDateOnly(value: string | null | undefined): boolean {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);
}

const WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六'] as const;

export function weekdayOf(stamp: string): string {
  const idx = new Date(`${stamp.slice(0, 10)}T12:00`).getDay();
  return `周${WEEKDAYS[idx] ?? '日'}`;
}

export function mdOf(stamp: string): string {
  return stamp.slice(5, 10).replace('-', '/');
}

export function shortStamp(stamp: string): string {
  return `${mdOf(stamp)} ${stamp.slice(11, 16)}`;
}

export function anchorOf(card: Pick<TaskCard, 'start' | 'deadline'>): string {
  return card.start ?? card.deadline ?? '';
}

export function editionOf(look?: Partial<CardLook>): CardEdition {
  if (look?.edition && Object.hasOwn(EDITIONS, look.edition)) {
    return look.edition;
  }
  return 'relief';
}

export function deadlineText(value: string | null | undefined, full = false): string {
  if (!value) return '无截止时间';
  if (isDateOnly(value)) return `${full ? value : mdOf(value)} 当天截止`;
  return `截止 ${full ? value.replace('T', ' ') : shortStamp(value)}`;
}

export function scheduleText(card: Pick<TaskCard, 'start' | 'deadline'>): string {
  return card.start
    ? `开始 ${card.start.replace('T', ' ')}　${deadlineText(card.deadline, true)}`
    : deadlineText(card.deadline, true);
}

export function contextText(card: Pick<TaskCard, 'mood' | 'weather' | 'weatherDay' | 'place'>): string {
  return [
    card.mood ? `心情：${card.mood}` : '',
    card.weather ? `天气：${card.weather}${card.weatherDay ? `（${card.weatherDay}）` : ''}` : '',
    card.place ? `地点：${card.place}` : '',
  ]
    .filter(Boolean)
    .join('　');
}

export function checkSchedule(start: string | null, deadline: string | null): string {
  if (!start && !deadline) return '请填写开始时间或截止日期。';
  if ((start && !Number.isFinite(Date.parse(start))) || (deadline && !Number.isFinite(Date.parse(deadline)))) {
    return '请检查起止日期。';
  }
  if (start && deadline) {
    const invalid = isDateOnly(deadline) ? start.slice(0, 10) > deadline : start > deadline;
    if (invalid) return '截止不能早于开始时间。';
  }
  return '';
}

export function classifyTask(card: Pick<TaskCard, 'completed' | 'deadline'>, now = Date.now()): TaskStatus {
  if (card.completed) return 'done';
  if (!card.deadline) return 'active';
  const expired = isDateOnly(card.deadline)
    ? dayKey(new Date(now)) > card.deadline
    : new Date(card.deadline).getTime() < now;
  return expired ? 'late' : 'active';
}
