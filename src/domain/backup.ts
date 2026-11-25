import { visibleCards } from './cards';
import { SCHEMA_VERSION } from './constants';
import { BackupPayloadSchema, type BackupPayload, type TaskCard } from './schemas';
import { migrateRawRecords } from '../storage/migrate';

export function createBackupPayload(records: readonly TaskCard[], now = Date.now()): BackupPayload {
  return {
    app: 'rixu-dayfolio',
    schemaVersion: SCHEMA_VERSION,
    exportedAt: new Date(now).toISOString(),
    cards: visibleCards(records),
  };
}

export function serializeBackup(records: readonly TaskCard[], now = Date.now()): string {
  return JSON.stringify(createBackupPayload(records, now), null, 2);
}

export function parseBackupJson(rawText: string, now = Date.now()): TaskCard[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new Error('文件不是有效的 JSON 格式。');
  }

  // Standard v2 backup envelope
  const envelope = BackupPayloadSchema.safeParse(parsed);
  if (envelope.success) {
    return envelope.data.cards.map((c) => ({ ...c, deletedAt: null }));
  }

  // Also allow importing raw legacy v1 / v2 card array
  if (Array.isArray(parsed)) {
    return migrateRawRecords(parsed, now).filter((c) => c.deletedAt === null);
  }

  throw new Error('备份文件格式不匹配，请选择由「日序」导出的 JSON 文件。');
}

export function mergeImportedCards(
  existing: readonly TaskCard[],
  imported: readonly TaskCard[],
  mode: 'merge' | 'replace',
  now = Date.now(),
): TaskCard[] {
  if (mode === 'replace') {
    return imported.map((card, index) => ({
      ...card,
      serial: card.serial > 0 ? card.serial : index + 1,
      deletedAt: null,
      schemaVersion: SCHEMA_VERSION,
    }));
  }

  const byId = new Map<string, TaskCard>();
  for (const card of existing) {
    byId.set(card.id, card);
  }

  let maxSerial = existing.reduce((max, c) => Math.max(max, c.serial), 0);
  const nowIso = new Date(now).toISOString();

  for (const incoming of imported) {
    const current = byId.get(incoming.id);
    if (!current) {
      maxSerial += 1;
      byId.set(incoming.id, {
        ...incoming,
        serial: incoming.serial > 0 ? incoming.serial : maxSerial,
        deletedAt: null,
        schemaVersion: SCHEMA_VERSION,
      });
    } else if (incoming.updatedAt >= current.updatedAt || current.deletedAt !== null) {
      byId.set(incoming.id, {
        ...incoming,
        deletedAt: null,
        updatedAt: incoming.updatedAt || nowIso,
        schemaVersion: SCHEMA_VERSION,
      });
    }
  }

  return [...byId.values()];
}
