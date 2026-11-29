import { initialPresets, LookLibrarySchema, saveLookPreset, type LookPreset } from '../domain/lookPresets';
import type { TaskCard, WorkspaceKind } from '../domain/schemas';
import { migrateRawRecords } from './migrate';
import type { WorkspaceRepository } from './repository';

const PERSONAL_KEY = 'rixu.workbench.v1';
const SAMPLE_KEY = 'rixu.workbench.sample.v1';
const PRESETS_KEY = 'rixu.look-presets.v1';
const HINT_SEEN_KEY = 'rixu.workbench.hint-seen.v1';

function storageKeyFor(kind: WorkspaceKind): string {
  return kind === 'personal' ? PERSONAL_KEY : SAMPLE_KEY;
}

export class LocalStorageRepository implements WorkspaceRepository {
  readRawEntries(): Record<string, string> {
    const storage = window.localStorage;
    const entries: Record<string, string> = {};
    for (let index = 0; index < storage.length; index++) {
      const key = storage.key(index);
      if (!key?.startsWith('rixu.')) continue;
      const raw = storage.getItem(key);
      if (raw !== null) entries[key] = raw;
    }
    return entries;
  }

  loadPresets(): LookPreset[] {
    const raw = window.localStorage.getItem(PRESETS_KEY);
    return raw === null ? initialPresets : LookLibrarySchema.parse(JSON.parse(raw));
  }

  savePreset(draft: LookPreset): LookPreset[] {
    const next = saveLookPreset(this.loadPresets(), draft);
    window.localStorage.setItem(PRESETS_KEY, JSON.stringify(next));
    return next;
  }

  deletePreset(id: string): LookPreset[] {
    const next = this.loadPresets().filter((preset) => preset.id !== id);
    window.localStorage.setItem(PRESETS_KEY, JSON.stringify(next));
    return next;
  }

  subscribePresetChanges(listener: () => void): () => void {
    const handler = (event: StorageEvent) => {
      if (event.key === PRESETS_KEY || event.key === null) listener();
    };
    window.addEventListener('storage', handler);
    return () => window.removeEventListener('storage', handler);
  }

  hasPersonalWorkspace(): boolean {
    if (typeof window === 'undefined') return false;
    return window.localStorage.getItem(PERSONAL_KEY) !== null;
  }

  load(kind: WorkspaceKind): TaskCard[] | null {
    if (typeof window === 'undefined') return null;
    const raw = window.localStorage.getItem(storageKeyFor(kind));
    if (raw === null) return null;
    const parsed: unknown = JSON.parse(raw);
    return migrateRawRecords(parsed);
  }

  save(kind: WorkspaceKind, records: readonly TaskCard[]): void {
    if (typeof window === 'undefined') return;
    window.localStorage.setItem(storageKeyFor(kind), JSON.stringify(records));
  }

  hasSeenFirstHint(): boolean {
    if (typeof window === 'undefined') return true;
    return window.localStorage.getItem(HINT_SEEN_KEY) !== null;
  }

  markFirstHintSeen(): void {
    if (typeof window === 'undefined') return;
    window.localStorage.setItem(HINT_SEEN_KEY, '1');
  }

  subscribeExternalChange(listener: (changedKind: WorkspaceKind) => void): () => void {
    if (typeof window === 'undefined') return () => {};
    const handler = (event: StorageEvent) => {
      if (event.key === PERSONAL_KEY) listener('personal');
      else if (event.key === SAMPLE_KEY) listener('sample');
    };
    window.addEventListener('storage', handler);
    return () => window.removeEventListener('storage', handler);
  }
}

export const workspaceRepository = new LocalStorageRepository();
