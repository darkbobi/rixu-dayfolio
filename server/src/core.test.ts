import { randomBytes, randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { expect, it } from 'vitest';
import { digest, hashPassword, verifyPassword } from './auth';
import { ddl, synchronize } from './database';
import { diffCardEvents, type SyncRequest } from '../../src/domain/sync';
import { upsertCard } from '../../src/domain/cards';
import { initialPresets } from '../../src/domain/lookPresets';

it('密码逐次加盐，错误密码被拒绝，会话只需要保存摘要', async () => {
  const password = randomBytes(20).toString('hex');
  const stored = await hashPassword(password);
  expect(await hashPassword(password)).not.toBe(stored);
  expect(await verifyPassword(password, stored)).toBe(true);
  expect(await verifyPassword(password + 'x', stored)).toBe(false);
  expect(digest(randomBytes(32).toString('hex'))).toMatch(/^[0-9a-f]{64}$/);
});
it('隔离账号，重试不重复记事件，旧设备晚上传也进入增量', async () => {
  const db = new PGlite();
  try {
    await db.exec(ddl);
    await db.exec(ddl);
    const a = randomUUID(),
      b = randomUUID();
    for (const user of [a, b])
      await db.query('INSERT INTO users(id,username,password_hash) VALUES($1,$1::uuid::text,$2)', [
        user,
        randomUUID(),
      ]);
    const empty: SyncRequest = { since: null, cards: [], presets: [], presetsUpdatedAt: null, events: [] };
    const card = upsertCard([], null, { title: '散步', deadline: '2025-08-02' }, { now: 1000 }).card;
    const snapshot = await synchronize(db, a, empty);
    const sent = {
      ...empty,
      cards: [card],
      presets: initialPresets,
      presetsUpdatedAt: card.updatedAt,
      events: diffCardEvents([], [card], 1000),
    };
    await synchronize(db, a, sent);
    await synchronize(db, a, sent);
    const delta = await synchronize(db, a, { ...empty, since: snapshot.serverTime });
    expect(delta.cards).toEqual([card]);
    expect(delta.events).toEqual(sent.events);
    expect(delta.presets).toEqual(initialPresets);
    expect((await synchronize(db, b, empty)).cards).toEqual([]);
    expect((await synchronize(db, b, empty)).events).toEqual([]);
    expect((await synchronize(db, a, { ...empty, since: delta.serverTime })).cards).toEqual([]);
    await synchronize(db, a, { ...empty, cards: [{ ...card, deletedAt: card.updatedAt }] });
    expect((await synchronize(db, a, sent)).cards[0]?.deletedAt).toBe(card.updatedAt);
  } finally {
    await db.close();
  }
}, 30000);
