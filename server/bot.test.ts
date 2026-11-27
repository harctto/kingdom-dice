import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { applyAction, createGame, MAX_JAIL_TURNS, seededRng, standings, whoActs } from '../shared/rules.ts';
import { JAIL_POS } from '../shared/board.ts';
import { DICE_IDS } from '../shared/dice.ts';
import type { Action, DiceId, GameEvent, GameState } from '../shared/types.ts';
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

/** คนที่ติดคุกออกได้ 4 ทางเท่านั้น: ทอยเบิ้ล / กดจ่ายค่าปรับ / ใช้การ์ดพ้นคุก / ทอยไม่เบิ้ลครบ 3 ตาแล้วถูกหักค่าปรับ (รวมจ่ายหนี้ค่าปรับนั้นทีหลัง).
 *  ระหว่างติดคุกต้องอยู่ช่องคุก และห้ามย้ายตำแหน่งถ้ายังไม่ได้ออกคุกใน action นั้น */
function checkJail(before: GameState, a: Action, events: GameEvent[], after: GameState): void {
  for (const q of after.players) if (q.inJail) assert.equal(q.pos, JAIL_POS, `player ${q.id} in jail off the jail square after ${JSON.stringify(a)}: ${JSON.stringify(events)} (before pos ${before.players.find((x) => x.id === q.id)!.pos}, inJail ${before.players.find((x) => x.id === q.id)!.inJail}, phase ${JSON.stringify(before.phase)})`);
  for (const was of before.players) {
    if (!was.inJail) continue;
    const now = after.players.find((x) => x.id === was.id)!;
    if (now.bankrupt) continue;
    const out = events.find((e) => e.t === 'jailOut' && e.player === was.id) as Extract<GameEvent, { t: 'jailOut' }> | undefined;
    const ctx = `player ${was.id} after ${JSON.stringify(a)}: ${JSON.stringify(events)}`;
    if (!out) {
      assert.ok(now.inJail, `left jail without a jailOut event — ${ctx}`);
      assert.equal(now.pos, JAIL_POS, `moved while in jail — ${ctx}`);
      continue;
    }
    // เหตุการณ์ก่อน jailOut ต้องอธิบายได้ว่าออกทางไหน
    const prior = events.slice(0, events.indexOf(out));
    const rolls = prior.filter((e): e is Extract<GameEvent, { t: 'roll' }> => e.t === 'roll' && e.player === was.id);
    if (out.how === 'doubles') {
      assert.ok(rolls.length === 1 && rolls[0]!.dice[0] === rolls[0]!.dice[1], `doubles exit without a doubles roll — ${ctx}`);
    } else if (out.how === 'card') {
      assert.equal(a.t, 'useJailCard', `card exit without useJailCard — ${ctx}`);
      assert.ok(was.jailCards.length > 0, `card exit without holding a card — ${ctx}`); // หลังออกอาจหยิบได้ใบใหม่ทันที จึงไม่นับจำนวนที่เหลือ
    } else {
      const paid = a.t === 'payJail';
      const third = a.t !== 'payJail' && rolls.length === 1 && rolls[0]!.dice[0] !== rolls[0]!.dice[1] && was.jailTurns === MAX_JAIL_TURNS - 1;
      const debt = before.phase.t === 'debt' && before.phase.resume.t === 'jailMove';
      assert.ok(paid || third || debt, `fine exit that was neither payJail, the forced third turn nor its debt — ${ctx}`);
    }
  }
}

