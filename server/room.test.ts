import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { AFK_STRIKES_MAX, BOT_DELAY_MS, LOBBY_MAX_WAIT_SEC, PICK_ALL_SEC, PICK_REVEAL_MS, PICK_SEC, RECONNECT_GRACE_SEC, ROOMS_PER_IP, TURN_SEC } from '../shared/constants.ts';
import type { ServerMsg } from '../shared/protocol.ts';
import { seededRng } from '../shared/rules.ts';
import { Room, type Conn, type RoomEnv, type Seat } from './room.ts';
import { RoomManager } from './rooms.ts';
import { parseClientMsg } from './validate.ts';

function fakeConn() {
  const sent: ServerMsg[] = [];
  let closed = false;
  const conn: Conn = { send: (m) => void sent.push(m), close: () => void (closed = true) };
  return {
    conn,
    sent,
    isClosed: () => closed,
    lastRoom: () => sent.filter((m) => m.t === 'room').at(-1) as Extract<ServerMsg, { t: 'room' }>,
    lastGame: () => sent.filter((m) => m.t === 'game').at(-1) as Extract<ServerMsg, { t: 'game' }> | undefined,
  };
}

function clock(start = 1_000_000) {
  let t = start;
  return { now: () => t, advance: (sec: number) => void (t += sec * 1000) };
}

const opts = { seats: 4, isPublic: false };
const seatOf = (r: ReturnType<Room['join']>): Seat => {
  if ('error' in r) throw new Error(r.error);
  return r.seat;
};

/** ห้อง 4 คน (เครื่องมือทดสอบ) */
function fullRoom(env: RoomEnv = { pickSec: 0, rng: seededRng(3) }, auto = false, c = clock()) {
  const room = new Room('ABCD', opts, auto, c.now, env);
  const conns = [0, 1, 2, 3].map(() => fakeConn());
  const seats = conns.map((x, i) => seatOf(room.join(x.conn, `P${i}`, i)));
  return { room, conns, seats, c };
}

describe('4-player rule', () => {
  it('always has exactly 4 seats', () => {
    const room = new Room('ABCD', { seats: 2, isPublic: false }, false);
    assert.equal(room.opts.seats, 4);
    for (let i = 0; i < 4; i++) seatOf(room.join(fakeConn().conn, `P${i}`, 0));
    assert.deepEqual(room.join(fakeConn().conn, 'X', 0), { error: 'Room is full' });
  });

  it('host cannot start with fewer than 4, even when everyone is ready', () => {
    const room = new Room('ABCD', opts, false);
    const seats = [0, 1, 2].map((i) => seatOf(room.join(fakeConn().conn, `P${i}`, 0)));
    seats.forEach((s) => room.setReady(s, true));
    assert.match(room.hostAction(seats[0]!, 'start') ?? '', /exactly 4/);
    assert.equal(room.state, 'lobby');
  });

  it('host starts once 4 are seated and ready', () => {
    const { room, seats } = fullRoom();
    seats.forEach((s) => room.setReady(s, true));
    assert.equal(room.hostAction(seats[0]!, 'start'), null);
    assert.equal(room.state, 'playing');
    assert.equal(room.game?.players.length, 4);
  });

  it('start needs everybody ready', () => {
    const { room, seats } = fullRoom();
    seats.slice(0, 3).forEach((s) => room.setReady(s, true));
    assert.match(room.hostAction(seats[0]!, 'start') ?? '', /all ready/);
  });

  it('quick-play starts by itself the moment the 4th player arrives, never before', () => {
    const c = clock();
    const room = new Room('ABCD', opts, true, c.now, { pickSec: 0, rng: seededRng(1) });
    for (let i = 0; i < 3; i++) seatOf(room.join(fakeConn().conn, `P${i}`, 0));
    c.advance(60);
    room.tick(c.now());
    assert.equal(room.state, 'lobby');
    seatOf(room.join(fakeConn().conn, 'P3', 0));
    room.tick(c.now());
    assert.equal(room.state, 'playing');
  });

  it('bots are refused unless the server allows them (dev only)', () => {
    const room = new Room('ABCD', opts, false, Date.now, {});
    const host = seatOf(room.join(fakeConn().conn, 'A', 0));
    assert.match(room.hostAction(host, 'addBot') ?? '', /Bots are disabled/);
    const dev = new Room('EFGH', opts, false, Date.now, { allowBots: true });
    const h2 = seatOf(dev.join(fakeConn().conn, 'A', 0));
    assert.equal(dev.hostAction(h2, 'addBot'), null);
    assert.equal(dev.count(), 2);
  });

  it('bot seats get random real-looking names (no "Bot" prefix), unique within the room', () => {
    for (let round = 0; round < 50; round++) {
      const room = new Room('ABCD', opts, false, Date.now, { allowBots: true });
      const host = seatOf(room.join(fakeConn().conn, 'Kai', 0)); // ชื่อคนจริงซ้ำกับชุดชื่อบอท: บอทต้องไม่ใช้ซ้ำ
      for (let i = 0; i < 3; i++) assert.equal(room.hostAction(host, 'addBot'), null);
      const names = room.occupied().map((s) => s.name);
      assert.equal(names.length, 4);
      assert.equal(new Set(names.map((n) => n.toLowerCase())).size, 4, names.join(','));
      for (const s of room.occupied().filter((x) => x.bot)) assert.ok(!/bot/i.test(s.name), `bot seat named ${s.name}`);
    }
  });
});

