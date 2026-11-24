import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { seededRng } from '../shared/rules.ts';
import type { Entry, GameLogger, MatchEnd, MatchStart } from './gamelog.ts';
import { Room, type Conn, type Seat } from './room.ts';

function fakeLog() {
  const started: MatchStart[] = [];
  const entries: { id: string; e: Entry }[] = [];
  const ended: { id: string; m: MatchEnd }[] = [];
  const log: GameLogger = {
    start: (m) => void started.push(m),
    record: (id, es) => void es.forEach((e) => entries.push({ id, e })),
    end: (id, m) => void ended.push({ id, m }),
  };
  return { log, started, entries, ended };
}

function start(log: GameLogger) {
  let t = 1_000_000;
  const room = new Room('ABCD', { seats: 4, isPublic: false }, false, () => t, { pickSec: 0, rng: seededRng(3), log, platform: 'local' });
  const seats = [0, 1, 2, 3].map((i) => {
    const conn: Conn = { send: () => {}, close: () => {} };
    const r = room.join(conn, `P${i}`, i);
    if ('error' in r) throw new Error(r.error);
    return r.seat as Seat;
  });
  seats.forEach((s) => room.setReady(s, true));
  assert.equal(room.hostAction(seats[0]!, 'start'), null);
  return { room, seats, advance: (ms: number) => void (t += ms) };
}

describe('game log from Room', () => {
  it('logs start with players, then every action with its events', () => {
    const f = fakeLog();
    const { room, seats } = start(f.log);
    assert.equal(f.started.length, 1);
    assert.equal(f.started[0]?.players.length, 4);
    assert.equal(f.started[0]?.players[0]?.name, 'P0');

    const g = room.game!;
    const seat = seats.find((s) => s.id === g.current)!;
    assert.equal(room.act(seat, { t: 'roll' }), null);

    const actions = f.entries.filter((x) => x.e.kind === 'action');
    assert.equal(actions.length, 1);
    assert.equal(actions[0]?.e.source, 'human');
    assert.equal(actions[0]?.e.actor, seat.id);
    assert.equal(actions[0]?.e.turn, g.turn); // turn ของตาที่เล่น ไม่ใช่หลังเปลี่ยนตา
    assert.ok(f.entries.some((x) => x.e.kind === 'event' && (x.e.data as { t: string }).t === 'roll'));
    assert.ok(f.entries.every((x) => x.id === f.started[0]!.id));
  });

  it('an invalid action is not logged', () => {
    const f = fakeLog();
    const { room, seats } = start(f.log);
    const other = seats.find((s) => s.id !== room.game!.current)!;
    assert.notEqual(room.act(other, { t: 'roll' }), null);
    assert.equal(f.entries.length, 0);
  });

  it('timeout turns are logged as afk, then end() records winner and standings once', () => {
    const f = fakeLog();
    const { room, seats, advance } = start(f.log);
    advance(31_000);
    room.tick();
    const afk = f.entries.filter((x) => x.e.kind === 'action' && x.e.source === 'afk');
    assert.ok(afk.length >= 1);

    room.finish();
    room.finish();
    assert.equal(f.ended.length, 1);
    assert.equal(f.ended[0]?.id, f.started[0]?.id);
    assert.equal(f.ended[0]?.m.standings.length, seats.length);
  });

  it('a throwing logger never breaks the game', () => {
    const bad: GameLogger = {
      start: () => {
        throw new Error('x');
      },
      record: () => {
        throw new Error('x');
      },
      end: () => {
        throw new Error('x');
      },
    };
    const orig = console.error;
    console.error = () => {};
    try {
      const { room, seats } = start(bad);
      const seat = seats.find((s) => s.id === room.game!.current)!;
      assert.equal(room.act(seat, { t: 'roll' }), null);
      room.finish();
      assert.equal(room.state, 'ended');
    } finally {
      console.error = orig;
    }
  });
});
