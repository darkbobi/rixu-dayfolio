import { z } from 'zod';
import { LookLibrarySchema } from '../../src/domain/lookPresets';
import {
  CardEventSchema,
  mergeSyncedCards,
  pickNewerPresets,
  SyncRequestSchema,
  SyncResponseSchema,
  type SyncRequest,
} from '../../src/domain/sync';

export const ddl = `
CREATE TABLE IF NOT EXISTS users (
  id uuid PRIMARY KEY, username text UNIQUE NOT NULL, password_hash text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(), sync_time timestamptz NOT NULL DEFAULT 'epoch'
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash text PRIMARY KEY, user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
  expires_at timestamptz NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS cards (
  user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE, id text NOT NULL,
  updated_at timestamptz NOT NULL, deleted_at timestamptz, completed text, deadline text,
  data jsonb NOT NULL, changed_at timestamptz NOT NULL, PRIMARY KEY(user_id,id)
);
CREATE INDEX IF NOT EXISTS cards_changed ON cards(user_id,changed_at);
CREATE INDEX IF NOT EXISTS cards_updated ON cards(user_id,updated_at);
CREATE INDEX IF NOT EXISTS cards_deleted ON cards(user_id,deleted_at);
CREATE INDEX IF NOT EXISTS cards_completed ON cards(user_id,completed);
CREATE INDEX IF NOT EXISTS cards_deadline ON cards(user_id,deadline);
CREATE TABLE IF NOT EXISTS card_events (
  user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE, id text NOT NULL, card_id text NOT NULL,
  type text NOT NULL, at timestamptz NOT NULL, title text NOT NULL, detail jsonb,
  changed_at timestamptz NOT NULL, PRIMARY KEY(user_id,id)
);
CREATE INDEX IF NOT EXISTS events_at ON card_events(user_id,at);
CREATE INDEX IF NOT EXISTS events_changed ON card_events(user_id,changed_at);
CREATE TABLE IF NOT EXISTS user_presets (
  user_id uuid PRIMARY KEY REFERENCES users ON DELETE CASCADE, presets jsonb NOT NULL,
  updated_at timestamptz NOT NULL, changed_at timestamptz NOT NULL
);
CREATE TABLE IF NOT EXISTS agent_daily_usage (
  user_id uuid PRIMARY KEY REFERENCES users ON DELETE CASCADE, day date NOT NULL, used integer NOT NULL
);
CREATE TABLE IF NOT EXISTS generation_rules (
  user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE, id uuid NOT NULL,
  rule jsonb NOT NULL, enabled boolean NOT NULL DEFAULT true, created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(user_id,id)
);
CREATE TABLE IF NOT EXISTS inbox_tokens (
  user_id uuid PRIMARY KEY REFERENCES users ON DELETE CASCADE, token_hash text UNIQUE NOT NULL,
  label text NOT NULL DEFAULT '默认收件箱', created_at timestamptz NOT NULL DEFAULT now(), last_used_at timestamptz
);
CREATE TABLE IF NOT EXISTS reviews (
  user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE, id uuid NOT NULL,
  period_start date NOT NULL, period_end date NOT NULL, content jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(user_id,id)
);
CREATE INDEX IF NOT EXISTS reviews_recent ON reviews(user_id,created_at DESC);
CREATE TABLE IF NOT EXISTS review_preferences (
  user_id uuid PRIMARY KEY REFERENCES users ON DELETE CASCADE,
  settings jsonb NOT NULL, updated_at timestamptz NOT NULL DEFAULT now(), last_manual_at timestamptz
);`;

