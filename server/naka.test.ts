import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { MATCH_WAIT_SEC, MAX_PLAYERS } from '../shared/constants.ts';
import type { ServerMsg } from '../shared/protocol.ts';
import { seededRng } from '../shared/rules.ts';
import type { Conn } from './room.ts';
import { RoomManager } from './rooms.ts';
import { NakaAdapter } from './platform/naka.ts';
import { createNakaPlatform, memoryResultStore } from './platform/naka-platform.ts';
import type { MatchInfo, MatchReport } from './platform/adapter.ts';

function fakeConn() {
  const sent: ServerMsg[] = [];
  let closed = false;
  const conn: Conn = { send: (m) => void sent.push(m), close: () => void (closed = true) };
  return { conn, sent, isClosed: () => closed, lastRoom: () => sent.filter((m) => m.t === 'room').at(-1) as Extract<ServerMsg, { t: 'room' }> };
}
function clock(start = 1_000_000) {
  let t = start;
  return { now: () => t, advance: (sec: number) => void (t += sec * 1000) };
}

const match = (n: number, sessionId = 's1'): MatchInfo => ({
  sessionId,
  roster: Array.from({ length: n }, (_, i) => ({ userId: `u${i}`, name: `Real${i}`, avatar: i })),
});

describe('platform match room', () => {
  it('seats the roster in order, starts when everyone is in, and fills the rest with bots', () => {
    const c = clock();
    const reports: MatchReport[] = [];
    const m = new RoomManager(c.now, { pickSec: 0, rng: seededRng(5), onMatch: (r) => void reports.push(r) });
    const a = fakeConn();
    const b = fakeConn();
    const ra = m.joinMatch(a.conn, 'u0', match(2));
    assert.ok(!('error' in ra));
    m.tick();
    assert.equal(a.lastRoom().state, 'lobby'); // ยังรอ u1
    assert.equal(a.lastRoom().match, true);
    const rb = m.joinMatch(b.conn, 'u1', match(2));
    assert.ok(!('error' in rb));
    assert.equal(m.size, 1); // session เดียว ห้องเดียว
    m.tick();
    const room = 'room' in ra ? ra.room : null!;
    assert.equal(room.state, 'playing');
    const players = a.lastRoom().players;
    assert.equal(players.length, MAX_PLAYERS);
    assert.deepEqual(players.map((p) => p.bot), [false, false, true, true]);
    assert.deepEqual(players.slice(0, 2).map((p) => p.name), ['Real0', 'Real1']);
    // บอทที่เติมให้ครบ 4 ที่นั่ง: ชื่อสุ่มแบบผู้เล่นจริง ไม่มีคำว่า Bot และไม่ซ้ำกันในแมตช์
    assert.ok(players.filter((p) => p.bot).every((p) => !/bot/i.test(p.name)));
    assert.equal(new Set(players.map((p) => p.name.toLowerCase())).size, MAX_PLAYERS);
  });

  it('nobody outside the roster can sit', () => {
    const m = new RoomManager(clock().now);
    m.joinMatch(fakeConn().conn, 'u0', match(2));
    const r = m.joinMatch(fakeConn().conn, 'stranger', match(2));
    assert.deepEqual(r, { error: 'You are not in this match' });
    assert.deepEqual(m.joinMatch(fakeConn().conn, 'u0', match(5, 'big')), { error: 'This match does not fit a 4-player game' });
  });

  it('starts after the wait even when part of the roster never shows up; absentees are bots but stay in the result', () => {
    const c = clock();
    const reports: MatchReport[] = [];
    const m = new RoomManager(c.now, { pickSec: 0, rng: seededRng(5), onMatch: (r) => void reports.push(r) });
    const a = fakeConn();
    const r = m.joinMatch(a.conn, 'u0', match(3));
    assert.ok(!('error' in r));
    c.advance(MATCH_WAIT_SEC - 1);
    m.tick();
    assert.equal(r.room.state, 'lobby');
    c.advance(2);
    m.tick();
    assert.equal(r.room.state, 'playing');
    assert.deepEqual(a.lastRoom().players.map((p) => p.bot), [false, true, true, true]);
    r.room.finish(); // dev finish: ranks everyone by net worth
    assert.equal(reports.length, 1);
    assert.deepEqual(reports[0]!.players.map((p) => p.userId).sort(), ['u0', 'u1', 'u2']);
    assert.equal(reports[0]!.sessionId, 's1');
  });

  it('reports only roster members, ranks counted among them (tie = same rank), exactly once', () => {
    const c = clock();
    const reports: MatchReport[] = [];
    const m = new RoomManager(c.now, { pickSec: 0, rng: seededRng(9), onMatch: (r) => void reports.push(r) });
    const conns = [fakeConn(), fakeConn()];
    const outs = conns.map((x, i) => m.joinMatch(x.conn, `u${i}`, match(2)));
    m.tick();
    const room = (outs[0] as { room: import('./room.ts').Room }).room;
    room.finish();
    room.finish();
    assert.equal(reports.length, 1);
    const ranks = reports[0]!.players.map((p) => p.rank).sort();
    assert.ok(ranks[0] === 1 && ranks[1]! <= 2, JSON.stringify(ranks));
    assert.ok(reports[0]!.endedAt >= reports[0]!.startedAt);
  });

  it('opening the link again gives the same seat and closes the old tab; a bot-taken seat can be reclaimed', () => {
    const c = clock();
    const m = new RoomManager(c.now, { pickSec: 0, rng: seededRng(5) });
    const first = fakeConn();
    const r1 = m.joinMatch(first.conn, 'u0', match(1));
    assert.ok(!('error' in r1));
    const second = fakeConn();
    const r2 = m.joinMatch(second.conn, 'u0', match(1));
    assert.ok(!('error' in r2));
    assert.equal(r2.seat, r1.seat);
    assert.equal(first.isClosed(), true);
    m.tick();
    assert.equal(r1.room.state, 'playing');
    r1.room.leave(r2.seat); // ออกกลางเกม → บอทเล่นแทน
    assert.equal(r1.seat.bot, true);
    const back = fakeConn();
    const r3 = m.joinMatch(back.conn, 'u0', match(1));
    assert.ok(!('error' in r3));
    assert.equal(r3.seat.bot, false);
  });

  it('reports the result even when the room closes mid-game (everyone left)', () => {
    const c = clock();
    const reports: MatchReport[] = [];
    const m = new RoomManager(c.now, { pickSec: 0, rng: seededRng(5), onMatch: (r) => void reports.push(r) });
    const r = m.joinMatch(fakeConn().conn, 'u0', match(1));
    assert.ok(!('error' in r));
    m.tick();
    assert.equal(r.room.state, 'playing');
    r.room.leave(r.seat); // คนเดียวออก → ไม่เหลือคนจริง → ห้องปิด
    assert.equal(r.room.isClosed(), true);
    assert.equal(reports.length, 1);
    assert.deepEqual(reports[0]!.players, [{ userId: 'u0', rank: 1 }]);
  });

  it('has no rematch and no host', () => {
    const m = new RoomManager(clock().now, { pickSec: 0, rng: seededRng(5) });
    const r = m.joinMatch(fakeConn().conn, 'u0', match(1));
    assert.ok(!('error' in r));
    assert.equal(r.room.rematch(r.seat), 'Rematch is not available');
    assert.match(r.room.hostAction(r.seat, 'start') ?? '', /No host/);
  });
});

