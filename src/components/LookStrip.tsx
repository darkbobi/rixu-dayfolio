'use client';

import { useEffect, useRef } from 'react';
import { sameLook, type LookPreset } from '@/domain/lookPresets';
import type { CardLook, TaskCard } from '@/domain/schemas';
import { TaskCardView } from './TaskCardView';

interface LookStripProps {
  presets: readonly LookPreset[];
  card: TaskCard;
  onApply: (id: string, look: CardLook) => void;
  onClose: () => void;
}

export function LookStrip({ presets, card, onApply, onClose }: LookStripProps) {
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const trigger = document.getElementById(`look-trigger-${card.id}`);
    panel.current?.closest('.group')?.scrollIntoView({ block: 'nearest' });
    const selected = panel.current?.querySelector<HTMLButtonElement>('[aria-pressed="true"]');
    (selected ?? panel.current?.querySelector('button'))?.focus({ preventScroll: true });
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

  return (
    <div ref={panel} id="desk-look-strip" className="look-strip preset-grid" role="group" aria-label={`${card.title}的外观预设`}>
      {presets.length === 0 && <p className="preset-empty">暂无预设，可在右上角「外观预设」中新建。</p>}
      {presets.map((preset) => (
        <button key={preset.id} type="button" className="preset-tile" aria-label={preset.name} aria-pressed={sameLook(card.look, preset.look)}
          onClick={() => onApply(card.id, preset.look)}>
          <TaskCardView front preview card={{ ...card, look: preset.look }} />
          <span>{preset.name}</span>
        </button>
      ))}
    </div>
  );
}
