import { SCHEMA_VERSION } from './constants';
import { computePagePiles } from './piles';
import { checkSchedule, classifyTask, dayKey } from './schedule';
import type { CardLook, CardPattern, CardTheme, TaskCard } from './schemas';

export interface CardUpsertFields {
  title?: string;
  start?: string | null;
  deadline?: string | null;
  body?: string;
  mood?: string;
  weather?: string;
  weatherDay?: string;
  place?: string;
  look?: CardLook;
  completed?: string | null;
}

export function visibleCards(records: readonly TaskCard[]): TaskCard[] {
  return records.filter((c) => c.deletedAt === null);
}

export function postponeCard(records: readonly TaskCard[], id: string, days: number, now: number) {
  const card = records.find((item) => item.id === id && !item.deletedAt);
  if (!card || card.completed) throw new Error('只能顺延未完成的卡片。');
  const target = new Date(now);
  if (!Number.isSafeInteger(days) || days < 1) throw new Error('请输入大于零的整数天数。');
  target.setDate(target.getDate() + days);
  if (!Number.isFinite(target.getTime()) || target.getFullYear() > 9999) {
    throw new Error('顺延后的日期超出范围，请减少天数。');
  }
  const date = dayKey(target);
  const deadline = date + (card.deadline?.slice(10) ?? '');
  let start = card.start;
  if (start && checkSchedule(start, deadline)) {
    start = deadline.length === 10 ? date + start.slice(10) : deadline;
  }
  return upsertCard(records, id, { start, deadline }, { now });
}

export function filterCards(records: readonly TaskCard[], keyword: string, todayOnly: boolean, now: number) {
  const query = keyword.trim().toLowerCase();
  const today = dayKey(new Date(now));
  return records.filter((card) => {
    if (card.deletedAt) return false;
    if (todayOnly && card.start?.slice(0, 10) !== today && card.deadline?.slice(0, 10) !== today) return false;
    return !query || [card.title, card.body, card.mood, card.weather, card.place]
      .some((field) => field?.toLowerCase().includes(query));
  });
}

export function upsertCard(
  records: readonly TaskCard[],
  id: string | null,
  fields: CardUpsertFields,
  options: { front?: boolean; now?: number; makeId?: () => string } = {},
): { records: TaskCard[]; card: TaskCard } {
  const { front = false, now = Date.now(), makeId = () => crypto.randomUUID() } = options;
  const nowIso = new Date(now).toISOString();
  const existing = id ? records.find((c) => c.id === id && c.deletedAt === null) : undefined;
  if (id && !existing) {
    throw new Error('这张卡已不存在');
  }

  const maxSerial = records.reduce((max, c) => Math.max(max, c.serial), 0);
  const base: TaskCard = existing ?? {
    id: makeId(),
    serial: maxSerial + 1,
    title: '',
    start: null,
    deadline: null,
    body: '',
    look: { theme: 'amber', pattern: 'orbit' },
    completed: null,
    createdAt: nowIso,
    updatedAt: nowIso,
    deletedAt: null,
    schemaVersion: SCHEMA_VERSION,
  };

  const next: TaskCard = {
    ...base,
    ...fields,
    title: (fields.title !== undefined ? fields.title : base.title).trim(),
    body: fields.body !== undefined ? fields.body : base.body,
    updatedAt: nowIso,
    schemaVersion: SCHEMA_VERSION,
  };

  // Clean empty optional extra fields
  if (next.mood !== undefined && !next.mood.trim()) delete next.mood;
  if (next.weather !== undefined && !next.weather.trim()) {
    delete next.weather;
    delete next.weatherDay;
  }
  if (next.place !== undefined && !next.place.trim()) delete next.place;

  if (!next.title) {
    throw new Error('请输入任务名。');
  }
  const scheduleError = checkSchedule(next.start, next.deadline);
  if (scheduleError) {
    throw new Error(scheduleError);
  }

  if (!existing) {
    const dest = classifyTask(next, now);
    const piles = computePagePiles(records, dest, now);
    const leftCount = piles.filter((p) => p.column === 0).length;
    const lastRank = piles.at(-1)?.rank ?? -1;
    next.layout = {
      page: dest,
      pile: makeId(),
      rank: lastRank + 1,
      column: leftCount > piles.length - leftCount ? 1 : 0,
    };
  } else if (classifyTask(existing, now) !== classifyTask(next, now)) {
    delete next.layout;
  }

  const updatedRecords =
    front || !existing
      ? [...records.filter((c) => c.id !== next.id), next]
      : records.map((c) => (c.id === next.id ? next : c));

  return { records: updatedRecords, card: next };
}

