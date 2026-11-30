import type { LookPreset } from '../domain/lookPresets';
import type { CardEvent, SyncRequest, SyncResponse } from '../domain/sync';
import type { TaskCard, WorkspaceKind } from '../domain/schemas';

/** 本机持久化与云端增量确认的统一边界。 */
export interface WorkspaceRepository {
  readSyncMetadata(): {
    lastSyncedAt: string | null;
    presetsUpdatedAt: string | null;
    pendingEvents: CardEvent[];
    presetsDirty: boolean;
  };
  request(user: string): SyncRequest;
  acknowledge(user: string, sent: SyncRequest, result: SyncResponse): void;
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
