import { z } from 'zod';
import {
  initialPresets,
  LookLibrarySchema,
  saveLookPreset,
  sameLook,
  type LookPreset,
} from '../domain/lookPresets';
import { TaskCardSchema, type TaskCard, type WorkspaceKind } from '../domain/schemas';
import {
  AccountSchema,
  CardEventSchema,
  diffCardEvents,
  mergeSyncedCards,
  pickNewerPresets,
  type SyncRequest,
  type SyncResponse,
} from '../domain/sync';
import { migrateRawRecords } from './migrate';
import type { WorkspaceRepository } from './repository';

const PERSONAL = 'rixu.workbench.v1';
const PRESETS = 'rixu.look-presets.v1';
const SAMPLE = 'rixu.workbench.sample.v1';
const ACTIVE = 'rixu.cloud.profile';
const HINT = 'rixu.workbench.hint-seen.v1';
const Profile = z.object({ slot: z.string().min(1), user: AccountSchema.nullable() });
const instant = z.string().datetime({ offset: true }).nullable();
const State = z.object({
  personal: z.boolean(),
  cards: z.array(TaskCardSchema),
  presets: LookLibrarySchema,
  presetsUpdatedAt: instant,
  lastSyncedAt: instant,
  pendingEvents: z.array(CardEventSchema),
  presetsDirty: z.boolean(),
});
const storage = () => window.localStorage;
function read<T>(key: string, schema: z.ZodType<T>, fallback: T): T {
  const raw = storage().getItem(key);
  return raw === null ? fallback : schema.parse(JSON.parse(raw));
}
const keyFor = (slot: string) => 'rixu.cloud.workspace.' + slot;
const later = (stamp: string | null) =>
  new Date(Math.max(Date.now(), stamp ? Date.parse(stamp) + 1 : 0)).toISOString();
function isDefault(preset: LookPreset) {
  return initialPresets.some(
    (item) => item.id === preset.id && item.name === preset.name && sameLook(item.look, preset.look),
  );
}

