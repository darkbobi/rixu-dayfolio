'use client';

import type { CSSProperties } from 'react';
import { useEffect, useImperativeHandle, useLayoutEffect, useRef } from 'react';
import { GROUPS, HOLD_MS } from '@/domain/constants';
import { pilesInColumn, type PagePile } from '@/domain/piles';
import type { CardLook, PlacementInstruction, TaskCard, TaskStatus } from '@/domain/schemas';
import type { LookPreset } from '@/domain/lookPresets';
import { LookStrip } from './LookStrip';
import { plateUrl } from '@/lib/art';
import { Icon } from './Icons';
import { TaskCardView } from './TaskCardView';

export type ExtraFieldKey = 'mood' | 'weather' | 'place';

export interface DeckMotion {
  capture: (liftedId: string, ghost?: HTMLElement) => void;
}

interface DeckBoardProps {
  onRename: (key: string, name: string) => void;
  motionRef: React.Ref<DeckMotion>;
  page: TaskStatus;
  piles: readonly PagePile[];
  filtering: boolean;
  totalCards: number;
  cardsById: ReadonlyMap<string, TaskCard>;
  onTapFront: (id: string, extra?: ExtraFieldKey) => void;
  onPromote: (id: string) => void;
  onComplete: (id: string) => void;
  onPlace: (id: string, sourceKey: string, instruction: PlacementInstruction, ghost?: HTMLElement) => void;
  onOpenPlacement: (id: string, whole: boolean) => void;
  presets: readonly LookPreset[];
  looksCardId: string | null;
  onOpenLooks: (id: string) => void;
  onCloseLooks: () => void;
  onApplyLook: (id: string, look: CardLook) => void;
  onOpenSample?: () => void;
  onOpenNew: () => void;
}

interface SortState {
  key: string;
  lifted: HTMLElement;
  ghost: HTMLElement;
  marker: HTMLDivElement;
  instruction: PlacementInstruction | null;
}

interface GestureState {
  pointer?: number;
  keyboard?: boolean;
  x: number;
  y: number;
  id: string;
  el: HTMLElement;
  at: number;
  whole: boolean;
  grip: boolean;
  canSort: boolean;
  extra?: ExtraFieldKey;
  timer?: ReturnType<typeof setTimeout>;
  latestX?: number;
  latestY?: number;
  frame?: number;
  sort?: SortState;
}

const EMPTY_COPY: Record<TaskStatus, { title: string; body: string }> = {
  active: { title: '还没有待办任务', body: '写下任务，安排开始或截止时间。' },
  late: { title: '暂无逾期任务', body: '超过截止时间的待办任务会出现在这里。' },
  done: { title: '还没有已完成的任务', body: '长按卡面完成任务后，可以在这里回看。' },
};

function isExtraKey(value: string | undefined): value is ExtraFieldKey {
  return value === 'mood' || value === 'weather' || value === 'place';
}

