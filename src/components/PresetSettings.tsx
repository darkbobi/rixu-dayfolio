'use client';

import { useEffect, useRef, useState } from 'react';
import { EDITIONS, PATTERNS, THEMES } from '@/domain/constants';
import { type LookPreset } from '@/domain/lookPresets';
import { editionOf } from '@/domain/schedule';
import { CardEditionSchema, CardPatternSchema, CardThemeSchema, type TaskCard } from '@/domain/schemas';
import { Icon } from './Icons';
import { TaskCardView } from './TaskCardView';

const example: TaskCard = {
  id: 'preview', title: '挑选读书会篇目', serial: 28, body: '留一段时间，读一篇喜欢的文字。',
  start: null, deadline: '2026-11-28T14:30', completed: null, deletedAt: null,
  createdAt: '2026-11-28', updatedAt: '2026-11-28', schemaVersion: 2,
  look: { theme: 'amber', edition: 'relief', pattern: 'orbit' },
};

interface Props {
  presets: readonly LookPreset[];
  onDelete: (id: string) => string | null;
  onSave: (draft: LookPreset) => string | null;
  onClose: () => void;
}

export function PresetSettings({ presets, onSave, onDelete, onClose }: Props) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const newButton = useRef<HTMLButtonElement>(null);
  const nameInput = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState<LookPreset | null>(null);
  const [error, setError] = useState('');
  const savedPreset = presets.find((preset) => preset.id === draft?.id);
  const editing = draft !== null;

  useEffect(() => {
    const dialog = dialogRef.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);

  useEffect(() => {
    if (editing) nameInput.current?.focus();
    else newButton.current?.focus();
  }, [editing]);

  return (
    <dialog ref={dialogRef} className="preset-settings" aria-labelledby="preset-heading"
      onCancel={(event) => { event.preventDefault(); onClose(); }}>
      <div className="dialog-head">
        <h2 id="preset-heading">{draft ? '设计预设' : '外观预设'}</h2>
        <button type="button" className="icon" aria-label="关闭" onClick={onClose}><Icon name="close" /></button>
      </div>
      {draft ? (
        <form onSubmit={(event) => {
          event.preventDefault();
          const message = onSave(draft);
          if (message) setError(message);
          else setDraft(null);
        }}>
          <div className="form-body">
            <label>预设名称<input ref={nameInput} value={draft.name} required maxLength={24}
              placeholder="给这套搭配起个名字" onChange={(event) => {
                setError('');
                setDraft({ ...draft, name: event.target.value });
              }} /></label>
            <fieldset><legend>配色</legend><div className="look-row">
              {CardThemeSchema.options.map((theme) => (
                <button type="button" key={theme} className="look-dot" title={THEMES[theme].name}
                  aria-label={THEMES[theme].name} aria-pressed={theme === draft.look.theme}
                  onClick={() => setDraft({ ...draft, look: { ...draft.look, theme } })}>
                  <span style={{ background: THEMES[theme].light, color: THEMES[theme].ink }}>
                    {theme === draft.look.theme && <Icon name="check" />}
                  </span>
                </button>
              ))}
            </div></fieldset>
            <fieldset><legend>版式</legend><div className="preset-grid edition-choices">
              {CardEditionSchema.options.map((edition) => (
                <button type="button" key={edition} className="preset-tile" aria-label={EDITIONS[edition]} aria-pressed={edition === editionOf(draft.look)}
                  onClick={() => setDraft({ ...draft, look: { ...draft.look, edition } })}>
                  <TaskCardView front preview card={{ ...example, look: { ...draft.look, edition } }} />
                  <span>{EDITIONS[edition]}</span>
                </button>
              ))}
            </div></fieldset>
            <fieldset><legend>线纹</legend><div className="look-row">
              {CardPatternSchema.options.map((pattern) => (
                <button type="button" key={pattern} className="look-pill" aria-pressed={pattern === draft.look.pattern}
                  onClick={() => setDraft({ ...draft, look: { ...draft.look, pattern } })}>{PATTERNS[pattern]}</button>
              ))}
            </div></fieldset>
            {error && <p role="alert">{error}</p>}
          </div>
          <div className="dialog-foot preset-edit-actions">
            {savedPreset && (
              <button type="button" className="danger" onClick={() => {
                if (!window.confirm(`删除预设「${savedPreset.name}」？已使用它的卡片会保留当前外观。`)) return;
                const message = onDelete(savedPreset.id);
                if (message) setError(message);
                else setDraft(null);
              }}>删除预设</button>
            )}
            <button type="button" className="outline" onClick={() => setDraft(null)}>取消</button>
            <button type="submit" className="primary">保存预设</button>
          </div>
        </form>
      ) : (
        <div className="form-body">
          <button type="button" ref={newButton} className="outline new-preset" onClick={() => {
            setError('');
            setDraft({ id: crypto.randomUUID(), name: '', look: { ...example.look } });
          }}><Icon name="plus" />新建预设</button>
          <div className="preset-grid">
            {presets.map((preset) => (
              <button type="button" className="preset-tile" key={preset.id} aria-label={`编辑${preset.name}`}
                onClick={() => { setError(''); setDraft(preset); }}>
                <TaskCardView front preview card={{ ...example, look: preset.look }} />
                <span>{preset.name}</span>
              </button>
            ))}
          </div>
        </div>
      )}
    </dialog>
  );
}