describe('NakaAdapter', () => {
  const session = { sessionId: 's9', status: 'launching', game: { slug: 'm', title: 'M', players: { min: 2, max: 4 } }, partyId: 'p', roster: [{ userId: 'u1', username: 'Kai' }, { userId: 'u2', username: '<b>Zed</b>' }], reward: null };
  const reply = (status: number, json: unknown = {}) => ({ status, json: async () => json }) as unknown as Response;
  function adapter(handler: (url: string, body: any) => Response) {
    const calls: { url: string; body: any }[] = [];
    const fetchFn = (async (url: string, init: RequestInit) => {
      const body = init.body ? JSON.parse(String(init.body)) : undefined;
      calls.push({ url, body });
      return handler(url, body);
    }) as unknown as typeof fetch;
    const platform = createNakaPlatform({ apiUrl: 'http://api.test/api', serverKey: 'K', fetch: fetchFn, sleep: async () => {}, retryDelaysMs: [1], log: () => {}, store: memoryResultStore() });
    return { a: new NakaAdapter(platform, () => {}), calls };
  }

  it('turns a launch token into a player and a match with a cleaned roster', async () => {
    const { a } = adapter(() => reply(200, { data: { player: session.roster[0], session } }));
    const who = await a.identify({ t: 'join', mode: 'naka', name: '', avatar: 0, token: 'tok' });
    assert.ok(!('error' in who));
    assert.equal(who.playerId, 'u1');
    assert.equal(who.match?.sessionId, 's9');
    assert.deepEqual(who.match?.roster.map((r) => r.name), ['Kai', 'bZed/b']);
  });

  it('refuses joins without a token or in the wrong mode, and surfaces platform errors', async () => {
    const { a } = adapter(() => reply(401, { message: 'Invalid or expired launch token' }));
    assert.deepEqual(await a.identify({ t: 'join', mode: 'quick', name: 'x', avatar: 0 }), { error: 'Open this game from NAKALITE' });
    const bad = await a.identify({ t: 'join', mode: 'naka', name: '', avatar: 0, token: 'old' });
    assert.ok('error' in bad && /expired/.test(String(bad.error)));
  });

  it('reports the match once with the roster ranks and the server key', async () => {
    const { a, calls } = adapter(() => reply(200, { data: { replayed: false, payouts: [] } }));
    await a.reportMatch({ sessionId: 's9', startedAt: 1_000, endedAt: 61_000, players: [{ userId: 'u1', rank: 2 }, { userId: 'u2', rank: 1 }] });
    assert.equal(calls.length, 1);
    assert.match(calls[0]!.url, /\/internal\/game-sessions\/s9\/result$/);
    assert.deepEqual(calls[0]!.body.players.map((p: { userId: string; rank: number }) => [p.userId, p.rank]), [['u1', 2], ['u2', 1]]);
    assert.equal(calls[0]!.body.mode, 'classic');
  });
});
