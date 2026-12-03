import { useCallback, useEffect, useRef, type RefObject } from 'react';

export function useCardTilt(rootRef: RefObject<HTMLDivElement | null>) {
  const paused = useRef(false);
  const clear = useRef<(() => void) | null>(null);

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    let litCard: HTMLElement | null = null;
    let lightPoint: { x: number; y: number } | null = null;
    let lightFrame = 0;
    let lightBox: DOMRect | null = null;
    let lastLightTime = 0;
    // Resting sheen defaults to 36% / 0% and snaps to pointer on first hover; resting tilt is level.
    let lightX = 0.36;
    let lightY = 0;
    let tiltX = 0;
    let tiltY = 0;

    const lightMedia = window.matchMedia(
      '(hover: hover) and (prefers-reduced-motion: no-preference)',
    );

    const resetLight = (card: HTMLElement) => {
      delete card.dataset.lit;
      for (const property of ['--mx', '--my', '--tilt-x', '--tilt-y']) {
        card.style.removeProperty(property);
      }
    };

    const clearCardLight = () => {
      if (lightFrame) {
        cancelAnimationFrame(lightFrame);
        lightFrame = 0;
      }
      lightPoint = null;
      lightBox = null;
      lastLightTime = 0;
      lightX = 0.36;
      lightY = tiltX = tiltY = 0;
      if (litCard) {
        resetLight(litCard);
        litCard = null;
      }
    };

    const animateLight = (now: number) => {
      lightFrame = 0;
      const card = litCard;
      if (!lightPoint || !card?.matches('.deck > .task.front') || !card.isConnected) {
        clearCardLight();
        return;
      }
      if (!lightBox) {
        // The front is flush with the deck bottom. Its projected box moves under the pointer.
        const deckBox = card.parentElement!.getBoundingClientRect();
        const height = card.offsetHeight;
        lightBox = new DOMRect(deckBox.left, deckBox.bottom - height, deckBox.width, height);
      }
      const tx = Math.max(0, Math.min(1, (lightPoint.x - lightBox.left) / lightBox.width));
      const ty = Math.max(0, Math.min(1, (lightPoint.y - lightBox.top) / lightBox.height));
      const firstLit = !card.hasAttribute('data-lit');
      const follow = 1 - Math.exp(-Math.max(1, now - lastLightTime) / 24);
      lastLightTime = now;
      lightX = firstLit ? tx : lightX + (tx - lightX) * follow;
      lightY = firstLit ? ty : lightY + (ty - lightY) * follow;
      const targetTiltX = (0.5 - ty) * 4.4;
      const targetTiltY = (tx - 0.5) * 4.4;
      tiltX += (targetTiltX - tiltX) * follow;
      tiltY += (targetTiltY - tiltY) * follow;
      const settled = Math.max(Math.abs(tx - lightX), Math.abs(ty - lightY)) < 0.0005 &&
        Math.max(Math.abs(targetTiltX - tiltX), Math.abs(targetTiltY - tiltY)) < 0.003;
      if (settled) {
        lightX = tx;
        lightY = ty;
        tiltX = targetTiltX;
        tiltY = targetTiltY;
      }
      card.style.setProperty('--mx', `${lightX * 100}%`);
      card.style.setProperty('--my', `${lightY * 100}%`);
      card.style.setProperty('--tilt-x', `${tiltX}deg`);
      card.style.setProperty('--tilt-y', `${tiltY}deg`);
      if (firstLit) card.dataset.lit = '';
      if (!settled) lightFrame = requestAnimationFrame(animateLight);
    };

    const queueCardLight = () => {
      if (!litCard || lightFrame) return;
      lastLightTime = performance.now();
      lightFrame = requestAnimationFrame(animateLight);
    };

    clear.current = clearCardLight;
    const onPointer = (e: PointerEvent) => {
      if (paused.current || e.pointerType !== 'mouse' || e.buttons || !lightMedia.matches) {
        if (litCard) clearCardLight();
        return;
      }
      // pointerover selects the card; pointermove can re-acquire it after releasing a gesture.
      if (e.type === 'pointerover' || !litCard) {
        const card = e.target instanceof Element ? e.target.closest<HTMLElement>('.deck > .task.front') : null;
        if (card !== litCard) clearCardLight();
        litCard = card;
      }
      if (!litCard || (lightPoint?.x === e.clientX && lightPoint.y === e.clientY)) return;
      lightPoint = { x: e.clientX, y: e.clientY };
      queueCardLight();
    };
    const onPointerOut = (e: PointerEvent) => {
      if (litCard && !(e.relatedTarget instanceof Node && litCard.contains(e.relatedTarget))) clearCardLight();
    };
    const invalidateBounds = () => {
      lightBox = null;
      queueCardLight();
    };
    const listeners = new AbortController();
    const { signal } = listeners;
    root.addEventListener('pointerover', onPointer, { signal });
    root.addEventListener('pointermove', onPointer, { signal });
    root.addEventListener('pointerout', onPointerOut, { signal });
    document.addEventListener('scroll', invalidateBounds, { capture: true, passive: true, signal });
    window.addEventListener('resize', invalidateBounds, { signal });
    window.addEventListener('blur', clearCardLight, { signal });
    lightMedia.addEventListener('change', clearCardLight, { signal });
    return () => {
      listeners.abort();
      clearCardLight();
      clear.current = null;
    };
  }, [rootRef]);

  return useCallback((suspended: boolean) => {
    paused.current = suspended;
    if (suspended) clear.current?.();
  }, []);
}