// The caller owns the transaction. Updating the account row serializes its cursors through commit.
export interface Database {
  query(sql: string, parameters: unknown[]): Promise<{ rows: Record<string, unknown>[] }>;
}
export async function agentQuota(db: Database, user: string, reserve: boolean, limit: number) {
  if (!limit) return reserve ? -1 : 0;
  const today = "(now() AT TIME ZONE 'Asia/Shanghai')::date";
  const result = reserve ? await db.query(
    `INSERT INTO agent_daily_usage(user_id,day,used) VALUES($1,${today},1)
     ON CONFLICT(user_id) DO UPDATE SET day=excluded.day, used=CASE WHEN agent_daily_usage.day=excluded.day
     THEN agent_daily_usage.used+1 ELSE 1 END WHERE agent_daily_usage.day<>excluded.day OR agent_daily_usage.used<$2
     RETURNING used`, [user, limit]) :
    await db.query(`SELECT used FROM agent_daily_usage WHERE user_id=$1 AND day=${today}`, [user]);
  if (reserve && !result.rows.length) return -1;
  return Math.max(0, limit - z.number().int().parse(result.rows[0]?.used ?? 0));
}
export async function synchronize(db: Database, user: string, input: SyncRequest) {
  const clock = await db.query(
    `UPDATE users SET sync_time=greatest(date_trunc('milliseconds',clock_timestamp()),
    sync_time + interval '1 millisecond') WHERE id=$1 RETURNING sync_time`,
    [user],
  );
  const serverTime = z.date().parse(clock.rows[0]?.sync_time).toISOString();
  const ids = input.cards.map((card) => card.id);
  const stored = await db.query('SELECT data FROM cards WHERE user_id=$1 AND id=ANY($2::text[])', [
    user,
    ids,
  ]);
  const existing = SyncRequestSchema.shape.cards.parse(stored.rows.map((row) => row.data));
  const originals = new Map(existing.map((card) => [card.id, card]));
  for (const card of mergeSyncedCards(input.cards, existing)) {
    if (originals.get(card.id) === card) continue;
    await db.query(
      `INSERT INTO cards(user_id,id,updated_at,deleted_at,completed,deadline,data,changed_at)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT(user_id,id) DO UPDATE SET
      updated_at=excluded.updated_at,deleted_at=excluded.deleted_at,completed=excluded.completed,
      deadline=excluded.deadline,data=excluded.data,changed_at=excluded.changed_at`,
      [user, card.id, card.updatedAt, card.deletedAt, card.completed, card.deadline, card, serverTime],
    );
  }
  const result = await db.query('SELECT * FROM user_presets WHERE user_id=$1', [user]);
  const row = result.rows[0];
  const library = {
    presets: LookLibrarySchema.parse(row?.presets ?? []),
    presetsUpdatedAt: row ? z.date().parse(row.updated_at).toISOString() : null,
  };
  const winner = pickNewerPresets(input, library);
  if (winner === input && input.presetsUpdatedAt) {
    await db.query(
      `INSERT INTO user_presets VALUES($1,$2,$3,$4) ON CONFLICT(user_id) DO UPDATE SET
      presets=excluded.presets,updated_at=excluded.updated_at,changed_at=excluded.changed_at`,
      [user, JSON.stringify(input.presets), input.presetsUpdatedAt, serverTime],
    );
  }
  for (const event of input.events) {
    await db.query(
      `INSERT INTO card_events VALUES($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT(user_id,id) DO NOTHING`,
      [user, event.id, event.cardId, event.type, event.at, event.title, event.detail, serverTime],
    );
  }
  const cards = await db.query(
    `SELECT data FROM cards WHERE user_id=$1 AND
    ($2::timestamptz IS NULL OR changed_at>$2 OR id=ANY($3::text[]))`,
    [user, input.since, ids],
  );
  const events = await db.query(
    `SELECT id,card_id AS "cardId",type,at,title,detail FROM card_events
    WHERE user_id=$1 AND ($2::timestamptz IS NULL OR changed_at>$2) ORDER BY changed_at,id`,
    [user, input.since],
  );
  const sendLibrary =
    input.presetsUpdatedAt ||
    !input.since ||
    (row && z.date().parse(row.changed_at).getTime() > Date.parse(input.since));
  return SyncResponseSchema.parse({
    since: input.since,
    serverTime,
    cards: cards.rows.map((item) => item.data),
    presets: sendLibrary ? winner.presets : [],
    presetsUpdatedAt: sendLibrary ? winner.presetsUpdatedAt : null,
    events: events.rows.map((item) =>
      CardEventSchema.parse({
        ...item,
        at: z.date().parse(item.at).toISOString(),
        detail: item.detail ?? undefined,
      }),
    ),
  });
}
