import type { TaskCard, WorkspaceKind } from '../domain/schemas';
import { migrateRawRecords } from './migrate';
import type { WorkspaceRepository } from './repository';

const PERSONAL_KEY = 'rixu.workbench.v1';
const SAMPLE_KEY = 'rixu.workbench.sample.v1';
const HINT_SEEN_KEY = 'rixu.workbench.hint-seen.v1';

function storageKeyFor(kind: WorkspaceKind): string {
  return kind === 'personal' ? PERSONAL_KEY : SAMPLE_KEY;
}

export class LocalStorageRepository implements WorkspaceRepository {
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