describe('Room lobby', () => {
  it('first joiner is host; host moves to the longest-seated player when host leaves', () => {
    const c = clock();
    const room = new Room('ABCD', opts, false, c.now);
    const a = seatOf(room.join(fakeConn().conn, 'A', 0));
    c.advance(1);
    const b = seatOf(room.join(fakeConn().conn, 'B', 1));
    c.advance(1);
    seatOf(room.join(fakeConn().conn, 'C', 2));
    assert.equal(room.hostId, a.id);
    room.leave(a);
    assert.equal(room.hostId, b.id);
  });

  it('rejects joining after the game started', () => {
    const { room, seats } = fullRoom();
    seats.forEach((s) => room.setReady(s, true));
    room.hostAction(seats[0]!, 'start');
    assert.deepEqual(room.join(fakeConn().conn, 'late', 0), { error: 'Game already started' });
  });

  it('only the host can use host actions; no host in quick rooms', () => {
    const room = new Room('ABCD', opts, false, Date.now, { allowBots: true });
    seatOf(room.join(fakeConn().conn, 'A', 0));
    const b = seatOf(room.join(fakeConn().conn, 'B', 0));
    assert.match(room.hostAction(b, 'addBot') ?? '', /host/);
    const quick = new Room('WXYZ', opts, true);
    const q = seatOf(quick.join(fakeConn().conn, 'Q', 0));
    assert.equal(quick.hostId, -1);
    assert.match(quick.hostAction(q, 'start') ?? '', /No host/);
  });

  it('kick removes the seat and tells the player', () => {
    const room = new Room('ABCD', opts, false);
    const host = seatOf(room.join(fakeConn().conn, 'A', 0));
    const victim = fakeConn();
    const v = seatOf(room.join(victim.conn, 'V', 0));
    assert.equal(room.hostAction(host, 'kick', v.id), null);
    assert.ok(victim.sent.some((m) => m.t === 'kicked'));
    assert.equal(victim.isClosed(), true);
    assert.equal(room.count(), 1);
  });

  it('closes when the last human leaves, and on lobby timeout', () => {
    const c = clock();
    const room = new Room('ABCD', opts, false, c.now);
    let reason = '';
    room.onClose = (r) => (reason = r);
    const a = seatOf(room.join(fakeConn().conn, 'A', 0));
    room.leave(a);
    assert.equal(reason, 'empty');

    const slow = new Room('EFGH', opts, false, c.now);
    slow.onClose = (r) => (reason = r);
    seatOf(slow.join(fakeConn().conn, 'A', 0));
    c.advance(LOBBY_MAX_WAIT_SEC + 1);
    slow.tick(c.now());
    assert.equal(reason, 'lobby timeout');
  });
});