export class LocalStorageRepository implements WorkspaceRepository {
  profile() {
    return read(ACTIVE, Profile, { slot: 'legacy', user: null });
  }
  private assertSlot(slot: string) {
    if (this.profile().slot !== slot) throw new Error('当前工作台已切换，请重新打开。');
  }
  private state(slot = this.profile().slot) {
    const raw = storage().getItem(keyFor(slot));
    if (raw !== null) return State.parse(JSON.parse(raw));
    const cards = slot === 'legacy' ? storage().getItem(PERSONAL) : null;
    const saved = slot === 'legacy' ? storage().getItem(PRESETS) : null;
    return State.parse({
      personal: cards !== null,
      cards: cards === null ? [] : migrateRawRecords(JSON.parse(cards)),
      presets: saved === null ? initialPresets : LookLibrarySchema.parse(JSON.parse(saved)),
      presetsUpdatedAt: saved === null ? null : new Date(0).toISOString(),
      presetsDirty: saved !== null,
      lastSyncedAt: null,
      pendingEvents: [],
    });
  }
  private write(state: z.infer<typeof State>, slot = this.profile().slot) {
    storage().setItem(keyFor(slot), JSON.stringify(State.parse(state)));
  }
  activate(user: z.infer<typeof AccountSchema> | null) {
    const current = this.profile();
    if (current.user?.id === user?.id) return false;
    if (user && !current.user) {
      const guest = this.state();
      const account = this.state(user.id);
      this.write(
        {
          ...account,
          ...this.libraryFields(pickNewerPresets(guest, account)),
          cards: mergeSyncedCards(guest.cards, account.cards),
          personal: account.personal || guest.personal,
          pendingEvents: [...account.pendingEvents, ...guest.pendingEvents],
          lastSyncedAt: null,
          presetsDirty: !!(guest.presetsUpdatedAt || account.presetsUpdatedAt),
        },
        user.id,
      );
    }
    storage().setItem(ACTIVE, JSON.stringify({ slot: user?.id ?? crypto.randomUUID(), user }));
    return true;
  }
  private libraryFields(library: Pick<SyncRequest, 'presets' | 'presetsUpdatedAt'>) {
    return { presets: library.presets, presetsUpdatedAt: library.presetsUpdatedAt };
  }
  readRawEntries(): Record<string, string> {
    const entries: Record<string, string> = {};
    const slot = this.profile().slot;
    for (let i = 0; i < storage().length; i++) {
      const key = storage().key(i);
      if (key?.startsWith('rixu.cloud.workspace.') && key !== keyFor(slot)) continue;
      if (slot !== 'legacy' && (key === PRESETS || key === PERSONAL)) continue;
      if (key?.startsWith('rixu.')) entries[key] = storage().getItem(key) ?? '';
    }
    return entries;
  }
  loadPresets() {
    return this.state().presets;
  }
  private changePresets(presets: LookPreset[]) {
    const state = this.state();
    this.write({ ...state, presets, presetsDirty: true, presetsUpdatedAt: later(state.presetsUpdatedAt) });
    window.dispatchEvent(new Event('rixu-dirty'));
    return presets;
  }
  savePreset(draft: LookPreset, slot = this.profile().slot) {
    this.assertSlot(slot);
    return this.changePresets(saveLookPreset(this.loadPresets(), draft));
  }
  deletePreset(id: string, slot = this.profile().slot) {
    this.assertSlot(slot);
    return this.changePresets(this.loadPresets().filter((item) => item.id !== id));
  }
  subscribePresetChanges(listener: () => void) {
    return this.subscribeExternalChange((kind) => {
      if (kind === 'personal') listener();
    });
  }
  hasPersonalWorkspace() {
    return this.state().personal;
  }
  load(kind: WorkspaceKind) {
    if (kind === 'personal') {
      const state = this.state();
      return state.personal ? state.cards : null;
    }
    const raw = storage().getItem(SAMPLE);
    return raw === null ? null : migrateRawRecords(JSON.parse(raw));
  }
  save(
    kind: WorkspaceKind,
    records: readonly TaskCard[],
    baseline?: readonly TaskCard[],
    slot = this.profile().slot,
  ) {
    this.assertSlot(slot);
    if (kind === 'sample') {
      storage().setItem(SAMPLE, JSON.stringify(records));
      return;
    }
    const state = this.state();
    const previous = new Map((baseline ?? state.cards).map((card) => [card.id, TaskCardSchema.parse(card)]));
    const current = new Map(state.cards.map((card) => [card.id, card]));
    const cards = records.map((input) => {
      const card = TaskCardSchema.parse(input);
      const original = previous.get(card.id);
      const old = current.get(card.id);
      previous.delete(card.id);
      current.delete(card.id);
      if (old && JSON.stringify(original) === JSON.stringify(card)) return old;
      return old &&
        JSON.stringify(old) !== JSON.stringify(card) &&
        Date.parse(old.updatedAt) >= Date.parse(card.updatedAt)
        ? { ...card, updatedAt: later(old.updatedAt) }
        : card;
    });
    for (const old of current.values()) {
      if (!previous.has(old.id)) {
        cards.push(old);
        continue;
      }
      const stamp = later(old.updatedAt);
      cards.push(old.deletedAt ? old : { ...old, updatedAt: stamp, deletedAt: stamp });
    }
    this.write({
      ...state,
      personal: true,
      cards,
      pendingEvents: [...state.pendingEvents, ...diffCardEvents(state.cards, cards, Date.now())],
    });
    window.dispatchEvent(new Event('rixu-dirty'));
  }
  readSyncMetadata() {
    const { lastSyncedAt, presetsUpdatedAt, pendingEvents, presetsDirty } = this.state();
    return { lastSyncedAt, presetsUpdatedAt, pendingEvents, presetsDirty };
  }
  request(user: string): SyncRequest {
    if (this.profile().user?.id !== user) throw new Error('当前账号已切换');
    const state = this.state();
    const dirty = new Set(state.pendingEvents.map((event) => event.cardId));
    const includeLibrary = state.presetsDirty || !state.lastSyncedAt;
    return {
      since: state.lastSyncedAt,
      cards: state.cards.filter((card) => !state.lastSyncedAt || dirty.has(card.id)),
      presets:
        includeLibrary && state.presetsUpdatedAt ? state.presets.filter((item) => !isDefault(item)) : [],
      presetsUpdatedAt: includeLibrary ? state.presetsUpdatedAt : null,
      events: state.pendingEvents,
    };
  }
  acknowledge(user: string, sent: SyncRequest, result: SyncResponse) {
    if (this.profile().user?.id !== user) return;
    const state = this.state();
    if (state.lastSyncedAt !== sent.since) return;
    const delivered = new Set(sent.events.map((event) => event.id));
    const library = pickNewerPresets(state, result);
    const presets =
      library === state
        ? state.presets
        : [
            ...state.presets.filter(
              (item) =>
                isDefault(item) &&
                !library.presets.some((custom) => custom.id === item.id || custom.name === item.name),
            ),
            ...library.presets,
          ];
    const cards = mergeSyncedCards(state.cards, result.cards);
    this.write({
      ...state,
      ...this.libraryFields(library),
      presets,
      cards,
      personal: state.personal || cards.length > 0,
      presetsDirty:
        library === state && state.presetsDirty && state.presetsUpdatedAt !== sent.presetsUpdatedAt,
      pendingEvents: state.pendingEvents.filter((event) => !delivered.has(event.id)),
      lastSyncedAt: result.serverTime,
    });
    window.dispatchEvent(new Event('rixu-received'));
  }
  hasSeenFirstHint() {
    return storage().getItem(HINT) !== null;
  }
  markFirstHintSeen() {
    storage().setItem(HINT, '1');
  }
  subscribeExternalChange(listener: (kind: WorkspaceKind) => void) {
    const handler = (event: StorageEvent) => {
      if (event.key === ACTIVE) {
        window.location.reload();
        return;
      }
      if (event.key === SAMPLE) listener('sample');
      if (event.key === keyFor(this.profile().slot)) listener('personal');
    };
    const received = () => listener('personal');
    window.addEventListener('storage', handler);
    window.addEventListener('rixu-received', received);
    return () => {
      window.removeEventListener('storage', handler);
      window.removeEventListener('rixu-received', received);
    };
  }
}
export const workspaceRepository = new LocalStorageRepository();
