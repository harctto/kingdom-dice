import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { applyAction, createGame, seededRng, standings, whoActs } from '../shared/rules.ts';
import type { GameState } from '../shared/types.ts';
import { chooseAction, newBotMemory, tradeGain } from './bot.ts';

function check(s: GameState): void {
  for (const p of s.players) {
    assert.ok(Number.isInteger(p.cash) && p.cash >= 0, `bad cash ${p.cash}`);
    if (p.bankrupt) assert.equal(p.cash, 0);
  }
  let houses = 0;
  let hotels = 0;
  for (const pr of s.props) pr.houses === 5 ? hotels++ : (houses += pr.houses);
  assert.equal(houses + s.houseSupply, 32);
  assert.equal(hotels + s.hotelSupply, 12);
}

describe('server bot', () => {
  it('four bots play whole games: every chosen action is legal and some games end', () => {
    let finished = 0;
    const seeds = 25;
    for (let seed = 1; seed <= seeds; seed++) {
      const rng = seededRng(seed);
      let s = createGame([0, 1, 2, 3], rng);
      const mem = newBotMemory();
      for (let step = 0; step < 8000 && s.phase.t !== 'over'; step++) {
        const who = whoActs(s)[0]!;
        const a = chooseAction(s, who, mem);
        const r = applyAction(s, a, rng);
        assert.ok(r.ok, `seed ${seed} step ${step}: ${JSON.stringify(a)} → ${r.ok ? '' : r.error}`);
        s = r.state;
        check(s);
      }
      if (s.phase.t === 'over') {
        finished++;
        assert.deepEqual(
          standings(s).map((x) => x.rank).sort(),
          [1, 2, 3, 4],
        );
      }
    }
    // ที่รับประกัน = ทุก action (รวมเสนอ/ตอบเทรด) ถูกกติกา และบางเกมจบได้จริง
    assert.ok(finished >= 5, `only ${finished}/${seeds} games finished`);
  });

  it('rejects a trivial offer; the proposer cancels', () => {
    const rng = seededRng(2);
    let s = createGame([0, 1, 2, 3], rng);
    const me = s.current;
    const other = s.players.find((p) => p.id !== me)!.id;
    s = { ...s, props: s.props.map((p, i) => (i === 1 ? { ...p, owner: me } : p)) };
    const r = applyAction(s, { t: 'propose', by: me, to: other, give: { cash: 10, props: [], jailCards: 0 }, get: { cash: 0, props: [], jailCards: 0 } }, rng);
    assert.ok(r.ok);
    if (r.ok) {
      assert.equal(chooseAction(r.state, other).t, 'rejectTrade');
      assert.equal(chooseAction(r.state, me).t, 'cancelTrade');
    }
  });
  /** me ถือ Brown ช่อง 1, อีกคนถือช่อง 3, เฟส end ของ me */
  function setup(cash = 1500) {
    const rng = seededRng(2);
    const g = createGame([0, 1, 2, 3], rng);
    const me = g.current;
    const holder = g.players.find((p) => p.id !== me)!.id;
    const s: GameState = {
      ...g,
      phase: { t: 'end' },
      props: g.props.map((p, i) => (i === 1 ? { ...p, owner: me } : i === 3 ? { ...p, owner: holder } : p)),
      players: g.players.map((p) => (p.id === me ? { ...p, cash } : p)),
    };
    return { rng, s, me, holder };
  }

  it('proposes buying the last property of a nearly complete colour set, once per cooldown', () => {
    const { s, me, holder } = setup();
    const mem = newBotMemory();
    const a = chooseAction(s, me, mem);
    assert.equal(a.t, 'propose');
    if (a.t === 'propose') {
      assert.equal(a.to, holder);
      assert.deepEqual(a.get.props, [3]);
      assert.ok(a.give.cash >= 60 && a.give.cash <= 1500 - 150);
    }
    assert.notEqual(chooseAction(s, me, mem).t, 'propose', 'cooldown stops repeat offers');
    assert.equal(chooseAction({ ...s, turn: s.turn + 8 }, me, mem).t, 'propose');
  });

  it('does not propose when it cannot afford the offer', () => {
    const { s, me } = setup(200);
    assert.notEqual(chooseAction(s, me, newBotMemory()).t, 'propose');
  });

  it('the proposed trade is legal and a bot holder accepts a generous price but refuses a lowball', () => {
    const { s, me, holder, rng } = setup();
    const a = chooseAction(s, me, newBotMemory());
    assert.equal(a.t, 'propose');
    const r = applyAction(s, a, rng);
    assert.ok(r.ok);
    if (!r.ok || !r.state.trade) return;
    assert.ok(tradeGain(r.state, r.state.trade, holder) > 20);
    assert.equal(chooseAction(r.state, holder).t, 'acceptTrade');
    const low = { ...r.state.trade, give: { cash: 70, props: [], jailCards: 0 } };
    assert.equal(chooseAction({ ...r.state, trade: low }, holder).t, 'rejectTrade');
    const done = applyAction(r.state, { t: 'acceptTrade', by: holder }, rng);
    assert.ok(done.ok && done.state.props[3]!.owner === me);
  });
});