describe('Game in a room', () => {
  function started() {
    const f = fullRoom();
    f.seats.forEach((s) => f.room.setReady(s, true));
    f.room.hostAction(f.seats[0]!, 'start');
    return f;
  }

  it('sends the game to everyone on start, without the deck order', () => {
    const { conns } = started();
    for (const c of conns) {
      const g = c.lastGame();
      assert.ok(g, 'game message');
      assert.deepEqual(g.state.chance, []);
      assert.equal(g.state.players.length, 4);
    }
  });

  it('only the player whose turn it is can roll; the server sets `by`', () => {
    const { room, seats } = started();
    const turn = room.game!.current;
    const other = seats.find((s) => s.id !== turn)!;
    assert.match(room.act(other, { t: 'roll' }) ?? '', /Not your turn/);
    assert.equal(room.act(seats.find((s) => s.id === turn)!, { t: 'roll' }), null);
  });

  it('broadcasts the new state and events after an action', () => {
    const { room, seats, conns } = started();
    const before = conns[0]!.sent.length;
    room.act(seats.find((s) => s.id === room.game!.current)!, { t: 'roll' });
    const g = conns[0]!.lastGame()!;
    assert.ok(conns[0]!.sent.length > before);
    assert.ok(g.events.some((e) => e.t === 'roll'));
  });

  /** ผู้เล่นที่ถึงตาถือลูกเต๋ากับดักแล้ววางที่ช่อง 7 */
  function trapSet() {
    const f = started();
    const owner = f.room.game!.current;
    f.room.game!.players.find((p) => p.id === owner)!.dice = 'trap';
    assert.equal(f.room.act(f.seats.find((s) => s.id === owner)!, { t: 'useSkill', target: 7 }), null);
    return { ...f, owner };
  }

  it('each seat gets its own game view', () => {
    const { conns, seats, owner } = trapSet();
    seats.forEach((s, i) => {
      const g = conns[i]!.lastGame()!;
      const placed = g.events.some((e) => e.t === 'skill' && e.dice === 'trap');
      const cd = g.state.players.find((p) => p.id === owner)!.cooldown;
      if (s.id === owner) {
        assert.deepEqual(g.state.trap, { square: 7, owner });
        assert.ok(placed);
        assert.ok(cd > 0);
      } else {
        assert.equal(g.state.trap, null, `seat ${s.id} must not see the trap`);
        assert.equal(placed, false);
        assert.equal(cd, -1);
      }
    });
  });

  it('resume hides a rival trap', () => {
    const { room, seats, owner } = trapSet();
    const other = seats.find((s) => s.id !== owner)!;
    const again = fakeConn();
    seatOf(room.resume(again.conn, other.token));
    assert.equal(again.lastGame()!.state.trap, null);
    const mine = fakeConn();
    seatOf(room.resume(mine.conn, seats.find((s) => s.id === owner)!.token));
    assert.deepEqual(mine.lastGame()!.state.trap, { square: 7, owner });
  });

  it('refuses actions when no game is running', () => {
    const room = new Room('ABCD', opts, false);
    const a = seatOf(room.join(fakeConn().conn, 'A', 0));
    assert.match(room.act(a, { t: 'roll' }) ?? '', /No game/);
  });

  it('a bot seat plays by itself after the delay', () => {
    const c = clock();
    const { room, seats } = fullRoom({ pickSec: 0, rng: seededRng(5), allowBots: true }, false, c);
    seats.forEach((s) => room.setReady(s, true));
    room.hostAction(seats[0]!, 'start');
    const turn = room.game!.current;
    const seat = seats.find((s) => s.id === turn)!;
    room.leave(seat); // ผู้เล่นออกกลางเกม → ที่นั่งเป็นบอท
    assert.equal(seat.bot, true);
    const turnBefore = room.game!.turn;
    c.advance(BOT_DELAY_MS / 1000 + 0.1);
    room.tick(c.now());
    assert.ok(room.game!.lastRoll || room.game!.turn > turnBefore, 'bot acted');
  });

  it('a dropped player becomes a bot after the grace period and the game carries on', () => {
    const f = started();
    const s = f.seats[1]!;
    f.room.disconnect(s, f.conns[1]!.conn);
    f.c.advance(RECONNECT_GRACE_SEC + 1);
    f.room.tick(f.c.now());
    assert.equal(s.bot, true);
    assert.equal(f.room.state, 'playing');
  });

  it('AFK: the game message carries the turn timer; timeout lets a bot finish the turn', () => {
    const f = started();
    const actor = f.seats.find((x) => x.id === f.room.game!.current)!;
    const g0 = f.conns[actor.id]!.lastGame()!;
    assert.ok(g0.turnMs !== undefined && g0.turnMs > (TURN_SEC - 2) * 1000 && g0.turnMs <= TURN_SEC * 1000);
    const turn0 = f.room.game!.turn;
    f.c.advance(TURN_SEC - 1);
    f.room.tick(f.c.now());
    assert.equal(actor.afk, 0, 'not yet');
    f.c.advance(2);
    f.room.tick(f.c.now());
    assert.equal(actor.afk, 1);
    assert.equal(actor.bot, false, 'one timeout does not take the seat');
    // บอทเล่นแทนจนจบตา: เดินต่อด้วยเวลาหน่วงของบอท (ไม่ต้องรอ TURN_SEC อีก)
    for (let i = 0; i < 40 && f.room.game!.turn === turn0; i++) {
      f.c.advance(BOT_DELAY_MS / 1000 + 0.1);
      f.room.tick(f.c.now());
    }
    assert.ok(f.room.game!.turn > turn0, 'turn ended without another timeout');
    assert.equal(actor.afk, 1);
  });

  it('AFK: acting resets the strike count; repeated timeouts hand the seat to a bot', () => {
    const f = started();
    const actor = f.seats.find((x) => x.id === f.room.game!.current)!;
    actor.afk = AFK_STRIKES_MAX - 1;
    assert.equal(f.room.act(actor, { t: 'roll' }), null);
    assert.equal(actor.afk, 0);
    const g = fullRoom({ pickSec: 0, rng: seededRng(8) });
    g.seats.forEach((x) => g.room.setReady(x, true));
    g.room.hostAction(g.seats[0]!, 'start');
    for (let i = 0; i < 2000 && !g.seats.some((x) => x.bot) && !g.room.isClosed(); i++) {
      g.c.advance(TURN_SEC + 1);
      g.room.tick(g.c.now());
    }
    assert.ok(g.seats.some((x) => x.bot && x.afk >= AFK_STRIKES_MAX), 'a seat that kept timing out became a bot');
  });

  it('AFK in an auction: the bot answers that bid only, the next bid gets a full timer', () => {
    const f = started();
    const g = f.room.game!;
    const bidder = g.players.find((p) => p.id !== g.current)!.id;
    const seat = f.seats.find((x) => x.id === bidder)!;
    const ids = g.players.map((p) => p.id);
    g.phase = { t: 'auction', square: 1, bid: 0, bidder: null, order: ids, active: ids, turn: bidder };
    // รอบแรก: หมดเวลา → บอทตอบแทนครั้งเดียว
    f.c.advance(TURN_SEC + 1);
    f.room.tick(f.c.now());
    assert.equal(seat.afk, 1);
    assert.notEqual(f.room.game, g, 'bot answered the first bid');
    // รอบต่อมาถึงตาเดิมอีก: ต้องรอผู้เล่นเต็มเวลา ไม่ใช่ให้บอทตอบต่อทันที
    const next = f.room.game!;
    next.phase = { t: 'auction', square: 1, bid: 10, bidder: g.current, order: ids, active: ids, turn: bidder };
    f.c.advance(BOT_DELAY_MS / 1000 + 0.1);
    f.room.tick(f.c.now());
    assert.equal(f.room.game, next, 'no auto answer inside the timer');
    assert.equal(seat.afk, 1);
  });

  it('the turn timer is 30 seconds', () => {
    assert.equal(TURN_SEC, 30);
  });

  it('the room message carries the elapsed game time while playing', () => {
    const f = started();
    f.c.advance(5);
    f.room.disconnect(f.seats[1]!, f.conns[1]!.conn); // ทำให้ห้อง broadcast
    const el = f.conns[0]!.lastRoom().elapsedMs;
    assert.ok(el !== undefined && el >= 5000 && el < 6000, `elapsedMs=${el}`);
  });

  it('when only bots are left alive the game is decided at once and reported', () => {
    let reported: { playerId: number; rank: number }[] | null = null;
    const f = fullRoom({ pickSec: 0, rng: seededRng(9), onResult: (r) => void (reported = r) });
    f.seats.forEach((s) => f.room.setReady(s, true));
    f.room.hostAction(f.seats[0]!, 'start');
    for (const s of f.seats.slice(1)) f.room.leave(s); // ที่นั่งอื่นให้บอทเล่นแทน
    assert.equal(f.room.state, 'playing');
    assert.equal(f.room.act(f.seats[0]!, { t: 'forfeit' }), null); // คนสุดท้ายล้มละลาย
    assert.equal(f.room.state, 'playing', 'not decided inside the action');
    f.room.tick(f.c.now());
    assert.equal(f.room.state, 'ended');
    assert.equal(reported!.length, 4);
    assert.equal(reported!.find((r) => r.playerId === f.seats[0]!.id)!.rank, 4, 'the bankrupt human is last');
  });

  it('resume mid-game sends the full state with no events', () => {
    const f = started();
    const old = f.conns[2]!;
    f.room.disconnect(f.seats[2]!, old.conn);
    const fresh = fakeConn();
    f.room.resume(fresh.conn, f.seats[2]!.token);
    const g = fresh.lastGame();
    assert.ok(g);
    assert.deepEqual(g.events, []);
    assert.equal(g.state.players.length, 4);
  });

  it('game over → room ended, result reported once with every player', () => {
    let reported: { playerId: number; rank: number }[] | null = null;
    let calls = 0;
    const f = fullRoom({
      pickSec: 0,
      rng: seededRng(9),
      onResult: (r) => {
        calls++;
        reported = r;
      },
    });
    f.seats.forEach((s) => f.room.setReady(s, true));
    f.room.hostAction(f.seats[0]!, 'start');
    for (const s of f.seats.slice(1)) assert.equal(f.room.act(s, { t: 'forfeit' }), null);
    assert.equal(f.room.state, 'ended');
    assert.equal(calls, 1);
    assert.equal(reported!.length, 4);
    assert.deepEqual(
      reported!.map((r) => r.rank).sort(),
      [1, 2, 3, 4],
    );
    assert.equal(reported!.find((r) => r.playerId === f.seats[0]!.id)!.rank, 1);
    assert.equal(f.room.rematch(f.seats[0]!), null);
    assert.equal(f.room.game, null);
    assert.equal(f.room.state, 'lobby');
  });
});

