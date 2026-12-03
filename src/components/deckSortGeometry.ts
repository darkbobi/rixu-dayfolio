import type { PlacementInstruction } from '@/domain/schemas';

type Box = Pick<DOMRectReadOnly, 'left' | 'right' | 'top' | 'bottom' | 'width' | 'height'>;

interface SortCard {
  id: string;
  box: Box;
  front: boolean;
  edgeHeight: number;
}

interface SortGroup {
  key: string;
  box: Box;
  cards: SortCard[];
}

export interface SortGeometry {
  board: Box;
  viewport: Box;
  toolbar?: Box;
  initialScroll: number;
  maxScroll: number;
  lanes: { column: 0 | 1; box: Box; groups: SortGroup[] }[];
}

export interface SortTarget {
  instruction: PlacementInstruction;
  left: number;
  top: number;
  width: number;
  height: number;
  label: string;
}

export function readSortGeometry(board: HTMLElement, scroller: HTMLElement): SortGeometry {
  const screen = new DOMRect(0, 0, window.innerWidth, window.innerHeight);
  const area = scroller === document.documentElement ? screen : scroller.getBoundingClientRect();
  const left = Math.max(area.left, 0);
  const top = Math.max(area.top, 0);
  return {
    board: board.getBoundingClientRect(),
    viewport: new DOMRect(left, top, Math.max(0, Math.min(screen.right, area.right) - left),
      Math.max(0, Math.min(screen.bottom, area.bottom) - top)),
    toolbar: board.parentElement?.querySelector('.workspace-toolbar')?.getBoundingClientRect(),
    initialScroll: scroller.scrollTop,
    maxScroll: Math.max(0, scroller.scrollHeight - scroller.clientHeight),
    lanes: Array.from(board.querySelectorAll<HTMLElement>('.pile-lane'), lane => ({
      column: lane.dataset.column === '1' ? 1 : 0,
      box: lane.getBoundingClientRect(),
      groups: Array.from(lane.querySelectorAll<HTMLElement>('.group[data-pile]'), group => ({
        key: group.dataset.pile!,
        box: group.getBoundingClientRect(),
        cards: Array.from(group.querySelectorAll<HTMLElement>('.deck > .task[data-id]'), card => ({
          id: card.dataset.id!,
          box: card.getBoundingClientRect(),
          front: card.classList.contains('front'),
          edgeHeight: card.querySelector('.edge')?.getBoundingClientRect().height ?? 45,
        })),
      })),
    })),
  };
}

function contains(box: Box, x: number, y: number) {
  return x >= box.left && x < box.right && y >= box.top && y < box.bottom;
}

/** Compare the pointer in snapshot coordinates; only the fixed marker needs viewport coordinates. */
export function sortTarget(layout: SortGeometry, scrollTop: number, x: number, clientY: number,
  sourceKey: string, sourceId: string, whole: boolean): SortTarget | null {
  const dy = scrollTop - layout.initialScroll;
  const y = clientY + dy;
  if (!contains(layout.viewport, x, clientY) || !contains(layout.board, x, y)) return null;
  const bar = layout.toolbar;
  if (bar && x >= bar.left && x < bar.right && clientY < layout.viewport.top + bar.height) return null;

  let nearest;
  let distance = Infinity;
  for (const lane of layout.lanes) {
    const b = lane.box;
    const d = Math.max(b.left - x, x - b.right, 0) ** 2 + Math.max(b.top - y, y - b.bottom, 0) ** 2;
    if (d < distance) {
      nearest = lane;
      distance = d;
    }
  }
  if (!nearest) return null;
  const group = nearest.groups.find(item => contains(item.box, x, y));
  if (!whole && group && y >= group.box.top + 25 && y < group.box.bottom - 25) {
    // DOM order is paint order in the resting deck. The last matching card covers earlier ones.
    for (let i = group.cards.length - 1; i >= 0; i--) {
      const card = group.cards[i];
      if (!card || !contains(card.box, x, y)) continue;
      if (card.front && i === 0 && y < card.box.top + 18) break;
      if (card.id === sourceId) return null;
      const local = group.key === sourceKey;
      const after = local ? i > group.cards.findIndex(item => item.id === sourceId) : card.front;
      return {
        instruction: { mode: 'insert', key: group.key, targetId: card.id, after },
        left: card.box.left, top: card.box.top - dy, width: card.box.width,
        height: card.front ? card.box.height : card.edgeHeight,
        label: local ? '调整摞内顺序' : '叠在一起',
      };
    }
  }
  const anchor = group ?? nearest.groups.find(item => item.box.top >= y);
  if (anchor?.key === sourceKey && (whole || anchor.cards.length === 1)) return null;
  const after = Boolean(group && y >= group.box.top + group.box.height / 2);
  const last = nearest.groups.at(-1);
  const top = anchor ? (after ? anchor.box.bottom + 6 : anchor.box.top + 2)
    : last ? last.box.bottom + 7 : nearest.box.top + 20;
  return {
    instruction: { mode: 'place', whole, column: nearest.column, ...(anchor && { key: anchor.key }), after },
    left: nearest.box.left, top: top - dy, width: nearest.box.width, height: 0,
    label: whole ? '整组移到这里' : '单独放在这里',
  };
}
