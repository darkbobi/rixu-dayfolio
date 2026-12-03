import { z } from 'zod';
import { filterCards, visibleCards } from '../cards';
import type { LookPreset } from '../lookPresets';
import { classifyTask } from '../schedule';
import type { TaskCard } from '../schemas';
import { FilterSchema, RangeSchema } from './schemas';

function index(card: TaskCard, now: number) {
  const { id, title, start, deadline } = card;
  const status = classifyTask(card, now);
  return { id, title, start, deadline, status, pileName: card.layout?.page === status ? card.layout.name ?? null : null };
}
export function listCards(records: readonly TaskCard[], filter: z.infer<typeof FilterSchema>, now: number) {
  const f = FilterSchema.parse(filter);
  return filterCards(records, f.keyword ?? '', false, now).map(card => index(card, now)).filter(c =>
    (!f.status || c.status === f.status) && (!f.pileName || c.pileName === f.pileName) &&
    (!f.from || (c.deadline ?? c.start ?? '').slice(0, 10) >= f.from) &&
    (!f.to || (c.start ?? c.deadline ?? '').slice(0, 10) <= f.to));
}
export function getCardDetail(records: readonly TaskCard[], cardId: string, now: number) {
  const card = records.find(c => c.id === cardId && !c.deletedAt);
  return card ? { ...card, ...index(card, now) } : null;
}
export function buildWorkspaceContext(records: readonly TaskCard[], presets: readonly LookPreset[], now: number, instant = now) {
  return { cards: visibleCards(records).filter(c => !c.completed ||
    Date.parse(c.completed) >= instant - 7 * 86400000 || Date.parse(c.updatedAt) >= instant - 7 * 86400000)
    .map(c => index(c, now)), presets: presets.map(({ name, look }) => ({ name, look })) };
}

export function analyzeSchedule(records: readonly TaskCard[], range: z.infer<typeof RangeSchema>, now: number) {
  const { from, to } = RangeSchema.parse(range);
  const cards = listCards(records, { from, to }, now);
  const days = [];
  for (let timestamp = Date.parse(from); timestamp <= Date.parse(to); timestamp += 86400000) {
    const day = new Date(timestamp).toISOString().slice(0, 10);
    const start = day + 'T00:00', end = day + 'T24:00';
    const scheduled = cards.filter(c => (c.start ?? c.deadline ?? '').slice(0,10) <= day &&
      (c.deadline ?? c.start ?? '').slice(0,10) >= day);
    // Single timestamps and date-only deadlines are reminders, with no inferred busy duration.
    const slots = scheduled.flatMap(c => {
      if (c.status === 'done' || !c.start || !c.deadline || c.start.length < 16 || c.deadline.length < 16) return [];
      const from = c.start < start ? start : c.start;
      const to = c.deadline > end ? end : c.deadline;
      return from < to ? [{ id: c.id, from, to }] : [];
    }).sort((a,b) => a.from.localeCompare(b.from));
    const conflicts = [], freeWindows = [];
    let cursor = start;
    for (const [i, slot] of slots.entries()) {
      for (let j = i + 1; j < slots.length && conflicts.length < 100; j++) {
        const other = slots[j];
        if (!other) break;
        if (other.from >= slot.to) break;
        conflicts.push({ cardIds: [slot.id, other.id], from: other.from, to: other.to < slot.to ? other.to : slot.to });
      }
      if (slot.from > cursor) freeWindows.push({ from: cursor, to: slot.from });
      if (slot.to > cursor) cursor = slot.to;
    }
    if (cursor < end) freeWindows.push({ from: cursor, to: end });
    days.push({ day, count: scheduled.length, conflicts, conflictLimitReached: conflicts.length === 100, freeWindows });
  }
  return { days, overdueCount: listCards(records, { status: 'late' }, now).length };
}
