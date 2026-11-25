import { SCHEMA_VERSION } from '../domain/constants';
import { anchorOf } from '../domain/schedule';
import { LegacyTaskCardSchema, TaskCardSchema, type TaskCard } from '../domain/schemas';

/**
 * Losslessly upgrades legacy MVP v1 localStorage records into cloud-sync-ready v2 TaskCard records.
 */
export function migrateRawRecords(raw: unknown, now = Date.now()): TaskCard[] {
  if (!Array.isArray(raw)) {
    throw new Error('数据格式异常');
  }

  const fallbackIso = new Date(now).toISOString();
  const result: TaskCard[] = [];

  for (const item of raw) {
    const v2 = TaskCardSchema.safeParse(item);
    if (v2.success) {
      if (!anchorOf(v2.data)) {
        throw new Error('数据格式异常');
      }
      result.push(v2.data);
      continue;
    }

    const legacy = LegacyTaskCardSchema.safeParse(item);
    if (!legacy.success) {
      throw new Error('数据格式异常');
    }

    const start = legacy.data.start ?? null;
    const deadline = legacy.data.deadline ?? null;
    if (!start && !deadline) {
      throw new Error('数据格式异常');
    }

    const migrated: TaskCard = {
      id: legacy.data.id,
      serial: legacy.data.serial,
      title: legacy.data.title,
      start,
      deadline,
      body: legacy.data.body ?? '',
      look: legacy.data.look,
      completed: legacy.data.completed ?? null,
      createdAt: fallbackIso,
      updatedAt: fallbackIso,
      deletedAt: null,
      schemaVersion: SCHEMA_VERSION,
    };

    if (legacy.data.layout) migrated.layout = legacy.data.layout;
    if (legacy.data.mood) migrated.mood = legacy.data.mood;
    if (legacy.data.weather) migrated.weather = legacy.data.weather;
    if (legacy.data.weatherDay) migrated.weatherDay = legacy.data.weatherDay;
    if (legacy.data.place) migrated.place = legacy.data.place;

    result.push(migrated);
  }

  return result;
}