describe('Reconnect', () => {
  it('resume with the token returns the same seat and replaces the old connection', () => {
    const room = new Room('ABCD', opts, false);
    const first = fakeConn();
    const a = seatOf(room.join(first.conn, 'A', 0));
    seatOf(room.join(fakeConn().conn, 'B', 0));
    const second = fakeConn();
    const again = seatOf(room.resume(second.conn, a.token));
    assert.equal(again.id, a.id);
    assert.equal(first.isClosed(), true);
    room.disconnect(a, first.conn); // การปิดแท็บเก่าต้องไม่ทำให้ที่นั่งหลุด
    assert.equal(a.droppedAt, null);
    assert.deepEqual(room.resume(fakeConn().conn, 'nope'), { error: 'Session expired' });
  });

  it('in a lobby the seat is freed after the grace period', () => {
    const c = clock();
    const room = new Room('ABCD', opts, false, c.now);
    const first = fakeConn();
    const a = seatOf(room.join(first.conn, 'A', 0));
    seatOf(room.join(fakeConn().conn, 'B', 0));
    room.disconnect(a, first.conn);
    c.advance(RECONNECT_GRACE_SEC - 1);
    room.tick(c.now());
    assert.equal(room.count(), 2);
    c.advance(2);
    room.tick(c.now());
    assert.equal(room.count(), 1);
  });

  it('room closes once every human is gone from a running game', () => {
    const f = fullRoom();
    f.seats.forEach((s) => f.room.setReady(s, true));
    f.room.hostAction(f.seats[0]!, 'start');
    let reason = '';
    f.room.onClose = (r) => (reason = r);
    f.seats.forEach((s, i) => f.room.disconnect(s, f.conns[i]!.conn));
    f.c.advance(RECONNECT_GRACE_SEC + 1);
    f.room.tick(f.c.now());
    assert.equal(reason, 'empty');
  });
});

