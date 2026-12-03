'use client';

import { flushSync } from 'react-dom';
import { readSortGeometry, sortTarget, type SortGeometry, type SortTarget } from './deckSortGeometry';
import type { CSSProperties } from 'react';
import { useEffect, useRef } from 'react';
import { GROUPS, HOLD_MS } from '@/domain/constants';
import { pilesInColumn, type PagePile } from '@/domain/piles';
import type { CardLook, PlacementInstruction, TaskCard, TaskStatus } from '@/domain/schemas';
import type { LookPreset } from '@/domain/lookPresets';
import { cardPose, reduceMotionQuery, useDeckFlip, type DeckMotion } from './useDeckFlip';
import { useCardTilt } from './useCardTilt';
import { LookStrip, usePreloadLooks } from './LookStrip';
import { Icon } from './Icons';
import { TaskCardView } from './TaskCardView';

export type ExtraFieldKey = 'mood' | 'weather' | 'place';

export type { DeckMotion } from './useDeckFlip';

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
  geometry: SortGeometry;
  scrollTop: number;
  target: SortTarget | null;
  targetDirty: boolean;
  lastY: number;
  lastX: number;
  lastFrame: number;
  angle: number;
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

function fixedCopy(source: HTMLElement, box: DOMRect, className: string) {
  const copy = source.cloneNode(true) as HTMLElement;
  copy.classList.add(className);
  copy.classList.remove('holding');
  copy.removeAttribute('data-lit');
  copy.setAttribute('aria-hidden', 'true');
  copy.inert = true;
  Object.assign(copy.style, {
    left: `${box.left}px`, top: `${box.top}px`,
    width: `${box.width}px`, height: `${box.height}px`,
  });
  return copy;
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
  const cancelFlights = useDeckFlip(rootRef, motionRef);
  const suspendTilt = useCardTilt(rootRef);
  usePreloadLooks(presets, page === 'done');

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
    const scrollArea = root.closest<HTMLElement>('[data-workspace-scroll]') ?? document.documentElement;

    let gesture: GestureState | null = null;
    const reducedMotion = window.matchMedia(reduceMotionQuery);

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
      suspendTilt(false);
    };

    const stamps = new Set<Animation>();
    const cancelStamps = () => {
      for (const stamp of stamps) stamp.cancel();
    };
    const completeHold = (el: HTMLElement, id: string) => {
      if (!reducedMotion.matches) {
        const box = el.getBoundingClientRect();
        const stamp = fixedCopy(el, box, 'completion-stamp');
        // Only the exposed edge of a rear card was visible under the finger.
        if (!el.classList.contains('front')) {
          const edge = el.querySelector('.edge')?.getBoundingClientRect().height ?? 45;
          stamp.style.clipPath = `inset(0 0 ${Math.max(0, box.height - edge)}px round 14px 14px 0 0)`;
        }
        document.body.append(stamp);
        const rebound = stamp.animate([
          { transform: 'scale(1)', opacity: 1 },
          { offset: 0.45, transform: 'scale(1.022)', opacity: 0.95 },
          { transform: 'scale(1.015)', opacity: 0 },
        ], { duration: 180, easing: 'ease-out' });
        stamps.add(rebound);
        rebound.onfinish = rebound.oncancel = () => {
          stamp.remove();
          stamps.delete(rebound);
        };
      }
      cancelGesture();
      callbacksRef.current.onComplete(id);
    };

    const beginSort = (g: GestureState) => {
      if (g.timer) {
        clearTimeout(g.timer);
        g.timer = undefined;
      }
      g.el.classList.remove('holding');
      const section = g.el.closest<HTMLElement>('.group');
      if (!section || !section.dataset.pile) return;
      cancelFlights();
      document.body.classList.add('is-sorting');
      const lifted = g.whole ? section : g.el;
      const geometry = readSortGeometry(root, scrollArea);
      const box = lifted.getBoundingClientRect();
      const ghost = fixedCopy(lifted, box, 'sort-ghost');
      if (!g.whole) ghost.classList.add('front');
      const marker = document.createElement('div');
      marker.className = 'sort-marker';
      marker.setAttribute('aria-hidden', 'true');
      marker.hidden = true;
      document.body.append(ghost, marker);
      lifted.classList.add('sort-source');
      g.sort = { key: section.dataset.pile, lifted, ghost, marker, geometry,
        scrollTop: geometry.initialScroll, target: null, targetDirty: true,
        lastX: g.x, lastY: g.y, lastFrame: performance.now(), angle: 0 };
    };

    const updateTarget = (g: GestureState, s: SortState, x: number, y: number) => {
      const previous = s.target;
      const next = sortTarget(s.geometry, s.scrollTop, x, y, s.key, g.id, g.whole);
      s.target = next;
      s.targetDirty = false;
      const marker = s.marker;
      if (Boolean(previous) !== Boolean(next)) marker.hidden = !next;
      if (!next) return;
      if (previous?.label !== next.label) marker.dataset.label = next.label;
      if (previous?.height !== next.height) {
        marker.classList.toggle('merge-marker', next.height > 0);
        marker.style.height = `${next.height}px`;
      }
      if (previous?.width !== next.width) marker.style.width = `${next.width}px`;
      if (previous?.left !== next.left || previous.top !== next.top) {
        marker.style.transform = `translate3d(${next.left}px, ${next.top}px, 0)`;
      }
    };

    const positionSort = (g: GestureState, s: SortState, x: number, y: number, now: number) => {
      if (s.targetDirty || x !== s.lastX || y !== s.lastY) updateTarget(g, s, x, y);
      const dt = Math.max(1, now - s.lastFrame);
      const targetAngle = Math.max(-3, Math.min(3, 2.4 * (x - s.lastX) / dt));
      s.angle += (targetAngle - s.angle) * (1 - Math.exp(-dt / 55));
      if (reducedMotion.matches || Math.abs(s.angle) < 0.02) s.angle = 0;
      s.lastX = x;
      s.lastY = y;
      s.lastFrame = now;
      const lift = reducedMotion.matches ? 0 : 3;
      s.ghost.style.transform = cardPose(x - g.x, y - g.y - lift, lift ? 1.025 : 1, s.angle);
    };

    const trackSort = (g: GestureState, x: number, y: number) => {
      g.latestX = x;
      g.latestY = y;
      if (g.frame !== undefined || !g.sort) return;
      g.frame = requestAnimationFrame((now) => {
        g.frame = undefined;
        const s = g.sort;
        if (gesture !== g || !s) return;
        const px = g.latestX ?? x;
        const py = g.latestY ?? y;
        const bounds = s.geometry.viewport;
        const top = bounds.top + 52;
        const bottom = bounds.bottom - 52;
        const speed = py < top ? (py - top) / 4 : py > bottom ? (py - bottom) / 4 : 0;
        const dt = Math.min(32, Math.max(1, now - s.lastFrame));
        if (speed && px >= bounds.left && px < bounds.right &&
            (speed < 0 ? s.scrollTop > 0 : s.scrollTop < s.geometry.maxScroll)) {
          scrollArea.scrollBy({ top: Math.sign(speed) * Math.ceil(Math.abs(speed) * dt / (1000 / 60)),
            behavior: 'instant' });
          // The scroll event supplies the actual (possibly clamped) offset and schedules the next hit test.
        }
        positionSort(g, s, px, py, now);
        if (s.angle) trackSort(g, px, py);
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

      suspendTilt(true);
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
        gesture.timer = setTimeout(() => completeHold(el, id), HOLD_MS);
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
      if (sort) {
        const offset = scrollArea.scrollTop;
        sort.targetDirty ||= sort.scrollTop !== offset;
        sort.scrollTop = offset;
        positionSort(g, sort, e.clientX, e.clientY, performance.now());
      }
      const instruction = sort?.target?.instruction;
      const sourceKey = sort?.key ?? '';
      if (sort) {
        if (instruction && sourceKey) {
          // Measure the committed destination while is-sorting still fixes every card at rest.
          flushSync(() => callbacksRef.current.onPlace(id, sourceKey, instruction, sort.ghost));
        }
      }
      cancelGesture();
      if (!sort && performance.now() - at < 270) {
        if (grip) callbacksRef.current.onOpenPlacement(id, whole);
        else triggerTap(id, extra);
      }
    };

    const onScroll = () => {
      const g = gesture;
      if (!g?.sort) return;
      const offset = scrollArea.scrollTop;
      if (g.sort.scrollTop === offset) return;
      g.sort.scrollTop = offset;
      g.sort.targetDirty = true;
      trackSort(g, g.latestX ?? g.x, g.latestY ?? g.y);
    };

    const onResize = () => {
      const g = gesture;
      if (!g?.sort) return;
      g.sort.geometry = readSortGeometry(root, scrollArea);
      g.sort.scrollTop = g.sort.geometry.initialScroll;
      g.sort.targetDirty = true;
      trackSort(g, g.latestX ?? g.x, g.latestY ?? g.y);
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
      suspendTilt(true);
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
      gesture.timer = setTimeout(() => completeHold(el, cardId), HOLD_MS);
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

    const listeners = new AbortController();
    const { signal } = listeners;
    root.addEventListener('pointerdown', onPointerDown, { signal });
    root.addEventListener('lostpointercapture', onLostCapture, { signal });
    root.addEventListener('contextmenu', onContextMenu, { signal });
    root.addEventListener('click', onRootClick, { signal });
    root.addEventListener('keydown', onRootKeyDown, { signal });
    root.addEventListener('keyup', onRootKeyUp, { signal });
    root.addEventListener('focusout', onFocusOut, { signal });

    window.addEventListener('pointermove', onWindowPointerMove, { signal });
    window.addEventListener('pointerup', onWindowPointerUp, { signal });
    window.addEventListener('pointercancel', cancelGesture, { signal });
    window.addEventListener('resize', onResize, { signal });
    window.addEventListener('blur', cancelGesture, { signal });
    window.addEventListener('keydown', onWindowKeyDown, { signal });
    const scrollEvents = scrollArea === document.documentElement ? document : scrollArea;
    scrollEvents.addEventListener('scroll', onScroll, { passive: true, signal });
    document.addEventListener('visibilitychange', onVisibilityChange, { signal });
    const onMotionChange = () => {
      cancelStamps();
      if (gesture?.sort) trackSort(gesture, gesture.latestX ?? gesture.x, gesture.latestY ?? gesture.y);
    };
    reducedMotion.addEventListener('change', onMotionChange, { signal });

    return () => {
      cancelGesture();
      cancelStamps();
      listeners.abort();
    };
  }, [filtering, cancelFlights, suspendTilt]);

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