export function DeckBoard({
  onRename,
  page,
  piles,
  filtering,
  totalCards,
  cardsById,
  onTapFront,
  onPromote,
  onComplete,
  onPlace,
  onOpenPlacement,
  presets,
  looksCardId,
  onOpenLooks,
  onCloseLooks,
  onApplyLook,
  onOpenSample,
  onOpenNew,
  motionRef,
}: DeckBoardProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const liftedFlight = useRef<Animation | null>(null);
  const firstRects = useRef<{ positions: Map<string, DOMRect>; liftedId: string } | null>(null);
  const flights = useRef(new Set<Animation>());
  const cards = () => rootRef.current?.querySelectorAll<HTMLElement>('.deck > .task[data-id]') ?? [];
  useImperativeHandle(motionRef, () => ({
    capture(liftedId, ghost) {
      if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
      const positions = new Map<string, DOMRect>();
      const record = (card: HTMLElement) => {
        if (card.dataset.id) positions.set(card.dataset.id, card.getBoundingClientRect());
      };
      for (const card of cards()) record(card);
      // Start the lifted cards at the pointer release position, including whole-pile drops.
      if (ghost?.matches('.task')) record(ghost);
      else ghost?.querySelectorAll<HTMLElement>('.deck > .task').forEach(record);
      firstRects.current = { positions, liftedId };
      for (const flight of flights.current) flight.cancel();
      flights.current.clear();
    },
  }), []);

  useLayoutEffect(() => {
    const first = firstRects.current;
    firstRects.current = null;
    if (!first || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const moves = Array.from(cards(), card => {
      const before = card.dataset.id && first.positions.get(card.dataset.id);
      const after = card.getBoundingClientRect();
      if (!before || (before.bottom < 0 && after.bottom < 0) ||
          (before.top > window.innerHeight && after.top > window.innerHeight)) return null;
      return { card, dx: before.left - after.left, dy: before.top - after.top };
    });
    for (const move of moves) {
      if (!move) continue;
      const { card, dx, dy } = move;
      if (!dx && !dy) continue;
      const flight = card.animate([
        { transform: `translate3d(${dx}px, ${dy}px, 0)` },
        { transform: 'translate3d(0, 0, 0)' },
      ], { duration: 260, easing: 'cubic-bezier(0.2, 0.85, 0.25, 1)' });
      const running = flights.current;
      running.add(flight);
      if (card.dataset.id === first.liftedId) {
        // Decks isolate their paint order. Keep the traveling card above the pile it left.
        const deck = card.closest<HTMLElement>('.deck');
        if (deck) {
          rootRef.current?.querySelector('[data-lifted-deck]')?.removeAttribute('data-lifted-deck');
          deck.dataset.liftedDeck = '';
          liftedFlight.current = flight;
          const lower = () => {
            if (liftedFlight.current !== flight) return;
            delete deck.dataset.liftedDeck;
            liftedFlight.current = null;
          };
          flight.addEventListener('finish', lower, { once: true });
          flight.addEventListener('cancel', lower, { once: true });
        }
      }
      flight.onfinish = () => running.delete(flight);
    }
  });

  useEffect(() => {
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    const running = flights.current;
    const cancel = () => {
      for (const flight of running) flight.cancel();
      running.clear();
    };
    media.addEventListener('change', cancel);
    return () => {
      media.removeEventListener('change', cancel);
      cancel();
    };
  }, []);
  useEffect(() => {
    // 空闲时准备首屏的缩略图纹样，让打开预设的那一帧专注于排版。
    const prepare = () => {
      const urls = new Set(presets.slice(0, 6).map(({ look }) => plateUrl(look, page === 'done')));
      for (const url of urls) {
        const image = new Image();
        image.decoding = 'async';
        image.fetchPriority = 'low';
        image.src = url;
        void image.decode().catch(() => {});
      }
    };
    if (typeof window.requestIdleCallback === 'function') {
      const idle = window.requestIdleCallback(prepare);
      return () => window.cancelIdleCallback(idle);
    }
    const timer = setTimeout(prepare, 200);
    return () => clearTimeout(timer);
  }, [page, presets]);

  const callbacksRef = useRef({
    cardsById,
    onTapFront,
    onPromote,
    onComplete,
    onPlace,
    onOpenPlacement,
  });

  useEffect(() => {
    callbacksRef.current = {
      cardsById,
      onTapFront,
      onPromote,
      onComplete,
      onPlace,
      onOpenPlacement,
    };
  });

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;

    let gesture: GestureState | null = null;
    let litCard: HTMLElement | null = null;
    let lightPoint: { x: number; y: number } | null = null;
    let lightFrame = 0;

    const lightMedia = window.matchMedia(
      '(any-hover: hover) and (any-pointer: fine) and (prefers-reduced-motion: no-preference)',
    );

    const clearCardLight = () => {
      if (lightFrame) {
        cancelAnimationFrame(lightFrame);
        lightFrame = 0;
      }
      lightPoint = null;
      if (litCard) {
        delete litCard.dataset.lit;
        litCard = null;
      }
    };

    const queueCardLight = () => {
      if (!lightPoint || lightFrame) return;
      lightFrame = requestAnimationFrame(() => {
        lightFrame = 0;
        if (!lightPoint || gesture || !lightMedia.matches) {
          clearCardLight();
          return;
        }
        const { x, y } = lightPoint;
        const card = document.elementFromPoint(x, y)?.closest<HTMLElement>('#decks .task.front') ?? null;
        if (!card) {
          clearCardLight();
          return;
        }
        const light = card.querySelector<HTMLElement>('.card-light');
        if (!light) return;
        const rect = card.getBoundingClientRect();
        const left = rect.left + card.clientLeft;
        const top = rect.top + card.clientTop;
        light.style.setProperty('--light-tx', `${x - left}px`);
        light.style.setProperty('--light-ty', `${y - top}px`);
        if (litCard !== card) {
          if (litCard) delete litCard.dataset.lit;
          card.dataset.lit = '';
          litCard = card;
        }
      });
    };

    const cancelGesture = () => {
      if (!gesture) return;
      if (gesture.timer) clearTimeout(gesture.timer);
      if (gesture.frame) cancelAnimationFrame(gesture.frame);
      gesture.el.classList.remove('holding');
      gesture.sort?.lifted.classList.remove('sort-source');
      if (gesture.sort) document.body.classList.toggle('is-sorting', false);
      gesture.sort?.ghost.remove();
      gesture.sort?.marker.remove();
      gesture = null;
    };

    const beginSort = (g: GestureState) => {
      if (g.timer) {
        clearTimeout(g.timer);
        g.timer = undefined;
      }
      g.el.classList.remove('holding');
      const section = g.el.closest<HTMLElement>('.group');
      if (!section || !section.dataset.pile) return;
      const lifted = g.whole ? section : g.el;
      const box = lifted.getBoundingClientRect();
      const ghost = lifted.cloneNode(true) as HTMLElement;
      ghost.classList.add('sort-ghost');
      if (!g.whole) ghost.classList.add('front');
      ghost.setAttribute('aria-hidden', 'true');
      ghost.inert = true;
      Object.assign(ghost.style, {
        width: `${box.width}px`,
        height: `${box.height}px`,
        left: `${box.left}px`,
        top: `${box.top}px`,
      });
      const marker = document.createElement('div');
      marker.className = 'sort-marker';
      marker.setAttribute('aria-hidden', 'true');
      marker.hidden = true;
      document.body.classList.toggle('is-sorting', true);
      document.body.append(ghost, marker);
      lifted.classList.add('sort-source');
      g.sort = { key: section.dataset.pile, lifted, ghost, marker, instruction: null };
    };

    const measureTarget = (g: GestureState, s: SortState, x: number, y: number) => {
      const hit = document.elementFromPoint(x, y);
      const hitDecks = hit?.closest('#decks');
      s.instruction = null;
      if (!hit || !hitDecks) return;

      let lane = hit.closest<HTMLElement>('.pile-lane');
      if (!lane) {
        const lanes = [...hitDecks.querySelectorAll<HTMLElement>('.pile-lane')];
        const distance = (el: HTMLElement) => {
          const r = el.getBoundingClientRect();
          return Math.hypot(Math.max(r.left - x, x - r.right, 0), Math.max(r.top - y, y - r.bottom, 0));
        };
        lanes.sort((a, b) => distance(a) - distance(b));
        lane = lanes[0] ?? null;
      }
      if (!lane) return;

      const groups = [...lane.querySelectorAll<HTMLElement>('.group')];
      const section = hit.closest<HTMLElement>('.group');
      const card = hit.closest<HTMLElement>('.task');
      const bounds = section?.getBoundingClientRect();
      const cardBox = card?.getBoundingClientRect();
      const edge = 25;
      const atSingleTop =
        Boolean(card?.classList.contains('front')) &&
        !card?.previousElementSibling &&
        Boolean(cardBox && y < cardBox.top + 18);

      let label = '';
      let rect: DOMRect;
      let top = 0;
      let height = 0;

      if (
        !g.whole &&
        card &&
        section?.dataset.pile &&
        card.dataset.id &&
        bounds &&
        cardBox &&
        !atSingleTop &&
        y >= bounds.top + edge &&
        y < bounds.bottom - edge
      ) {
        if (card.dataset.id === g.id) return;
        const local = section.dataset.pile === s.key;
        const after = local
          ? Number(card.style.getPropertyValue('--pos')) > Number(g.el.style.getPropertyValue('--pos'))
          : card.classList.contains('front');
        s.instruction = {
          mode: 'insert',
          key: section.dataset.pile,
          targetId: card.dataset.id,
          after,
        };
        rect = cardBox;
        top = rect.top;
        const edgeEl = card.querySelector<HTMLElement>('.edge');
        height = card.classList.contains('front')
          ? rect.height
          : (edgeEl?.getBoundingClientRect().height ?? 45);
        label = local ? '调整摞内顺序' : '叠在一起';
      } else {
        let anchor: HTMLElement | null = section;
        let after = false;
        if (section && bounds) {
          after = y >= bounds.top + bounds.height / 2;
        } else {
          anchor = groups.find((el) => el.getBoundingClientRect().top >= y) ?? null;
        }
        const sourceGroup = g.el.closest<HTMLElement>('.group');
        const sourceCount = sourceGroup?.querySelectorAll('.deck > .task').length ?? 0;
        if (anchor?.dataset.pile === s.key && (g.whole || sourceCount === 1)) return;
        const colNum = Number(lane.dataset.column) === 1 ? 1 : 0;
        s.instruction = {
          mode: 'place',
          whole: g.whole,
          column: colNum,
          ...(anchor?.dataset.pile ? { key: anchor.dataset.pile } : {}),
          after,
        };
        rect = lane.getBoundingClientRect();
        const lastRect = groups.at(-1)?.getBoundingClientRect();
        top = anchor
          ? after
            ? anchor.getBoundingClientRect().bottom + 6
            : anchor.getBoundingClientRect().top + 2
          : lastRect
            ? lastRect.bottom + 7
            : rect.top + 20;
        label = g.whole ? '整组移到这里' : '单独放在这里';
      }

      return { left: rect.left, top, width: rect.width, height, label };
    };

    const positionSort = (g: GestureState, x: number, y: number) => {
      const s = g.sort;
      if (!s) return;
      const target = measureTarget(g, s, x, y);
      s.ghost.style.transform = `translate3d(${x - g.x + 8}px, ${y - g.y - 3}px, 0) rotate(1deg)`;
      const marker = s.marker;
      if (marker.hidden !== !target) marker.hidden = !target;
      if (!target) return;
      marker.classList.toggle('merge-marker', target.height > 0);
      if (marker.dataset.label !== target.label) marker.dataset.label = target.label;
      Object.assign(marker.style, {
        transform: `translate3d(${target.left}px, ${target.top}px, 0)`,
        width: `${target.width}px`,
        height: `${target.height}px`,
      });
    };

    const trackSort = (g: GestureState, x: number, y: number) => {
      g.latestX = x;
      g.latestY = y;
      if (g.frame !== undefined) return;
      g.frame = requestAnimationFrame(() => {
        g.frame = undefined;
        if (gesture !== g) return;
        const px = g.latestX ?? x;
        const py = g.latestY ?? y;
        positionSort(g, px, py);
        const speed = py < 52 ? -Math.ceil((52 - py) / 4)
          : py > window.innerHeight - 52 ? Math.ceil((py - window.innerHeight + 52) / 4) : 0;
        if (speed && px >= 0 && px <= window.innerWidth) {
          const before = window.scrollY;
          window.scrollBy(0, speed);
          if (window.scrollY !== before) trackSort(g, px, py);
        }
      });
    };

    const triggerTap = (id: string, extra?: ExtraFieldKey) => {
      const node = root.querySelector<HTMLElement>(`.task[data-id="${CSS.escape(id)}"]`);
      if (!node) return;
      if (!node.classList.contains('front')) {
        callbacksRef.current.onPromote(id);
        return;
      }
      callbacksRef.current.onTapFront(id, extra);
    };

    const onPointerDown = (e: PointerEvent) => {
      clearCardLight();
      const target = e.target as HTMLElement | null;
      const el = target?.closest<HTMLElement>('.task, .pile-grip') ?? null;
      if (!e.isPrimary) {
        cancelGesture();
        return;
      }
      if (!el || e.button !== 0) return;
      cancelGesture();
      const whole = el.classList.contains('pile-grip');
      const id = whole
        ? el.closest<HTMLElement>('.group')?.querySelector<HTMLElement>('.front')?.dataset.id
        : el.dataset.id;
      if (!id) return;

      const grip = whole || Boolean(target?.closest('.sort-grip'));
      const rawExtra = target?.closest<HTMLElement>('[data-extra]')?.dataset.extra;
      const card = callbacksRef.current.cardsById.get(id);

      gesture = {
        pointer: e.pointerId,
        x: e.clientX,
        y: e.clientY,
        id,
        el,
        at: performance.now(),
        whole,
        grip,
        canSort: !filtering && (grip || (e.pointerType !== 'touch' && el.hasAttribute('aria-keyshortcuts'))),
        extra: isExtraKey(rawExtra) ? rawExtra : undefined,
      };
      try {
        el.setPointerCapture(e.pointerId);
      } catch {
        // Ignore if pointer capture is unavailable
      }
      if (!grip && card && !card.completed) {
        el.classList.add('holding');
        gesture.timer = setTimeout(() => {
          cancelGesture();
          callbacksRef.current.onComplete(id);
        }, HOLD_MS);
      }
    };

    const onWindowPointerMove = (e: PointerEvent) => {
      const g = gesture;
      if (!g || g.pointer !== e.pointerId) return;
      if (!g.sort) {
        if (Math.hypot(e.clientX - g.x, e.clientY - g.y) <= 8) return;
        if (!g.canSort) {
          cancelGesture();
          return;
        }
        beginSort(g);
      }
      trackSort(g, e.clientX, e.clientY);
    };

    const onWindowPointerUp = (e: PointerEvent) => {
      const g = gesture;
      if (!g || g.pointer !== e.pointerId) return;
      const { id, at, extra, grip, sort, whole } = g;
      if (sort) positionSort(g, e.clientX, e.clientY);
      const instruction = sort?.instruction ?? null;
      const sourceKey = sort?.key ?? '';
      if (sort) {
        if (instruction && sourceKey) {
          callbacksRef.current.onPlace(id, sourceKey, instruction, sort.ghost);
        }
      }
      cancelGesture();
      if (!sort && performance.now() - at < 270) {
        if (grip) callbacksRef.current.onOpenPlacement(id, whole);
        else triggerTap(id, extra);
      }
    };

    const onRootPointerMove = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse' || e.buttons || gesture || !lightMedia.matches) {
        clearCardLight();
        return;
      }
      lightPoint = { x: e.clientX, y: e.clientY };
      queueCardLight();
    };

    const onLostCapture = (e: PointerEvent) => {
      if (gesture?.pointer === e.pointerId) cancelGesture();
    };

    const onContextMenu = (e: MouseEvent) => {
      if ((e.target as HTMLElement | null)?.closest('.task')) {
        e.preventDefault();
      }
    };

    const onRootClick = (e: MouseEvent) => {
      if (e.detail !== 0) return;
      const target = e.target as HTMLElement | null;
      const handle = target?.closest<HTMLElement>('.pile-grip');
      const card = target?.closest<HTMLElement>('.task');
      if (handle) {
        const frontId = handle.closest<HTMLElement>('.group')?.querySelector<HTMLElement>('.front')?.dataset.id;
        if (frontId) callbacksRef.current.onOpenPlacement(frontId, true);
      } else if (card?.dataset.id) {
        triggerTap(card.dataset.id);
      }
    };

    const onRootKeyDown = (e: KeyboardEvent) => {
      const el = (e.target as HTMLElement | null)?.closest<HTMLElement>('.task, .pile-grip');
      if (!el) return;
      const group = el.closest<HTMLElement>('.group');
      const pileKey = group?.dataset.pile;
      const whole = el.classList.contains('pile-grip');

      if (filtering && (e.key === 'ContextMenu' || e.altKey)) return;
      if (!whole && e.key === 'ContextMenu' && el.dataset.id) {
        e.preventDefault();
        callbacksRef.current.onOpenPlacement(el.dataset.id, false);
        return;
      }

      if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown') && group && pileKey) {
        e.preventDefault();
        if (gesture) return;
        const after = e.key === 'ArrowDown';
        const item = whole ? group : el;
        const target = (after ? item.nextElementSibling : item.previousElementSibling) as HTMLElement | null;
        if (whole && target?.dataset.pile) {
          const frontId = group.querySelector<HTMLElement>('.front')?.dataset.id;
          if (frontId) {
            callbacksRef.current.onPlace(frontId, pileKey, {
              mode: 'place',
              key: target.dataset.pile,
              whole: true,
              after,
            });
          }
        } else if (!whole && el.dataset.id && target?.dataset.id) {
          callbacksRef.current.onPlace(el.dataset.id, pileKey, {
            mode: 'insert',
            key: pileKey,
            targetId: target.dataset.id,
            after,
          });
        }
        return;
      }

      if (whole || e.code !== 'Space' || !el.dataset.id) return;
      const card = callbacksRef.current.cardsById.get(el.dataset.id);
      if (!card || card.completed) return;
      e.preventDefault();
      if (e.repeat) return;
      cancelGesture();
      const cardId = el.dataset.id;
      gesture = {
        id: cardId,
        el,
        keyboard: true,
        x: 0,
        y: 0,
        at: performance.now(),
        whole: false,
        grip: false,
        canSort: false,
      };
      el.classList.add('holding');
      gesture.timer = setTimeout(() => {
        cancelGesture();
        callbacksRef.current.onComplete(cardId);
      }, HOLD_MS);
    };

    const onRootKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space' && gesture?.keyboard) {
        e.preventDefault();
        const { id, at } = gesture;
        cancelGesture();
        if (performance.now() - at < 270) {
          triggerTap(id);
        }
      }
    };

    const onFocusOut = () => {
      if (gesture?.keyboard) cancelGesture();
    };

    const onWindowKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && gesture) cancelGesture();
    };

    const onVisibilityChange = () => {
      if (document.hidden) cancelGesture();
    };

    const onWindowBlur = () => {
      cancelGesture();
      clearCardLight();
    };

    root.addEventListener('pointerdown', onPointerDown);
    root.addEventListener('pointermove', onRootPointerMove);
    root.addEventListener('pointerleave', clearCardLight);
    root.addEventListener('lostpointercapture', onLostCapture);
    root.addEventListener('contextmenu', onContextMenu);
    root.addEventListener('click', onRootClick);
    root.addEventListener('keydown', onRootKeyDown);
    root.addEventListener('keyup', onRootKeyUp);
    root.addEventListener('focusout', onFocusOut);

    window.addEventListener('pointermove', onWindowPointerMove);
    window.addEventListener('pointerup', onWindowPointerUp);
    window.addEventListener('pointercancel', cancelGesture);
    window.addEventListener('resize', cancelGesture);
    window.addEventListener('blur', onWindowBlur);
    window.addEventListener('keydown', onWindowKeyDown);
    window.addEventListener('scroll', queueCardLight, { passive: true });
    document.addEventListener('visibilitychange', onVisibilityChange);
    lightMedia.addEventListener('change', clearCardLight);

    return () => {
      cancelGesture();
      clearCardLight();
      root.removeEventListener('pointerdown', onPointerDown);
      root.removeEventListener('pointermove', onRootPointerMove);
      root.removeEventListener('pointerleave', clearCardLight);
      root.removeEventListener('lostpointercapture', onLostCapture);
      root.removeEventListener('contextmenu', onContextMenu);
      root.removeEventListener('click', onRootClick);
      root.removeEventListener('keydown', onRootKeyDown);
      root.removeEventListener('keyup', onRootKeyUp);
      root.removeEventListener('focusout', onFocusOut);

      window.removeEventListener('pointermove', onWindowPointerMove);
      window.removeEventListener('pointerup', onWindowPointerUp);
      window.removeEventListener('pointercancel', cancelGesture);
      window.removeEventListener('resize', cancelGesture);
      window.removeEventListener('blur', onWindowBlur);
      window.removeEventListener('keydown', onWindowKeyDown);
      window.removeEventListener('scroll', queueCardLight);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      lightMedia.removeEventListener('change', clearCardLight);
    };
  }, [filtering]);

  if (piles.length === 0) {
    const empty = EMPTY_COPY[page];
    return (
      <div id="decks" ref={rootRef} role="region" data-page={page} aria-label={GROUPS[page].label}>
        <div className="workspace-empty">
          <Icon name={GROUPS[page].icon} />
          <h2>{empty.title}</h2>
          <p>{empty.body}</p>
          {page === 'active' && (
            <div className="empty-actions">
              <button type="button" className="outline" onClick={onOpenNew}>
                {totalCards > 0 ? '新建卡片' : '新建第一张卡片'}
              </button>
              {totalCards === 0 && onOpenSample && (
                <button type="button" className="sample-link" onClick={onOpenSample}>查看示例工作台</button>
              )}
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div id="decks" ref={rootRef} role="region" data-page={page} aria-label={GROUPS[page].label}>
      {([0, 1] as const).map((column) => {
        const lanePiles = pilesInColumn(piles, column, filtering);
        return (
          <div key={column} className="pile-lane" data-column={column}>
            {lanePiles.map((pile) => {
              const count = pile.cards.length;
              const frontCard = pile.cards.at(-1);
              const firstCard = pile.cards[0];
              return (
                <section
                  key={pile.key}
                  className="group"
                  data-pile={pile.key}
                  data-status={page}
                  aria-label={`${count > 1 ? '卡摞' : '单张'}，${pile.name || frontCard?.title || ''}`}
                >
                  <div className="pile-bar">
                    <input
                      key={JSON.stringify([page, pile.name])}
                      className="pile-name"
                      aria-label="卡摞名称"
                      placeholder="给卡摞命名"
                      title={pile.name || '给卡摞命名'}
                      maxLength={40}
                      defaultValue={pile.name ?? ''}
                      onBlur={({ currentTarget }) => {
                        const name = currentTarget.value.trim();
                        currentTarget.value = name;
                        if (name !== (pile.name ?? '')) onRename(pile.key, name);
                      }}
                      onKeyDown={(event) => {
                        if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
                        if (event.key === 'Escape') event.currentTarget.value = pile.name ?? '';
                        if (event.key === 'Enter' || event.key === 'Escape') event.currentTarget.blur();
                      }}
                    />
                    {frontCard && (
                      <button
                        type="button"
                        id={`look-trigger-${frontCard.id}`}
                        className="icon pile-palette"
                        aria-label="更换前景卡外观"
                        title="更换前景卡外观"
                        aria-expanded={looksCardId === frontCard.id}
                        aria-controls={looksCardId === frontCard.id ? 'desk-look-strip' : undefined}
                        onClick={() => looksCardId === frontCard.id ? onCloseLooks() : onOpenLooks(frontCard.id)}
                      >
                        <Icon name="palette" />
                      </button>
                    )}
                    {count > 1 && firstCard && (
                      <button
                        type="button"
                        className="icon group-cycle"
                        title="轮换前景卡"
                        aria-label="轮换前景卡"
                        onClick={() => onPromote(firstCard.id)}
                      >
                        <Icon name="cycle" />
                      </button>
                    )}
                    <button
                      type="button"
                      className="pile-grip"
                      disabled={filtering}
                      aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown"
                      title={filtering ? "清除筛选后可整理位置" : "按住移动整摞，或使用 Alt + ↑ / ↓"}
                    >
                      <Icon name={count > 1 ? 'stack' : 'grid'} />
                      {filtering ? '筛选中' : count > 1 ? `移动整摞 · ${count} 张` : '移动位置'}
                    </button>
                  </div>
                  <div className="deck" style={{ '--n': count - 1 } as CSSProperties}>
                    {pile.cards.map((task, idx) => {
                      const behind = count - idx - 1;
                      return (
                        <TaskCardView
                          key={task.id}
                          card={task}
                          front={behind === 0}
                          pos={idx}
                          behind={Math.min(behind, 3)}
                          overdue={page === 'late'}
                          showGrip={!filtering}
                        />
                      );
                    })}
                  </div>
                  {frontCard && looksCardId === frontCard.id && (
                    <LookStrip presets={presets} key={frontCard.id} card={frontCard} onApply={onApplyLook} onClose={onCloseLooks} />
                  )}
                </section>
              );
            })}
            {!filtering && <div className="lane-tail">{lanePiles.length > 0 ? '放到列末' : '拖到这里，单独放置'}</div>}
          </div>
        );
      })}
    </div>
  );
}
