import { completeCard, softDeleteCard, uncompleteCard, upsertCard, visibleCards } from './cards';
import { GROUPS, PATTERNS, THEMES } from './constants';
import {
  anchorOf,
  classifyTask,
  contextText,
  dayKey,
  deadlineText,
  localStamp,
  scheduleText,
  shortStamp,
} from './schedule';
import type { TaskCard } from './schemas';

export interface AssistantResult {
  records: TaskCard[];
  reply: string;
  mutated: boolean;
  resolvedDay: string;
  affectedCardId?: string;
}

export function formatDaySummary(
  records: readonly TaskCard[],
  date: string,
  all = false,
  now = Date.now(),
): string {
  const active = visibleCards(records);
  const filtered = (all ? active : active.filter((t) => anchorOf(t).slice(0, 10) === date))
    .slice()
    .sort((a, b) => anchorOf(a).localeCompare(anchorOf(b)));

  const lines = filtered.map((t) => {
    const when = t.start ? (all ? shortStamp(t.start) : t.start.slice(11, 16)) : deadlineText(t.deadline);
    return `${when}　${t.title} · ${GROUPS[classifyTask(t, now)].label}`;
  });

  return `${all ? '整个工作台' : date} 共 ${filtered.length} 张卡片。${lines.length ? `\n${lines.join('\n')}` : ''}`;
}

export function executeAssistantCommand(
  records: readonly TaskCard[],
  rawText: string,
  scopeDay: string,
  now = Date.now(),
  makeId: () => string = () => crypto.randomUUID(),
): AssistantResult {
  const text = rawText.trim();
  const date = /今天/.test(text) ? dayKey(new Date(now)) : scopeDay || dayKey(new Date(now));
  const active = visibleCards(records);

  const matchByTitle = (title: string): TaskCard[] =>
    active.filter((t) => anchorOf(t).slice(0, 10) === date && t.title === title.trim());

  if (/^(全部任务|查看全部|读取工作台)$/.test(text)) {
    return {
      records: [...records],
      reply: formatDaySummary(records, date, true, now),
      mutated: false,
      resolvedDay: date,
    };
  }

  if (/^(今天有什么[？?]?|查看当天任务|当天任务|今天的任务|查看任务)$/.test(text)) {
    return {
      records: [...records],
      reply: formatDaySummary(records, date, false, now),
      mutated: false,
      resolvedDay: date,
    };
  }

  const addMatch = text.match(/^新增\s+([01]\d|2[0-3]):([0-5]\d)\s+(.+)$/);
  if (addMatch) {
    const [, hour, minute, title] = addMatch;
    if (hour && minute && title) {
      const { records: next, card } = upsertCard(
        records,
        null,
        {
          title: title.trim(),
          start: `${date}T${hour}:${minute}`,
          deadline: null,
          body: '',
          look: { theme: 'blue', pattern: 'orbit' },
        },
        { front: true, now, makeId },
      );
      return {
        records: next,
        reply: `已新建「${card.title}」，开始时间 ${shortStamp(card.start ?? '')}。`,
        mutated: true,
        resolvedDay: date,
        affectedCardId: card.id,
      };
    }
  }

  const rename = text.match(/^改名\s+(.+?)\s+为\s+(.+)$/);
  const undoDone = text.match(/^撤销完成\s+(.+)$/);
  const done = text.match(/^完成\s+(.+)$/);
  const del = text.match(/^删除\s+(.+)$/);
  const note = text.match(/^改正文\s+(.+?)\s+为\s+([\s\S]+)$/);
  const detail = text.match(/^查看\s+(.+)$/);

  const matched = rename ?? undoDone ?? done ?? del ?? note ?? detail;
  if (matched && matched[1]) {
    const results = matchByTitle(matched[1]);
    if (results.length !== 1) {
      return {
        records: [...records],
        reply: results.length
          ? '当天有多张同名卡，请先在工作台编辑卡名。'
          : '当天未找到这张卡。请核对日期和完整任务名。',
        mutated: false,
        resolvedDay: date,
      };
    }

    const target = results[0];
    if (!target) {
      return { records: [...records], reply: '当天未找到这张卡。', mutated: false, resolvedDay: date };
    }

    if (detail) {
      const reply = [
        `「${target.title}」 · ${GROUPS[classifyTask(target, now)].label}`,
        scheduleText(target),
        target.body || '暂无正文',
        contextText(target),
        target.completed ? `实际完成 ${localStamp(new Date(target.completed)).replace('T', ' ')}` : '',
        `外观 ${THEMES[target.look.theme].name} · ${PATTERNS[target.look.pattern]}`,
      ]
        .filter(Boolean)
        .join('\n');
      return { records: [...records], reply, mutated: false, resolvedDay: date };
    }

    if (note && note[2]) {
      const { records: next } = upsertCard(records, target.id, { body: note[2].trim() }, { now });
      return {
        records: next,
        reply: `已更新「${target.title}」的正文。`,
        mutated: true,
        resolvedDay: date,
        affectedCardId: target.id,
      };
    }

    if (rename && rename[2]) {
      const nextTitle = rename[2].trim();
      const { records: next } = upsertCard(records, target.id, { title: nextTitle }, { now });
      return {
        records: next,
        reply: `已将「${target.title}」改名为「${nextTitle}」。`,
        mutated: true,
        resolvedDay: date,
        affectedCardId: target.id,
      };
    }

    if (del) {
      const { records: next } = softDeleteCard(records, target.id, now);
      return {
        records: next,
        reply: `已删除「${target.title}」。`,
        mutated: true,
        resolvedDay: date,
        affectedCardId: target.id,
      };
    }

    if (undoDone) {
      if (!target.completed) {
        return {
          records: [...records],
          reply: `「${target.title}」尚未完成。`,
          mutated: false,
          resolvedDay: date,
        };
      }
      const { records: next } = uncompleteCard(records, target.id, now);
      return {
        records: next,
        reply: `已将「${target.title}」移回未完成状态。`,
        mutated: true,
        resolvedDay: date,
        affectedCardId: target.id,
      };
    }

    if (target.completed) {
      return {
        records: [...records],
        reply: `「${target.title}」已于 ${shortStamp(localStamp(new Date(target.completed)))} 完成。`,
        mutated: false,
        resolvedDay: date,
      };
    }

    const { records: next } = completeCard(records, target.id, now);
    return {
      records: next,
      reply: `已将「${target.title}」移入已完成，并记录实际完成时间。`,
      mutated: true,
      resolvedDay: date,
      affectedCardId: target.id,
    };
  }

  return {
    records: [...records],
    reply:
      '可输入「查看当天任务」「查看全部」「新增 14:00 整理笔记」「完成 任务名」「撤销完成 任务名」「删除 任务名」或「改名 原名 为 新名」。',
    mutated: false,
    resolvedDay: date,
  };
}
