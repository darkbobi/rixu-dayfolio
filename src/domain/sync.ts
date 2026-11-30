import { z } from 'zod';
import { TaskCardSchema, type TaskCard } from './schemas';
import { LookLibrarySchema } from './lookPresets';

const instant = z.string().datetime({ offset: true });
// Older v2 backups also allow a calendar date in their card metadata.
const cardInstant = z.union([instant, z.string().date()]).transform(value => new Date(value).toISOString());
export const CardEventSchema = z.object({
  id: z.string().min(1),
  cardId: z.string().min(1),
  type: z.enum(['created', 'updated', 'completed', 'uncompleted', 'postponed', 'deleted', 'restored']),
  at: instant,
  title: z.string().min(1).max(100),
  detail: z.record(z.string(),z.string().nullable()).optional(),
});
export type CardEvent = z.infer<typeof CardEventSchema>;
export const SyncRequestSchema = z.object({
  since: instant.nullable(),
  cards: z.array(
    TaskCardSchema.extend({ updatedAt: cardInstant, createdAt: cardInstant, deletedAt: cardInstant.nullable() }),
  ),
  presets: LookLibrarySchema,
  presetsUpdatedAt: instant.nullable(),
  events: z.array(CardEventSchema),
});
export const SyncResponseSchema = SyncRequestSchema.extend({ serverTime: instant });
export type SyncRequest = z.infer<typeof SyncRequestSchema>;
export type SyncResponse = z.infer<typeof SyncResponseSchema>;

export const AccountSchema = z.object({ id: z.string().uuid(), username: z.string().min(1) });
export const CredentialsSchema = z.object({
  username: z
    .string()
    .trim()
    .min(1)
    .max(160)
    .transform((s) => s.toLowerCase()),
  password: z.string().min(1).max(256),
});
export const RegistrationSchema = CredentialsSchema.extend({
  password: z.string().min(8).max(256),
  inviteCode: z.string().max(512).optional(),
});
export const SessionSchema = z.object({ user: AccountSchema.nullable() });
export const ErrorSchema = z.object({ error: z.string() });
export const HealthSchema = z.object({ database: z.enum(['connected', 'unavailable']) });

// On equal live versions the authoritative (remote) record wins.
export function mergeSyncedCards(local: readonly TaskCard[], remote: readonly TaskCard[]) {
  const rows = new Map<string,TaskCard>();
  for (const card of [...local,...remote]) {
    const previous = rows.get(card.id);
    const delta = previous ? Date.parse(card.updatedAt) - Date.parse(previous.updatedAt) : 1;
    if (delta > 0 || (delta === 0 && (!previous?.deletedAt || card.deletedAt))) rows.set(card.id, card);
  }
  return [...rows.values()];
}
type Library = Pick<SyncRequest, 'presets' | 'presetsUpdatedAt'>;
export function pickNewerPresets(local: Library, remote: Library): Library {
  return remote.presetsUpdatedAt &&
    (!local.presetsUpdatedAt || Date.parse(remote.presetsUpdatedAt) >= Date.parse(local.presetsUpdatedAt))
    ? remote
    : local;
}

export function diffCardEvents(
  prev: readonly TaskCard[],
  next: readonly TaskCard[],
  now: number,
): CardEvent[] {
  const prior = new Map(prev.map((card) => [card.id, card]));
  const events: CardEvent[] = [];
  const at = new Date(now).toISOString();
  for (const card of next) {
    const old = prior.get(card.id);
    prior.delete(card.id);
    if (old && JSON.stringify(old) === JSON.stringify(card)) continue;
    let type: CardEvent['type'] = 'updated';
    if (!old) type = 'created';
    else if (!old.deletedAt && card.deletedAt) type = 'deleted';
    else if (old.deletedAt && !card.deletedAt) type = 'restored';
    else if (!old.completed && card.completed) type = 'completed';
    else if (old.completed && !card.completed) type = 'uncompleted';
    else if (card.deadline && old.deadline && card.deadline > old.deadline) type = 'postponed';
    events.push({
      id: JSON.stringify([card.id, card.updatedAt, at, type]),
      cardId: card.id,
      at,
      type,
      title: card.title,
      ...(type === 'postponed' && old ? { detail: { from: old.deadline, to: card.deadline } } : {}),
    });
  }
  for (const card of prior.values()) {
    if (!card.deletedAt) events.push({ id: JSON.stringify([card.id, at, 'deleted']), cardId:card.id,
      at, type:'deleted', title:card.title });
  }
  return events;
}