describe('RoomManager', () => {
  it('joins by code (case-insensitive) and reports unknown codes', () => {
    const m = new RoomManager();
    const made = m.join(fakeConn().conn, '1.1.1.1', 'create', 'A', 0);
    if ('error' in made) throw new Error(made.error);
    const ok = m.join(fakeConn().conn, '2.2.2.2', 'code', 'B', 0, made.room.code.toLowerCase());
    assert.ok(!('error' in ok));
    assert.deepEqual(m.join(fakeConn().conn, '2.2.2.2', 'code', 'B', 0, 'ZZZZ'), { error: 'Room not found' });
  });

  it('quick play fills one room with 4 players, then opens a second for the 5th', () => {
    const m = new RoomManager(Date.now, { pickSec: 0, rng: seededRng(1) });
    const codes = new Set<string>();
    for (let i = 0; i < 5; i++) {
      const r = m.join(fakeConn().conn, `10.0.0.${i}`, 'quick', `P${i}`, 0);
      if ('error' in r) throw new Error(r.error);
      codes.add(r.room.code);
    }
    assert.equal(codes.size, 2);
  });

  it('private rooms are never picked by quick play', () => {
    const m = new RoomManager();
    const priv = m.join(fakeConn().conn, '1.1.1.1', 'create', 'A', 0, undefined, { isPublic: false });
    const q = m.join(fakeConn().conn, '2.2.2.2', 'quick', 'B', 0);
    if ('error' in priv || 'error' in q) throw new Error('join failed');
    assert.notEqual(priv.room.code, q.room.code);
  });

  it('limits rooms per IP and frees the slot when a room closes', () => {
    const m = new RoomManager();
    const made = [];
    for (let i = 0; i < ROOMS_PER_IP; i++) made.push(m.join(fakeConn().conn, '9.9.9.9', 'create', `P${i}`, 0));
    assert.deepEqual(m.join(fakeConn().conn, '9.9.9.9', 'create', 'X', 0), { error: 'Too many rooms from your connection' });
    const first = made[0];
    if (!first || 'error' in first) throw new Error('setup');
    first.room.leave(first.seat);
    assert.ok(!('error' in m.join(fakeConn().conn, '9.9.9.9', 'create', 'Y', 0)));
  });

  it('resume goes through the manager', () => {
    const m = new RoomManager();
    const made = m.join(fakeConn().conn, '1.1.1.1', 'create', 'A', 0);
    if ('error' in made) throw new Error(made.error);
    assert.ok(!('error' in m.resume(fakeConn().conn, made.room.code, made.seat.token)));
    assert.deepEqual(m.resume(fakeConn().conn, 'ZZZZ', 'x'), { error: 'Room not found' });
  });
});

