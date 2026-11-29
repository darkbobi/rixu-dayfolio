'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import type { PagePile } from '@/domain/piles';
import type { PlacementInstruction, TaskCard } from '@/domain/schemas';
import { Icon } from './Icons';

interface PlacementModalProps {
  open: boolean;
  card: TaskCard | null;
  whole: boolean;
  piles: readonly PagePile[];
  onClose: () => void;
  onPlace: (cardId: string, sourceKey: string, instruction: PlacementInstruction) => void;
}

export function PlacementModal({ open, card, whole, piles, onClose, onPlace }: PlacementModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [selectedIdx, setSelectedIdx] = useState(0);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open) {
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [open]);

  const source = useMemo(() => (card ? piles.find((p) => p.cards.some((c) => c.id === card.id)) : undefined), [card, piles]);

  const positionChoices = useMemo(() => {
    if (!source) return [];
    const options: Array<{ label: string; action: PlacementInstruction }> = [];
    for (const column of [0, 1] as const) {
      const laneName = column ? '右列' : '左列';
      const inLane = piles.filter((p) => p.column === column);
      for (const pile of inLane) {
        if (pile === source && (whole || source.cards.length === 1)) continue;
        const frontCard = pile.cards.at(-1);
        if (!frontCard) continue;
        options.push({
          label: `${laneName} · 「${pile.name || frontCard.title}」之前`,
          action: { mode: 'place', key: pile.key, whole, after: false },
        });
      }
      options.push({
        label: `${laneName}${inLane.length ? ' · 末尾' : ' · 首位'}`,
        action: { mode: 'place', column, whole },
      });
    }
    return options;
  }, [piles, source, whole]);

  if (!card || !source) return null;

  const mergeTargets = !whole
    ? piles.filter((p) => p !== source).map((p) => ({ pile: p, front: p.cards.at(-1) }))
    : [];

  return (
    <dialog
      ref={dialogRef}
      id="placement"
      aria-labelledby="placementTitle"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === dialogRef.current) onClose();
      }}
    >
      <div className="dialog-head">
        <h2 id="placementTitle">{whole ? '移动位置' : `摆放「${card.title}」`}</h2>
        <button type="button" className="icon" onClick={onClose} aria-label="关闭">
          <Icon name="close" />
        </button>
      </div>

      <div id="placementChoices" className="form-body">
        <label>
          摆放位置
          <select value={selectedIdx} onChange={(e) => setSelectedIdx(Number(e.target.value))}>
            {positionChoices.map((opt, idx) => (
              <option key={opt.label} value={idx}>
                {opt.label}
              </option>
            ))}
          </select>
        </label>

        <button
          type="button"
          className="primary"
          onClick={() => {
            const chosen = positionChoices[selectedIdx];
            if (chosen) {
              onClose();
              onPlace(card.id, source.key, chosen.action);
            }
          }}
        >
          放到这里
        </button>

        {mergeTargets.map(({ pile, front }) =>
          front ? (
            <button
              key={pile.key}
              type="button"
              className="outline"
              onClick={() => {
                onClose();
                onPlace(card.id, source.key, {
                  mode: 'insert',
                  key: pile.key,
                  targetId: front.id,
                  after: true,
                });
              }}
            >
              叠到「{pile.name || front.title}」上
            </button>
          ) : null,
        )}
      </div>
    </dialog>
  );
}