export function completeCard(
  records: readonly TaskCard[],
  id: string,
  now = Date.now(),
): { records: TaskCard[]; card: TaskCard } {
  return upsertCard(records, id, { completed: new Date(now).toISOString() }, { front: true, now });
}

export function uncompleteCard(
  records: readonly TaskCard[],
  id: string,
  now = Date.now(),
): { records: TaskCard[]; card: TaskCard } {
  return upsertCard(records, id, { completed: null }, { front: true, now });
}

export function softDeleteCard(
  records: readonly TaskCard[],
  id: string,
  now = Date.now(),
): { records: TaskCard[]; deleted: TaskCard } {
  const existing = records.find((c) => c.id === id && c.deletedAt === null);
  if (!existing) throw new Error('这张卡已不存在');
  const nowIso = new Date(now).toISOString();
  const deleted: TaskCard = {
    ...existing,
    deletedAt: nowIso,
    updatedAt: nowIso,
  };
  return {
    records: records.map((c) => (c.id === id ? deleted : c)),
    deleted,
  };
}

export function restoreCard(
  records: readonly TaskCard[],
  id: string,
  now = Date.now(),
): { records: TaskCard[]; restored: TaskCard } {
  const existing = records.find((c) => c.id === id);
  if (!existing) throw new Error('这张卡已不存在');
  const nowIso = new Date(now).toISOString();
  const restored: TaskCard = {
    ...existing,
    deletedAt: null,
    updatedAt: nowIso,
  };
  return {
    records: records.map((c) => (c.id === id ? restored : c)),
    restored,
  };
}

export function seedSampleCards(now = Date.now(), makeId: () => string = () => crypto.randomUUID()): TaskCard[] {
  const today = new Date(now);
  const nowIso = today.toISOString();

  function at(days: number, hour: string): string {
    const d = new Date(today);
    d.setDate(d.getDate() + days);
    return `${dayKey(d)}T${hour}`;
  }

  const wed = (3 - today.getDay() + 7) % 7 || 7;
  const rows: Array<[string, string | null, string | null, string, CardTheme, CardPattern, string?]> = [
    ['处理实验数据', at(wed, '14:00'), at(wed, '18:00'), '清洗原始数据，绘制两组样本的对比图。', 'lilac', 'bloom'],
    ['撰写实验报告', at(wed + 1, '14:00'), at(wed + 2, '17:00').slice(0, 10), '整理图表与结论，完成报告初稿。', 'sage', 'terrain'],
    ['进行样本对照实验', at(0, '09:30'), at(1, '18:00'), '核对样本编号，记录两组实验的初始读数。', 'amber', 'orbit'],
    ['归档参考文献', null, at(-2, '16:00').slice(0, 10), '补全文献标签，按研究主题归档。', 'cream', 'bloom'],
    ['更新项目进度', at(-2, '15:30'), at(-1, '10:00'), '汇总本周进展，补充下次讨论的问题。', 'blue', 'orbit'],
    ['整理实验记录', at(-1, '16:00'), at(-1, '20:00'), '补齐观察笔记，核对原始记录中的数值。', 'coral', 'terrain'],
    ['确认样本清单', at(-4, '11:00'), null, '逐项核对材料与编号，记录缺少的样本。', 'blue', 'bloom', at(-4, '11:42')],
    ['搭建分析环境', at(-3, '09:00'), null, '安装分析工具，运行第一组测试数据。', 'lilac', 'orbit', at(-3, '10:15')],
    ['阅读研究文献', at(-2, '08:45'), at(-2, '12:00'), '摘录核心观点，标记与实验相关的章节。', 'sage', 'bloom', at(-2, '10:20')],
    ['挑选读书会篇目', at(1, '10:00'), at(2, '18:00'), '选出两篇文章，记下想讨论的问题。', 'blue', 'bloom'],
    ['准备读书会提纲', at(2, '16:00'), at(3, '19:30'), '整理讨论顺序和开场问题。', 'cream', 'orbit'],
  ];

  return rows.map(([title, start, deadline, body, theme, pattern, completed], i) => {
    const card: TaskCard = {
      id: makeId(),
      serial: i + 1,
      title,
      start,
      deadline,
      body,
      look: { theme, pattern },
      completed: completed ? new Date(completed).toISOString() : null,
      createdAt: nowIso,
      updatedAt: nowIso,
      deletedAt: null,
      schemaVersion: SCHEMA_VERSION,
    };
    if (i % 3 === 2) {
      card.layout = { page: classifyTask(card, now), pile: 'sample-single', rank: 1 };
    }
    if (i >= 9) {
      card.layout = { page: 'active', pile: 'reading', rank: 2 };
    }
    if (i === 2) {
      card.mood = '专注中';
      card.weather = '晴';
      card.place = '实验室';
    }
    return card;
  });
}
