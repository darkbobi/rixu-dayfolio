'use client';

import { useEffect, useRef, useState } from 'react';
import { EDITIONS, PATTERNS, THEMES } from '@/domain/constants';
import { anchorOf, classifyTask, deadlineText, editionOf, shortStamp, weekdayOf } from '@/domain/schedule';
import type { CardEdition, CardLook, CardPattern, CardTheme, TaskCard } from '@/domain/schemas';
import { Icon } from './Icons';
import { TaskCardView } from './TaskCardView';

interface AppearanceModalProps {
  open: boolean;
  cards: readonly TaskCard[];
  initialCardId: string | null;
  onClose: () => void;
  onApply: (cardId: string, look: CardLook) => void;
}

export function AppearanceModal({ open, cards, initialCardId, onClose, onApply }: AppearanceModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const initialCard = cards.find((c) => c.id === initialCardId) ?? cards[0] ?? null;

  const [selectedId, setSelectedId] = useState<string>(initialCard?.id ?? '');
  const [draft, setDraft] = useState<CardLook>(
    initialCard ? { ...initialCard.look } : { theme: 'amber', pattern: 'orbit' },
  );

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open) {
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [open]);

  const currentCard = cards.find((c) => c.id === selectedId) ?? cards[0] ?? null;
  const siblings = currentCard
    ? cards
        .filter(
          (item) =>
            item.id !== currentCard.id &&
            classifyTask(item) === classifyTask(currentCard) &&
            (item.layout?.pile ?? 'inbox') === (currentCard.layout?.pile ?? 'inbox'),
        )
        .slice(-1)
    : [];

  const handleSelectCard = (id: string) => {
    setSelectedId(id);
    const next = cards.find((c) => c.id === id);
    if (next) setDraft({ ...next.look });
  };

  return (
    <dialog
      ref={dialogRef}
      id="looks"
      aria-labelledby="looksTitle"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === dialogRef.current) onClose();
      }}
    >
      <div className="dialog-head">
        <h2 id="looksTitle">卡片外观</h2>
        <button type="button" className="icon" onClick={onClose} aria-label="关闭">
          <Icon name="close" />
        </button>
      </div>

      {currentCard && (
        <div className="form-body">
          <div className="look-controls">
            <label>
              选择卡片
              <select value={currentCard.id} onChange={(e) => handleSelectCard(e.target.value)}>
                {cards.map((t) => {
                  const anchor = anchorOf(t);
                  return (
                    <option key={t.id} value={t.id}>
                      {weekdayOf(anchor)} {t.start ? shortStamp(t.start) : deadlineText(t.deadline)} · {t.title}
                    </option>
                  );
                })}
              </select>
            </label>

            <fieldset>
              <legend>卡片配色</legend>
              <div className="swatches">
                {(Object.entries(THEMES) as Array<[CardTheme, (typeof THEMES)[CardTheme]]>).map(
                  ([key, palette]) => {
                    const done = Boolean(currentCard.completed);
                    return (
                      <button
                        key={key}
                        type="button"
                        className="swatch"
                        title={palette.name}
                        aria-label={palette.name}
                        aria-pressed={key === draft.theme}
                        style={
                          {
                            '--sample': done ? palette.dark : palette.light,
                            color: done ? palette.foil : palette.ink,
                          } as React.CSSProperties
                        }
                        onClick={() => setDraft((prev) => ({ ...prev, theme: key }))}
                      >
                        <Icon name="check" />
                      </button>
                    );
                  },
                )}
              </div>
            </fieldset>

            <label>
              卡面线纹
              <select
                value={draft.pattern}
                onChange={(e) => setDraft((prev) => ({ ...prev, pattern: e.target.value as CardPattern }))}
              >
                {(Object.entries(PATTERNS) as Array<[CardPattern, string]>).map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <fieldset>
            <legend>选择版式</legend>
            <div id="editionGallery">
              {(Object.entries(EDITIONS) as Array<[CardEdition, string]>).map(([edition, name]) => {
                const checked = edition === editionOf(draft);
                return (
                  <label key={edition} className="edition-option">
                    <input
                      type="radio"
                      name="lookEdition"
                      value={edition}
                      checked={checked}
                      aria-label={name}
                      onChange={() =>
                        setDraft((prev) => {
                          const next: CardLook = { theme: prev.theme, pattern: prev.pattern };
                          if (edition !== 'relief') next.edition = edition;
                          return next;
                        })
                      }
                    />
                    <span className="edition-name">{name}</span>
                    <span
                      className="edition-sample"
                      style={{ '--back-count': siblings.length } as React.CSSProperties}
                      aria-hidden="true"
                    >
                      {siblings.map((back) => (
                        <TaskCardView
                          key={back.id}
                          card={{ ...back, look: { ...back.look, edition } }}
                          front={false}
                          pos={0}
                          behind={1}
                          preview
                        />
                      ))}
                      <TaskCardView
                        card={{ ...currentCard, look: { ...draft, edition } }}
                        front
                        pos={siblings.length}
                        behind={0}
                        preview
                      />
                    </span>
                  </label>
                );
              })}
            </div>
          </fieldset>
        </div>
      )}

      <div className="dialog-foot">
        <button type="button" className="outline" onClick={onClose}>
          取消
        </button>
        <button
          type="button"
          className="primary"
          onClick={() => {
            if (currentCard) onApply(currentCard.id, { ...draft });
          }}
        >
          应用外观
        </button>
      </div>
    </dialog>
  );
}