describe('server bot', () => {
  const base = () => {
    const s = createGame([0, 1, 2, 3], seededRng(5));
    s.players.sort((x, y) => x.id - y.id);
    s.current = 0;
    return s;
  };
  const me = (s: GameState) => s.players.find((p) => p.id === 0)!;

  it('puts a square up for auction when it will not buy it (decline only skips)', () => {
    const s = base();
    me(s).cash = 120; // ซื้อช่องราคา 100 แล้วเงินเหลือน้อยกว่าสำรอง
    me(s).pos = 6;
    s.phase = { t: 'buy', square: 6 };
    assert.equal(chooseAction(s, 0).t, 'auction');
    me(s).cash = 5;
    assert.equal(chooseAction(s, 0).t, 'decline');
  });

  describe('buyout offer when landing on a rival property', () => {
    // ส้ม = ช่อง 16, 18, 19: บอท 0 ถือ 16 กับ 18, คู่แข่ง 1 ถือ 19 → ลงช่อง 19 แล้วซื้อได้ครบชุด
    const landed = (owned: number[], rival: number[], cash = 1500) => {
      const s = base();
      for (const i of owned) s.props[i]!.owner = 0;
      for (const i of rival) s.props[i]!.owner = 1;
      me(s).cash = cash;
      me(s).pos = 19;
      s.phase = { t: 'rent', square: 19, owner: 1, amount: 28 };
      return s;
    };

    it('offers 2x the base price when the square completes its colour set, and the offer is legal', () => {
      const s = landed([16, 18], [19]);
      const a = chooseAction(s, 0, newBotMemory());
      assert.equal(a.t, 'propose');
      if (a.t !== 'propose') return;
      assert.equal(a.to, 1);
      assert.deepEqual(a.get, { cash: 0, props: [19], jailCards: 0 });
      assert.equal(a.give.cash, 400);
      assert.ok(applyAction(s, a, seededRng(1)).ok);
    });
    it('falls back to 1.5x when it cannot afford 2x and keep a reserve', () => {
      const a = chooseAction(landed([16, 18], [19], 500), 0, newBotMemory());
      assert.equal(a.t, 'propose');
      if (a.t === 'propose') assert.equal(a.give.cash, 300);
    });
    it('just pays the rent when the square would not complete a set, when it is short on cash, or while on cooldown', () => {
      assert.equal(chooseAction(landed([16], [18, 19]), 0, newBotMemory()).t, 'payRent');
      assert.equal(chooseAction(landed([16, 18], [19], 250), 0, newBotMemory()).t, 'payRent');
      const s = landed([16, 18], [19]);
      const mem = newBotMemory();
      assert.equal(chooseAction(s, 0, mem).t, 'propose');
      assert.equal(chooseAction(s, 0, mem).t, 'payRent', 'asked once already');
    });
    it('an AFK human never gets a buyout offer made for them', () => {
      assert.equal(chooseAction(landed([16, 18], [19]), 0, newBotMemory(), false).t, 'payRent');
    });
  });

  it('rolls for fate when it draws the doom card (also for an AFK human)', () => {
    const s = base();
    s.phase = { t: 'fate', deck: 'chest' };
    assert.deepEqual(chooseAction(s, 0), { t: 'rollFate', by: 0 });
    assert.deepEqual(chooseAction(s, 0, newBotMemory(), false), { t: 'rollFate', by: 0 });
    const r = applyAction(s, chooseAction(s, 0), seededRng(3));
    assert.ok(r.ok, 'the chosen action is legal');
  });

  it('in debt it mortgages a lone square before selling buildings (selling loses the square)', () => {
    const s = base();
    s.props[1]!.owner = 0;
    s.props[3]!.owner = 0;
    s.props[1]!.houses = 1;
    s.props[3]!.houses = 1;
    s.props[5]!.owner = 0; // รถไฟช่องเดี่ยว
    me(s).cash = 0;
    s.phase = { t: 'debt', creditor: null, amount: 500, resume: { t: 'after' } };
    assert.deepEqual(chooseAction(s, 0), { t: 'mortgage', by: 0, square: 5 });
    s.props[5]!.mortgaged = true; // ไม่เหลือช่องให้จำนอง → ขายสิ่งปลูกสร้าง
    assert.equal(chooseAction(s, 0).t, 'sellHouse');
  });

  it('upgrades the full colour set first, and may pick any street after landing on Go', () => {
    const s = base();
    me(s).cash = 1000;
    s.props[1]!.owner = 0;
    s.props[3]!.owner = 0; // ชุดน้ำตาลครบ
    s.props[16]!.owner = 0; // ส้มช่องเดี่ยว
    s.phase = { t: 'end' };
    s.moved = true;
    me(s).pos = 0; // ลง Go พอดี: ช่องไหนก็อัพเกรดได้
    const a = chooseAction(s, 0);
    assert.equal(a.t, 'build');
    assert.ok(a.t === 'build' && (a.square === 1 || a.square === 3), 'full set first');
  });

  it('builds on a landed square before rolling again after doubles, never from a railroad', () => {
    const s = base();
    me(s).cash = 1000;
    s.props[1]!.owner = 0;
    s.props[3]!.owner = 0;
    s.phase = { t: 'roll' };
    s.moved = true;
    me(s).pos = 1;
    assert.deepEqual(chooseAction(s, 0), { t: 'build', by: 0, square: 1 });
    me(s).pos = 5; // ลงทางรถไฟ: ครบสีก็สร้างไม่ได้
    assert.equal(chooseAction(s, 0).t, 'roll');
  });

  it('four bots play whole games: every chosen action is legal and some games end', () => {
    let finished = 0;
    const seeds = 25;
    const skillsUsed = new Set<string>();
    for (let seed = 1; seed <= seeds; seed++) {
      const rng = seededRng(seed);
      // ทุกเกมแจกลูกเต๋าต่างกันไป (วนให้ครบ 12 แบบ)
      let s = createGame([0, 1, 2, 3], rng, Object.fromEntries([0, 1, 2, 3].map((i) => [i, DICE_IDS[(seed * 4 + i) % DICE_IDS.length]!])));
      const mem = newBotMemory();
      for (let step = 0; step < 8000 && s.phase.t !== 'over'; step++) {
        const who = whoActs(s)[0]!;
        const a = chooseAction(s, who, mem);
        const r = applyAction(s, a, rng);
        assert.ok(r.ok, `seed ${seed} step ${step}: ${JSON.stringify(a)} → ${r.ok ? '' : r.error}`);
        if (r.ok) checkJail(s, a, r.events, r.state);
        s = r.state;
        check(s);
        for (const e of r.events) if (e.t === 'skill') skillsUsed.add(e.dice);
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
    assert.ok(skillsUsed.size >= 4, `bots only used ${[...skillsUsed].join(',')}`);
  });

  // เล่นหลายเกม (2-4 คน, ลูกเต๋าสลับครบ 12 แบบ) พร้อมแกล้งแก้ state กลางเกม (เงินหมด/ติดคุกตาที่ 3/ใบรอดคุก/อีเวนต์สุ่ม/ล้างคูลดาวน์)
  // เพื่อบีบให้บอทเจอเงื่อนไขหนัก ๆ: ต้องไม่เลือก action ผิดกติกาเลย (ใน Room action ผิด = forfeit) และเกมต้องจบ
  for (const useSkills of [true, false]) {
    it(`never picks an illegal action under chaos and always finishes (${useSkills ? 'bot seat' : 'AFK human'})`, () => {
      const phases = new Set<string>();
      let finished = 0;
      const seeds = 60;
      for (let seed = 1; seed <= seeds; seed++) {
        const rng = seededRng(seed * 7919);
        const n = [2, 3, 4, 4, 4][seed % 5]!;
        const ids = Array.from({ length: n }, (_, i) => i);
        let s = createGame(ids, rng, Object.fromEntries(ids.map((i) => [i, DICE_IDS[(seed * 5 + i * 5) % DICE_IDS.length]!])));
        const mem = newBotMemory();
        for (let step = 0; step < 20000 && s.phase.t !== 'over'; step++) {
          if (!s.trade && rng.int(40) === 0) {
            s = structuredClone(s);
            const p = s.players.find((x) => x.id === s.current)!;
            const k = rng.int(6);
            // ห้ามลดเงินระหว่างประมูล: ผู้ที่ประมูลไว้ต้องมีเงินจนจบ (เกมจริงเงินไม่ลดระหว่างนั้น)
            if (k === 0) {
              if (s.phase.t !== 'auction') p.cash = rng.int(60);
            } else if (k === 1) {
              // เข้าคุกได้จริงเฉพาะตอนเริ่มตา/จบตา (กลางการตัดสินใจหลังลงช่อง เช่น rail/buy ตัวหมากไม่ได้อยู่ในคุก)
              if (s.phase.t !== 'roll' && s.phase.t !== 'end') continue;
              p.inJail = true;
              p.jailTurns = 2;
              p.pos = 10;
              if (s.phase.t === 'end') s.phase = { t: 'roll' };
            } else if (k === 2) p.jailCards.push(rng.int(2) ? 'chance' : 'chest');
            else if (k === 3) s.event = { id: (['festival', 'boom', 'drought', 'bandits'] as const)[rng.int(4)]!, until: s.round + 2, group: 'orange' };
            else if (k === 4) for (const q of s.players) q.cooldown = 0;
            else p.cash = 1500 + rng.int(3000);
          }
          const who = whoActs(s)[0]!;
          phases.add(s.phase.t);
          const a = chooseAction(s, who, mem, useSkills);
          const r = applyAction(s, a, rng);
          assert.ok(r.ok, `seed ${seed} step ${step}: ${JSON.stringify(a)} in ${JSON.stringify(s.phase)} → ${r.ok ? '' : r.error}`);
          checkJail(s, a, r.events, r.state);
          s = r.state;
          check(s);
        }
        if (s.phase.t === 'over') finished++;
      }
      for (const ph of ['roll', 'buy', 'rent', 'auction', 'debt', 'end', 'rail']) assert.ok(phases.has(ph), `phase ${ph} never exercised`);
      assert.ok(finished >= seeds - 1, `only ${finished}/${seeds} games finished`);
    });
  }

  describe('dice abilities', () => {
    const pl = (s: GameState, id: number) => s.players.find((p) => p.id === id)!;
    const give = (s: GameState, id: number, dice: DiceId) => void (pl(s, id).dice = dice);

    it('shield: shields a big rent but pays a small one, and only while it is ready', () => {
      const s = base();
      give(s, 0, 'shield');
      s.props[39]!.owner = 1;
      s.phase = { t: 'rent', square: 39, owner: 1, amount: 100 };
      assert.deepEqual(chooseAction(s, 0), { t: 'useSkill', by: 0 });
      s.phase = { t: 'rent', square: 39, owner: 1, amount: 40 };
      assert.equal(chooseAction(s, 0).t, 'payRent');
      pl(s, 0).cooldown = 3;
      s.phase = { t: 'rent', square: 39, owner: 1, amount: 500 };
      assert.equal(chooseAction(s, 0).t, 'payRent', 'recharging');
    });

    it("an AFK human's turn never spends the saved ability", () => {
      const s = base();
      give(s, 0, 'shield');
      s.phase = { t: 'rent', square: 39, owner: 1, amount: 500 };
      assert.deepEqual(chooseAction(s, 0, newBotMemory(), true), { t: 'useSkill', by: 0 });
      assert.equal(chooseAction(s, 0, newBotMemory(), false).t, 'payRent');
      give(s, 3, 'thief');
      s.phase = { t: 'end' };
      s.current = 3;
      pl(s, 1).cash = 900;
      assert.equal(chooseAction(s, 3, newBotMemory(), true).t, 'useSkill');
      assert.equal(chooseAction(s, 3, newBotMemory(), false).t, 'endTurn');
    });

    it('thief robs the richest cash, frost freezes the wealthiest rival', () => {
      const s = base();
      s.phase = { t: 'end' };
      give(s, 3, 'thief');
      s.current = 3;
      pl(s, 1).cash = 900;
      pl(s, 0).cash = 200;
      pl(s, 2).cash = 100;
      assert.deepEqual(chooseAction(s, 3), { t: 'useSkill', by: 3, target: 1 });
      give(s, 2, 'frost');
      s.current = 2;
      pl(s, 1).cash = 5000;
      assert.deepEqual(chooseAction(s, 2), { t: 'useSkill', by: 2, target: 1 });
    });

    it('twin: rolls extra when rich or to leave jail; skips when poor', () => {
      const s = base();
      give(s, 0, 'twin');
      assert.deepEqual(chooseAction(s, 0), { t: 'useSkill', by: 0 });
      pl(s, 0).cash = 100;
      assert.equal(chooseAction(s, 0).t, 'roll');
      pl(s, 0).inJail = true;
      assert.equal(chooseAction(s, 0).t, 'useSkill');
    });

    it("loaded picks a die value that lands on a free property; swap takes a rival's good square", () => {
      const s = base();
      give(s, 0, 'loaded');
      pl(s, 0).pos = 1; // ลูกแรก 6 + ลูกที่สอง → ช่อง 8-13: ส่วนใหญ่เป็นที่ว่าง; แต้มต่ำชนช่องไพ่/ภาษี/ที่ของคนอื่น
      for (const i of [3, 5]) s.props[i]!.owner = 1; // ช่อง 3, 5 เป็นของคนอื่น (ค่าเช่า)
      const a = chooseAction(s, 0);
      if (a.t === 'useSkill') assert.ok(a.target! >= 1 && a.target! <= 6);
      assert.ok(a.t === 'useSkill' || a.t === 'roll');
      const w = base();
      give(w, 0, 'swap');
      pl(w, 0).pos = 4; // ภาษี
      pl(w, 1).pos = 6; // ที่ว่างที่ซื้อได้
      assert.deepEqual(chooseAction(w, 0), { t: 'useSkill', by: 0, target: 1 });
      pl(w, 0).cash = 100; // ซื้อไม่ไหว: ไม่คุ้มสลับ
      assert.equal(chooseAction(w, 0).t, 'roll');
    });

    it('blockade shuts the costliest rival square within reach', () => {
      const s = base();
      give(s, 0, 'blockade');
      pl(s, 0).pos = 0;
      s.props[6]!.owner = 1;
      s.props[6]!.houses = 3; // ค่าเช่าสูง ห่าง 6 ช่อง
      s.props[3]!.owner = 2; // ค่าเช่าต่ำ
      s.props[39]!.owner = 2;
      s.props[39]!.houses = 5; // แพงสุดแต่อยู่ไกลเกิน 12 ช่อง
      assert.deepEqual(chooseAction(s, 0), { t: 'useSkill', by: 0, target: 6 });
      s.props[6]!.houses = 0;
      assert.equal(chooseAction(s, 0).t, 'roll', 'nothing costly within reach');
      s.phase = { t: 'end' };
      s.props[6]!.houses = 3;
      assert.equal(chooseAction(s, 0).t, 'endTurn', 'only before rolling');
    });

    it('trap goes ahead of the next rival', () => {
      const s = base();
      give(s, 3, 'trap');
      s.current = 3;
      s.phase = { t: 'end' };
      pl(s, 0).pos = 10; // คนถัดไปหลังที่นั่ง 3 = ที่นั่ง 0
      assert.deepEqual(chooseAction(s, 3), { t: 'useSkill', by: 3, target: 17 });
      pl(s, 0).pos = 23; // 30 = Go To Jail วางไม่ได้ → ช่องถัดไป
      assert.deepEqual(chooseAction(s, 3), { t: 'useSkill', by: 3, target: 31 });
      s.trap = { square: 5, owner: 3 };
      assert.deepEqual(chooseAction(s, 3), { t: 'useSkill', by: 3, target: 31 }, 'trap behind the rival moves ahead');
      s.trap = { square: 28, owner: 3 };
      assert.equal(chooseAction(s, 3).t, 'endTurn', 'trap already ahead stays');
      s.trap = null;
      s.phase = { t: 'roll' };
      assert.equal(chooseAction(s, 3).t, 'roll', 'only at the end of the turn');
    });

    it("passive dice change the bot's prices: merchant buys cheaper, key always pays the free jail fine", () => {
      const s = base();
      give(s, 0, 'merchant');
      pl(s, 0).cash = 175;
      pl(s, 0).pos = 11;
      s.phase = { t: 'buy', square: 11 }; // 140 → 120 (merchant); เหลือ 55 < สำรอง 100 → ประมูลแทน
      assert.equal(chooseAction(s, 0).t, 'auction');
      pl(s, 0).cash = 220; // 220 - 120 = 100 ≥ สำรอง (ถ้าไม่มีส่วนลด 220 - 140 = 80 < 100)
      assert.equal(chooseAction(s, 0).t, 'buy');
      const k = base();
      give(k, 0, 'key');
      pl(k, 0).inJail = true;
      pl(k, 0).cash = 50;
      assert.equal(chooseAction(k, 0).t, 'payJail');
    });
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
