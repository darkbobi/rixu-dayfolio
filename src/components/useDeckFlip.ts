import { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useRef, type Ref, type RefObject } from 'react';

export interface DeckMotion {
  capture: (liftedId: string, ghost?: HTMLElement, receivingPile?: string) => void;
}

const cardSelector = '.deck > .task[data-id]';
export const reduceMotionQuery = '(prefers-reduced-motion: reduce)';

interface CardPosition {
  rect: DOMRect;
  width: number;
  angle: number;
  front: boolean;
}

interface DeckSnapshot {
  positions: Map<string, CardPosition>;
  liftedId: string;
  fromDrag: boolean;
  receivingPile?: string;
}

// Unit step response of an underdamped spring. End at its second equilibrium
// crossing, after one 1.5% overshoot. Sample at 5 ms across the 360 ms flight.
const damping = 0.8;
const decay = damping / Math.sqrt(1 - damping ** 2);
const phase = 2 * Math.PI - Math.acos(damping);
const landingEase = 'linear(' + Array.from({ length: 73 }, (_, i) => {
  const t = phase * i / 72;
  return (1 - Math.exp(-decay * t) * (Math.cos(t) + decay * Math.sin(t))).toFixed(5);
}).join(', ') + ')';

export function cardPose(x: number, y: number, scale: number, angle = 0) {
  return `translate3d(${x}px, ${y}px, 0) rotate(${angle}deg) scale(${scale})`;
}

export function useDeckFlip(rootRef: RefObject<HTMLDivElement | null>, motionRef: Ref<DeckMotion>) {
  const firstRects = useRef<DeckSnapshot | null>(null);
  const flights = useRef(new Map<Animation, () => void>());
  const cancelFlights = useCallback(() => {
    for (const [flight, release] of flights.current) {
      flight.cancel();
      release();
    }
  }, []);

  useImperativeHandle(motionRef, () => ({
    capture(liftedId, ghost, receivingPile) {
      const root = rootRef.current;
      if (!root || window.matchMedia(reduceMotionQuery).matches) return;
      const positions = new Map<string, CardPosition>();
      const record = (card: HTMLElement, ghostMatrix?: DOMMatrixReadOnly) => {
        const rect = card.getBoundingClientRect();
        if (card.dataset.id) positions.set(card.dataset.id, {
          rect,
          front: card.classList.contains('front'),
          width: ghostMatrix ? card.offsetWidth * Math.hypot(ghostMatrix.a, ghostMatrix.b) : rect.width,
          angle: ghostMatrix ? Math.atan2(ghostMatrix.b, ghostMatrix.a) * 180 / Math.PI : 0,
        });
      };
      for (const card of root.querySelectorAll<HTMLElement>(cardSelector)) record(card);
      // Start the lifted cards at the pointer release position, including whole-pile drops.
      if (ghost) {
        const matrix = new DOMMatrixReadOnly(getComputedStyle(ghost).transform);
        if (ghost.matches('.task')) record(ghost, matrix);
        else ghost.querySelectorAll<HTMLElement>('.deck > .task').forEach(card => record(card, matrix));
      }
      firstRects.current = { positions, liftedId, fromDrag: Boolean(ghost), receivingPile };
      cancelFlights();
    },
  }), [rootRef, cancelFlights]);

  useLayoutEffect(() => {
    const first = firstRects.current;
    firstRects.current = null;
    const root = rootRef.current;
    if (!first || !root || window.matchMedia(reduceMotionQuery).matches) return;
    const receivingDeck = first.receivingPile
      ? root.querySelector<HTMLElement>(`.group[data-pile="${CSS.escape(first.receivingPile)}"] > .deck`)
      : null;
    const insertedCard = receivingDeck?.querySelector<HTMLElement>(`.task[data-id="${CSS.escape(first.liftedId)}"]`);
    const insertedIndex = Number(insertedCard?.style.getPropertyValue('--pos'));
    if (!first.fromDrag) root.dataset.measuring = '';
    const moves = Array.from(root.querySelectorAll<HTMLElement>(cardSelector), card => {
      const before = card.dataset.id && first.positions.get(card.dataset.id);
      const after = card.getBoundingClientRect();
      if (!before || !after.width || (before.rect.bottom < 0 && after.bottom < 0) ||
          (before.rect.top > window.innerHeight && after.top > window.innerHeight)) return null;
      return { card, changeFace: !!receivingDeck && before.front !== card.classList.contains('front'),
        dx: before.rect.left - after.left + (before.rect.width - after.width) / 2,
        dy: before.rect.top - after.top + (before.rect.height - after.height) / 2,
        scale: before.width / after.width, angle: before.angle };
    });
    if (!first.fromDrag) delete root.dataset.measuring;
    const laneCounts = new Map<Element | null, number>();
    for (const move of moves) {
      if (!move) continue;
      const { card, dx, dy, scale, angle, changeFace } = move;
      if (!dx && !dy && scale === 1 && !angle && !changeFace) continue;
      const lifted = card.dataset.id === first.liftedId;
      const receiving = card.parentElement === receivingDeck && !!insertedCard;
      const start = { transform: cardPose(dx, dy, scale, angle) };
      const rest = { transform: cardPose(0, 0, 1) };
      const lane = card.closest('.pile-lane');
      const index = laneCounts.get(lane) ?? 0;
      if (!lifted) laneCounts.set(lane, index + 1);
      // Immediate neighbours make room together. Stagger the rest outwards from the slot.
      const order = receiving ? Math.max(0, Math.abs(Number(card.style.getPropertyValue('--pos')) - insertedIndex) - 1) : index + 1;
      const flight = card.animate(lifted && receiving && first.fromDrag
        ? [{ ...start, opacity: 0.9 }, { ...rest, opacity: 1 }]
        : [start, rest], {
        duration: lifted || receiving ? 360 : 245,
        delay: lifted ? 0 : Math.min(order * 18, 72),
        fill: 'backwards',
        easing: lifted || receiving ? landingEase : 'cubic-bezier(0.22, 1, 0.36, 1)',
      });
      if (changeFace) card.dataset.changingFace = '';
      if (lifted && receiving && !card.classList.contains('front')) card.dataset.tucking = '';
      const deck = lifted ? card.closest<HTMLElement>('.deck') : null;
      if (deck) {
        deck.dataset.liftedDeck = '';
        card.dataset.lifted = '';
      }
      const settlingGlass = !lifted && card.dataset.edition === 'glass';
      if (settlingGlass) card.dataset.settling = '';

      const running = flights.current;
      const release = () => {
        if (!running.delete(flight)) return;
        if (changeFace) delete card.dataset.changingFace;
        if (lifted && receiving) delete card.dataset.tucking;
        if (deck) {
          delete deck.dataset.liftedDeck;
          delete card.dataset.lifted;
        }
        if (settlingGlass) delete card.dataset.settling;
      };
      running.set(flight, release);
      flight.onfinish = flight.oncancel = release;
    }
  });

  useEffect(() => {
    const media = window.matchMedia(reduceMotionQuery);
    media.addEventListener('change', cancelFlights);
    return () => {
      media.removeEventListener('change', cancelFlights);
      cancelFlights();
    };
  }, [cancelFlights]);

  return cancelFlights;
}