describe('parseClientMsg', () => {
  it('accepts well-formed messages', () => {
    assert.deepEqual(parseClientMsg('{"t":"ready","v":true}'), { t: 'ready', v: true });
    assert.equal(parseClientMsg('{"t":"join","mode":"quick","name":"A","avatar":2}')?.t, 'join');
  });

  it('parses game actions and strips unknown fields (client cannot choose `by`)', () => {
    assert.deepEqual(parseClientMsg('{"t":"act","a":{"t":"roll","by":3}}'), { t: 'act', a: { t: 'roll' } });
    assert.deepEqual(parseClientMsg('{"t":"act","a":{"t":"bid","amount":120}}'), { t: 'act', a: { t: 'bid', amount: 120 } });
    assert.deepEqual(parseClientMsg('{"t":"act","a":{"t":"build","square":39}}'), { t: 'act', a: { t: 'build', square: 39 } });
    assert.deepEqual(parseClientMsg('{"t":"act","a":{"t":"useSkill"}}'), { t: 'act', a: { t: 'useSkill' } });
    assert.deepEqual(parseClientMsg('{"t":"act","a":{"t":"useSkill","target":2,"by":9}}'), { t: 'act', a: { t: 'useSkill', target: 2 } });
    assert.equal(parseClientMsg('{"t":"act","a":{"t":"useSkill","target":"2"}}'), null);
    assert.equal(parseClientMsg('{"t":"act","a":{"t":"useSkill","target":-1}}'), null);
    assert.deepEqual(parseClientMsg('{"t":"act","a":{"t":"useSkill","target":39}}'), { t: 'act', a: { t: 'useSkill', target: 39 } });
    assert.equal(parseClientMsg('{"t":"act","a":{"t":"useSkill","target":40}}'), null);
    const trade = parseClientMsg(
      JSON.stringify({ t: 'act', a: { t: 'propose', to: 2, give: { cash: 10, props: [1, 3], jailCards: 0 }, get: { cash: 0, props: [], jailCards: 1 } } }),
    );
    assert.equal(trade?.t, 'act');
  });

  it('drops junk, wrong types and unknown messages', () => {
    for (const raw of [
      'nope',
      '[]',
      'null',
      '{"t":1}',
      '{"t":"ready","v":"yes"}',
      '{"t":"join","mode":"x"}',
      '{"t":"host","a":"explode"}',
      '{"t":"zzz"}',
      '{"t":"ping","c":1.5}',
      '{"t":"act"}',
      '{"t":"act","a":{"t":"hack"}}',
      '{"t":"act","a":{"t":"bid","amount":-1}}',
      '{"t":"act","a":{"t":"bid","amount":1.5}}',
      '{"t":"act","a":{"t":"build","square":40}}',
      '{"t":"act","a":{"t":"propose","to":1,"give":{"cash":-5,"props":[],"jailCards":0},"get":{"cash":0,"props":[],"jailCards":0}}}',
      '{"t":"act","a":{"t":"propose","to":1,"give":{"cash":0,"props":["x"],"jailCards":0},"get":{"cash":0,"props":[],"jailCards":0}}}',
    ]) {
      assert.equal(parseClientMsg(raw), null, raw);
    }
  });
});

