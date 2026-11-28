'use client';

import { useEffect, useRef, useState } from 'react';
import { EDITIONS, PATTERNS, THEMES } from '@/domain/constants';
import { editionOf } from '@/domain/schedule';
import { CardPatternSchema, CardThemeSchema, type CardEdition, type CardLook, type TaskCard } from '@/domain/schemas';
import { Icon } from './Icons';

const editions = ['relief', 'gilt', 'glass', 'grid', 'ticket', 'foil'] as const satisfies readonly CardEdition[];

function pick<T>(items: readonly [T, ...T[]]): T {
  return items[Math.floor(Math.random() * items.length)] ?? items[0];
}

interface LookStripProps {
  card: TaskCard;
  onApply: (id: string, look: CardLook) => void;
  onClose: () => void;
}

export function LookStrip({ card, onApply, onClose }: LookStripProps) {
  const panel = useRef<HTMLDivElement>(null);
  const [original] = useState(() => ({ ...card.look }));
  const { look } = card;

  useEffect(() => {
    const trigger = document.getElementById(`look-trigger-${card.id}`);
    panel.current?.closest('.group')?.scrollIntoView({ block: 'nearest' });
    panel.current?.querySelector<HTMLButtonElement>('[aria-pressed="true"]')?.focus({ preventScroll: true });
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && !panel.current?.contains(event.target) && !trigger?.contains(event.target)) {
        onClose();
      }
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
        trigger?.focus({ preventScroll: true });
      }
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', escape);
    };
  }, [card.id, onClose]);

  function shuffle() {
    const themes = CardThemeSchema.options;
    const offset = 1 + Math.floor(Math.random() * (themes.length - 1));
    const theme = themes[(themes.indexOf(look.theme) + offset) % themes.length] ?? themes[0];
    onApply(card.id, { theme, edition: pick(editions), pattern: pick(CardPatternSchema.options) });
  }

  return (
    <div ref={panel} id="desk-look-strip" className="look-strip" role="group" aria-label={`${card.title}的外观`}>
      <div className="look-row" role="group" aria-label="配色">
        {CardThemeSchema.options.map((theme) => {
          const palette = THEMES[theme];
          return (
            <button key={theme} type="button" className="look-dot" title={palette.name}
              aria-label={palette.name} aria-pressed={theme === look.theme}
              onClick={() => onApply(card.id, { ...look, theme })}>
              <span style={{ background: card.completed ? palette.dark : palette.light, color: card.completed ? palette.foil : palette.ink }}>
                {theme === look.theme && <Icon name="check" />}
              </span>
            </button>
          );
        })}
        <button type="button" className="look-pill" onClick={shuffle}>随机</button>
      </div>
      <div className="look-row" role="group" aria-label="版式">
        {editions.map((edition) => (
          <button key={edition} type="button" className="look-pill" aria-pressed={editionOf(look) === edition}
            onClick={() => onApply(card.id, { ...look, edition })}>{EDITIONS[edition]}</button>
        ))}
      </div>
      <div className="look-row" role="group" aria-label="线纹与操作">
        {CardPatternSchema.options.map((pattern) => (
          <button key={pattern} type="button" className="look-pill" aria-pressed={look.pattern === pattern}
            onClick={() => onApply(card.id, { ...look, pattern })}>{PATTERNS[pattern]}</button>
        ))}
        <div className="look-actions">
          <button type="button" className="look-pill" onClick={() => onApply(card.id, original)}>恢复原样</button>
          <button type="button" className="look-pill look-done" onClick={() => {
            onClose();
            document.getElementById(`look-trigger-${card.id}`)?.focus({ preventScroll: true });
          }}>完成</button>
        </div>
      </div>
    </div>
  );
}
