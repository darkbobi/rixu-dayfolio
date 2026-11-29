import type { LookPreset } from '../domain/lookPresets';
import type { TaskCard, WorkspaceKind } from '../domain/schemas';

/**
 * Storage boundary contract.
 * Phase 1 uses LocalStorageRepository; Phase 2 plugs in Supabase/Postgres CloudSyncRepository
 * behind this exact interface without touching UI components.
 */
export interface WorkspaceRepository {
  readRawEntries(): Record<string, string>;
  loadPresets(): LookPreset[];
  deletePreset(id: string): LookPreset[];
  savePreset(draft: LookPreset): LookPreset[];
  subscribePresetChanges(listener: () => void): () => void;
  hasPersonalWorkspace(): boolean;
  load(kind: WorkspaceKind): TaskCard[] | null;
  save(kind: WorkspaceKind, records: readonly TaskCard[]): void;
  hasSeenFirstHint(): boolean;
  markFirstHintSeen(): void;
  subscribeExternalChange(listener: (changedKind: WorkspaceKind) => void): () => void;
}