describe('dice pick phase', () => {
  const startPick = () => {
    const f = fullRoom({ rng: seededRng(3) });
    f.seats.forEach((s) => f.room.setReady(s, true));
    assert.equal(f.room.hostAction(f.seats[0]!, 'start'), null);
    return f;
  };

  it('start opens the pick screen first: playing, but no game yet', () => {
    const f = startPick();
    assert.equal(f.room.state, 'playing');
    assert.equal(f.room.game, null);
    const m = f.conns[0]!.lastRoom();
    assert.deepEqual(m.pick?.picks, {});
    assert.equal(m.pick?.locked, false);
    assert.equal(m.pick?.endsInMs, PICK_SEC * 1000);
    assert.equal(m.elapsedMs, undefined);
    assert.equal(f.room.act(f.seats[0]!, { t: 'roll' }), 'No game is running');
  });

  it('first come first served: a taken die is refused, but you can switch to a free one', () => {
    const f = startPick();
    assert.equal(f.room.pickDice(f.seats[0]!, 'golden'), null);
    assert.equal(f.room.pickDice(f.seats[1]!, 'golden'), 'Dice already taken');
    assert.equal(f.room.pickDice(f.seats[0]!, 'golden'), null, 'same die again = no-op');
    assert.equal(f.room.pickDice(f.seats[0]!, 'tycoon'), null, 'switch');
    assert.equal(f.room.pickDice(f.seats[1]!, 'golden'), null, 'the old die is free again');
    assert.equal(f.room.pickDice(f.seats[1]!, 'tycoon'), 'Dice already taken');
    assert.deepEqual(f.conns[2]!.lastRoom().pick?.picks, { 0: 'tycoon', 1: 'golden' });
  });

  it('everyone picks → a short grace to switch, the result is shown briefly, then the game starts with those dice', () => {
    const f = startPick();
    (['golden', 'twin', 'shield', 'swap'] as const).forEach((d, i) => assert.equal(f.room.pickDice(f.seats[i]!, d), null));
    assert.equal(f.conns[0]!.lastRoom().pick?.locked, false, 'still open for a change of mind');
    assert.equal(f.conns[0]!.lastRoom().pick?.endsInMs, PICK_ALL_SEC * 1000);
    assert.equal(f.room.pickDice(f.seats[3]!, 'frost'), null);
    assert.equal(f.room.pickDice(f.seats[3]!, 'swap'), null);
    f.c.advance(PICK_ALL_SEC + 0.1);
    f.room.tick(f.c.now());
    assert.equal(f.room.game === null, true, 'reveal first');
    assert.equal(f.conns[0]!.lastRoom().pick?.locked, true);
    assert.equal(f.room.pickDice(f.seats[0]!, 'frost'), 'Not picking now');
    f.c.advance(PICK_REVEAL_MS / 1000 + 0.1);
    f.room.tick(f.c.now());
    assert.ok(f.room.game);
    assert.deepEqual(f.room.game!.players.map((p) => [p.id, p.dice]).sort(), [[0, 'golden'], [1, 'twin'], [2, 'shield'], [3, 'swap']]);
    assert.equal(f.conns[0]!.lastRoom().pick, undefined);
    assert.ok(f.conns[0]!.lastGame());
  });

  it('time runs out: whoever has not picked gets a random die nobody took', () => {
    const f = startPick();
    f.room.pickDice(f.seats[2]!, 'frost');
    f.c.advance(PICK_SEC + 1);
    f.room.tick(f.c.now());
    const locked = f.conns[0]!.lastRoom().pick!;
    assert.equal(locked.locked, true);
    const dice = Object.values(locked.picks);
    assert.equal(dice.length, 4);
    assert.equal(new Set(dice).size, 4, 'no duplicates');
    assert.equal(locked.picks[2], 'frost');
    f.c.advance(PICK_REVEAL_MS / 1000 + 0.1);
    f.room.tick(f.c.now());
    assert.deepEqual(
      f.room.game!.players.map((p) => p.dice).sort(),
      [...dice].sort(),
    );
  });

  it('bots never block the screen: they only get leftovers when the humans are done', () => {
    const c = clock();
    const room = new Room('ABCD', opts, false, c.now, { rng: seededRng(4), allowBots: true });
    const h = seatOf(room.join(fakeConn().conn, 'H', 0));
    room.setReady(h, true);
    for (let i = 0; i < 3; i++) assert.equal(room.hostAction(h, 'addBot'), null);
    assert.equal(room.hostAction(h, 'start'), null);
    assert.equal(room.pickDice(h, 'insurance'), null); // คนเดียวที่เป็นคนจริง เลือกแล้ว = เหลือ PICK_ALL_SEC แล้วล็อก
    assert.equal((room as any).pick.picks.size, 1);
    c.advance(PICK_ALL_SEC + 0.1);
    room.tick(c.now());
    assert.equal((room as any).pick.picks.size, 4);
    assert.equal((room as any).pick.picks.get(h.id), 'insurance');
  });

  it('resuming during the pick screen shows the picks so far', () => {
    const f = startPick();
    f.room.pickDice(f.seats[0]!, 'builder');
    const again = fakeConn();
    f.room.resume(again.conn, f.seats[1]!.token);
    assert.deepEqual(again.lastRoom().pick?.picks, { 0: 'builder' });
  });

  it('parseClientMsg accepts only real dice', () => {
    assert.deepEqual(parseClientMsg('{"t":"pickDice","dice":"swap"}'), { t: 'pickDice', dice: 'swap' });
    assert.equal(parseClientMsg('{"t":"pickDice","dice":"banana"}'), null);
    assert.equal(parseClientMsg('{"t":"pickDice"}'), null);
    assert.equal(parseClientMsg('{"t":"pickDice","dice":3}'), null);
  });
});

