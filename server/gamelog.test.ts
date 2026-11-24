import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DbGameLog, openSqlite, openTurso, type Entry } from './gamelog.ts';

const entry = (over: Partial<Entry> = {}): Entry => ({ kind: 'action', ts: 1000, round: 1, turn: 0, actor: 0, source: 'human', data: { t: 'roll', by: 0 }, ...over });

test('sqlite: start/record/end then list and get', async () => {
  const log = new DbGameLog(() => openSqlite(':memory:'));
  log.start({ id: 'm1', room: 'ABCD', startedAt: 1_000_000, platform: 'local', players: [{ id: 0, name: 'A', bot: false, dice: 'golden' }, { id: 1, name: 'B', bot: true }] });
  log.record('m1', [entry(), entry({ kind: 'event', actor: null, source: 'system', data: { t: 'roll', player: 0, dice: [3, 4] } })]);
  log.record('m1', [entry({ turn: 1, actor: 1, source: 'afk' })]);
  log.end('m1', { endedAt: 1_000_000 + 125_000, winner: 0, standings: [{ playerId: 0, rank: 1 }, { playerId: 1, rank: 2 }] });
  await log.flush();

  const list = await log.listMatches();
  assert.equal(list.length, 1);
  assert.equal(list[0]?.durationS, 125);
  assert.equal(list[0]?.winner, 0);
  assert.equal(list[0]?.players[0]?.dice, 'golden');

  const got = await log.getMatch('m1');
  assert.ok(got);
  assert.deepEqual(got.entries.map((e) => e.seq), [0, 1, 2]);
  assert.equal(got.entries[2]?.source, 'afk');
  assert.deepEqual(got.entries[1]?.data, { t: 'roll', player: 0, dice: [3, 4] });
  assert.equal(await log.getMatch('nope'), null);
});

test('unfinished match has null duration', async () => {
  const log = new DbGameLog(() => openSqlite(':memory:'));
  log.start({ id: 'm2', room: 'X', startedAt: 5, platform: 'local', players: [] });
  await log.flush();
  assert.equal((await log.listMatches())[0]?.durationS, null);
});

test('write failure never throws', async () => {
  const errs: unknown[] = [];
  const orig = console.error;
  console.error = (...a: unknown[]) => void errs.push(a);
  try {
    const log = new DbGameLog(async () => {
      throw new Error('db down');
    });
    log.start({ id: 'm3', room: 'X', startedAt: 5, platform: 'local', players: [] });
    log.record('m3', [entry()]);
    log.end('m3', { endedAt: 6, winner: null, standings: [] });
    await log.flush();
    assert.deepEqual(await log.listMatches(), []);
    assert.ok(errs.length >= 1);
  } finally {
    console.error = orig;
  }
});

test('turso: pipeline request shape and result parsing', async () => {
  const calls: { url: string; body: { requests: { type: string; stmt?: { sql: string; args?: unknown[] } }[] }; auth: string }[] = [];
  const fake = (async (url: string, init: RequestInit) => {
    calls.push({ url, body: JSON.parse(String(init.body)), auth: String((init.headers as Record<string, string>).authorization) });
    return new Response(JSON.stringify({ results: [{ type: 'ok', response: { type: 'execute', result: { cols: [{ name: 'id' }, { name: 'n' }], rows: [[{ type: 'text', value: 'a' }, { type: 'integer', value: '7' }]] } } }, { type: 'ok' }] }), { status: 200 });
  }) as unknown as typeof fetch;
  const db = openTurso('libsql://x.turso.io/', 'tok', fake);
  const rows = await db.all('SELECT 1', [1, 'x', null]);
  assert.deepEqual(rows, [{ id: 'a', n: 7 }]);
  assert.equal(calls[0]?.url, 'https://x.turso.io/v2/pipeline');
  assert.equal(calls[0]?.auth, 'Bearer tok');
  assert.deepEqual(calls[0]?.body.requests[0]?.stmt?.args, [{ type: 'integer', value: '1' }, { type: 'text', value: 'x' }, { type: 'null' }]);
  await db.batch([{ sql: 'A' }, { sql: 'B' }]);
  assert.deepEqual(calls[1]?.body.requests.map((r) => r.stmt?.sql ?? r.type), ['BEGIN', 'A', 'B', 'COMMIT', 'close']);
});
