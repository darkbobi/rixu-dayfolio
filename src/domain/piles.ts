import { classifyTask } from './schedule';
import type { PlacementInstruction, TaskCard, TaskStatus } from './schemas';

export interface PagePile {
  name?: string;
  key: string;
  rank: number;
  column: 0 | 1;
  cards: TaskCard[];
}

export function pilesInColumn(piles: readonly PagePile[], column: 0 | 1, filtering: boolean): PagePile[] {
  return piles.filter((pile, index) => (filtering ? index % 2 : pile.column) === column);
}

export function computePagePiles(records: readonly TaskCard[], page: TaskStatus, now = Date.now()): PagePile[] {
  const piles = new Map<string, Omit<PagePile, 'column'> & { column?: 0 | 1 }>();

  for (const card of records) {
    if (card.deletedAt !== null) continue;
    if (classifyTask(card, now) !== page) continue;
    const layout = card.layout?.page === page ? card.layout : null;
    const key = layout?.pile ?? 'inbox';
    let pile = piles.get(key);
    if (!pile) {
      pile = { key, rank: layout?.rank ?? 0, column: layout?.column, cards: [] };
      piles.set(key, pile);
    }
    pile.name ??= layout?.name;
    pile.cards.push(card);
  }

  const sorted = [...piles.values()].sort((a, b) => a.rank - b.rank);
  return sorted.map((pile, index) => ({
    name: pile.name,
    key: pile.key,
    rank: pile.rank,
    column: pile.column === 0 || pile.column === 1 ? pile.column : ((index % 2) as 0 | 1),
    cards: pile.cards,
  }));
}

export function renamePile(records: readonly TaskCard[], page: TaskStatus, key: string, value: string, now = Date.now()): TaskCard[] {
  const pile = computePagePiles(records, page, now).find(item => item.key === key);
  if (!pile) throw new Error('卡摞的位置已变化');
  const name = value.trim() || undefined;
  if (name && name.length > 40) throw new Error('卡摞名称最多 40 个字');
  const members = new Set(pile.cards.map(card => card.id));
  const updatedAt = new Date(now).toISOString();
  return records.map(card => members.has(card.id)
    ? { ...card, updatedAt, layout: { page, pile: key, rank: pile.rank, column: pile.column, name } }
    : card);
}

export function applyPlacement(
  records: readonly TaskCard[],
  page: TaskStatus,
  id: string,
  sourceKey: string,
  instruction: PlacementInstruction,
  now = Date.now(),
  makeId: () => string = () => crypto.randomUUID(),
): TaskCard[] {
  const piles = computePagePiles(records, page, now).map((p) => ({ ...p, cards: [...p.cards] }));
  const source = piles.find((p) => p.key === sourceKey);
  const index = source ? source.cards.findIndex((c) => c.id === id) : -1;
  if (!source || index < 0) {
    throw new Error('卡片的位置已变化');
  }

  if (instruction.mode === 'insert') {
    const dest = piles.find((p) => p.key === instruction.key);
    if (!dest) throw new Error('目标卡摞已变化');
    const card = source.cards[index];
    if (!card || instruction.targetId === id) return [...records];

    source.cards.splice(index, 1);
    if (source.cards.length === 0) {
      piles.splice(piles.indexOf(source), 1);
    }

    const at = dest.cards.findIndex((c) => c.id === instruction.targetId);
    if (at < 0) throw new Error('目标卡片已变化');
    dest.cards.splice(at + (instruction.after ? 1 : 0), 0, card);
  } else {
    const dest = instruction.key !== undefined ? piles.find((p) => p.key === instruction.key) : undefined;
    if (instruction.key !== undefined && !dest) {
      throw new Error('目标卡摞已变化');
    }

    let moving: PagePile;
    if (instruction.whole || source.cards.length === 1) {
      if (source === dest) return [...records];
      piles.splice(piles.indexOf(source), 1);
      moving = source;
    } else {
      const [extracted] = source.cards.splice(index, 1);
      if (!extracted) throw new Error('卡片的位置已变化');
      moving = {
        key: makeId(),
        rank: piles.length,
        column: source.column,
        cards: [extracted],
      };
    }

    moving.column = dest?.column ?? instruction.column ?? moving.column;
    const insertIdx = dest ? piles.indexOf(dest) + (instruction.after ? 1 : 0) : piles.length;
    piles.splice(insertIdx, 0, moving);
  }

  const nowIso = new Date(now).toISOString();
  const arranged = piles.flatMap((pile, rank) =>
    pile.cards.map((card): TaskCard => {
      const nextLayout = { page, pile: pile.key, rank, column: pile.column, name: pile.name } as const;
      const unchanged =
        card.layout?.page === nextLayout.page &&
        card.layout?.pile === nextLayout.pile &&
        card.layout?.rank === nextLayout.rank &&
        card.layout?.column === nextLayout.column &&
        card.layout?.name === nextLayout.name;
      return unchanged
        ? card
        : {
            ...card,
            layout: nextLayout,
            updatedAt: nowIso,
          };
    }),
  );

  let cursor = 0;
  return records.map((card) => {
    if (card.deletedAt !== null || classifyTask(card, now) !== page) return card;
    const replacement = arranged[cursor++];
    return replacement ?? card;
  });
}