describe('Emotes', () => {
  function started() {
    const f = fullRoom();
    f.seats.forEach((s) => f.room.setReady(s, true));
    f.room.hostAction(f.seats[0]!, 'start');
    return f;
  }
  const emotesOf = (c: ReturnType<typeof fakeConn>) => c.sent.filter((m) => m.t === 'emote');

  it('relays an emote to everyone with the sender seat', () => {
    const { room, seats, conns } = started();
    room.emote(seats[2]!, 'mage_laugh');
    for (const c of conns) assert.deepEqual(emotesOf(c), [{ t: 'emote', from: 2, e: 'mage_laugh' }]);
  });

  it('drops emotes sent faster than the cooldown', () => {
    const { room, seats, conns, c } = started();
    room.emote(seats[1]!, 'knight_gg');
    room.emote(seats[1]!, 'knight_angry');
    assert.equal(emotesOf(conns[0]!).length, 1);
    room.emote(seats[0]!, 'archer_clap'); // คนละที่นั่งไม่ติดคูลดาวน์กัน
    assert.equal(emotesOf(conns[0]!).length, 2);
    c.advance(3);
    room.emote(seats[1]!, 'knight_angry');
    assert.equal(emotesOf(conns[0]!).length, 3);
  });

  it('ignores emotes in the lobby', () => {
    const { room, seats, conns } = fullRoom();
    room.emote(seats[0]!, 'knight_gg');
    assert.equal(emotesOf(conns[1]!).length, 0);
  });

  it('parses only known emote ids', () => {
    assert.deepEqual(parseClientMsg(JSON.stringify({ t: 'emote', e: 'hunter_pay' })), { t: 'emote', e: 'hunter_pay' });
    assert.equal(parseClientMsg(JSON.stringify({ t: 'emote', e: 'nope' })), null);
    assert.equal(parseClientMsg(JSON.stringify({ t: 'emote' })), null);
  });
});
