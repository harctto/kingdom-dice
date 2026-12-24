import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { BOARD_SIZE, SQUARES, groupSquares } from './board.ts';
import { CHANCE, CHEST, DOOM_ID, DOOM_ODDS, cardOf, deckCards } from './cards.ts';
import {
  JAIL_FINE,
  buildBlocker,
  buyoutPrice,
  START_CASH,
  applyAction,
  createGame,
  eventsFor,
  netWorth,
  publicState,
  rentFor,
  seededRng,
  railTargets,
  skillBlocker,
  skillTargets,
  standings,
  unmortgageCost,
  whoActs,
  BANDIT_LOSS,
  EVENT_EVERY,
  EVENT_FIRST_ROUND,
  EVENT_LASTS,
  GO_SALARY,
  buildCost,
  buyPrice,
  jailFine,
} from './rules.ts';
import { BLOCKADE_ROUNDS, DICE, DICE_IDS, GOLDEN_BONUS, HIDDEN_COOLDOWN, INSURANCE_RENT, THIEF_AMOUNT, TRAP_AMOUNT, TRAP_MOVE_COOLDOWN } from './dice.ts';
import type { Action, DeckName, DiceId, GameEvent, GameState, Rng } from './types.ts';

// ---------- helpers ----------
function dice(...d: number[]): Rng {
  const q = [...d];
  return {
    die: () => {
      const x = q.shift();
      if (x === undefined) throw new Error('test ran out of scripted dice');
      return x;
    },
    int: () => 0,
  };
}

/** ผู้เล่น id 0..n-1 เรียงตามลำดับตา, ตา p0 */
function setup(n = 3): GameState {
  const s = createGame(
    Array.from({ length: n }, (_, i) => i),
    seededRng(7),
  );
  s.players.sort((a, b) => a.id - b.id);
  s.current = 0;
  return s;
}

function act(s: GameState, a: Action, ...d: number[]): { state: GameState; events: GameEvent[] } {
  const r = applyAction(s, a, dice(...d));
  if (!r.ok) throw new Error(`action ${JSON.stringify(a)} rejected: ${r.error}`);
  return r;
}
function reject(s: GameState, a: Action, pattern: RegExp, ...d: number[]): void {
  const r = applyAction(s, a, dice(...d));
  assert.equal(r.ok, false, `expected ${JSON.stringify(a)} to be rejected`);
  if (!r.ok) assert.match(r.error, pattern);
}

const own = (s: GameState, id: number, ...sq: number[]) => sq.forEach((i) => void ((s.props[i]!.owner = id)));
const player = (s: GameState, id: number) => s.players.find((p) => p.id === id)!;
const at = (s: GameState, id: number, pos: number) => void (player(s, id).pos = pos);
const cash = (s: GameState, id: number, v: number) => void (player(s, id).cash = v);
const cardId = (deck: DeckName, k: string, extra?: (e: any) => boolean) =>
  deckCards(deck).find((c) => c.effect.k === k && (!extra || extra(c.effect)))!.id;
/** ใส่ไพ่ใบนั้นไว้บนสุดของสำรับ */
function top(s: GameState, deck: DeckName, id: number): void {
  s[deck] = [id, ...s[deck].filter((x) => x !== id)];
}
const rollRaw = (s: GameState, ...d: number[]) => act(s, { t: 'roll', by: s.current }, ...d);
/** ทอยแล้วจ่ายค่าเช่าทันทีถ้าลงช่องคนอื่น (ให้เทสต์เดิมที่เช็คเงินยังใช้ได้) */
const roll = (s: GameState, ...d: number[]) => {
  const r = rollRaw(s, ...d);
  if (r.state.phase.t !== 'rent') return r;
  const p = act(r.state, { t: 'payRent', by: r.state.current });
  return { state: p.state, events: [...r.events, ...p.events] };
};

// ---------- board / cards ----------
describe('board and cards data', () => {
  it('has the classic layout', () => {
    assert.equal(SQUARES.length, 40);
    assert.equal(BOARD_SIZE, 40);
    const count = (k: string) => SQUARES.filter((s) => s.kind === k).length;
    assert.equal(count('property'), 22);
    assert.equal(count('railroad'), 4);
    assert.equal(count('utility'), 2);
    assert.equal(count('chance'), 3);
    assert.equal(count('chest'), 3);
    assert.equal(count('tax'), 2);
  });
  it('group sizes are right and mortgage is half the price', () => {
    for (const g of ['brown', 'darkblue', 'utility'] as const) assert.equal(groupSquares(g).length, 2, g);
    assert.equal(groupSquares('railroad').length, 4);
    for (const g of ['lightblue', 'pink', 'orange', 'red', 'yellow', 'green'] as const) assert.equal(groupSquares(g).length, 3, g);
    for (const sq of SQUARES) if (sq.price) assert.equal(sq.mortgage, sq.price / 2);
  });
  it('colored properties have 6 rent levels that rise', () => {
    for (const sq of SQUARES.filter((x) => x.kind === 'property')) {
      assert.equal(sq.rent?.length, 6, sq.name);
      assert.deepEqual([...sq.rent!], [...sq.rent!].sort((a, b) => a - b), sq.name);
    }
  });
  it('each deck has 20 cards with exactly one jail card and no doom card in the cycle', () => {
    for (const deck of [CHANCE, CHEST]) {
      assert.equal(deck.length, 20);
      assert.equal(deck.filter((c) => c.effect.k === 'jailCard').length, 1);
      assert.equal(deck.filter((c) => c.effect.k === 'doom').length, 0);
      assert.deepEqual(deck.map((c) => c.id), deck.map((_, i) => i));
    }
  });
  it('each deck has one doom card with the id right after the normal cards', () => {
    for (const d of ['chance', 'chest'] as const) {
      assert.equal(DOOM_ID, deckCards(d).length);
      assert.equal(cardOf(d, DOOM_ID).effect.k, 'doom');
    }
    assert.equal(DOOM_ODDS, 100);
  });
});

describe('createGame', () => {
  it('deals $1500, full decks, bank supply', () => {
    const s = createGame([3, 5, 6], seededRng(1));
    assert.equal(s.players.length, 3);
    assert.ok(s.players.every((p) => p.cash === START_CASH && p.pos === 0 && !p.inJail));
    assert.deepEqual([...s.chance].sort((a, b) => a - b), CHANCE.map((c) => c.id));
    assert.deepEqual([...s.chest].sort((a, b) => a - b), CHEST.map((c) => c.id));
    assert.equal(s.houseSupply, 32);
    assert.equal(s.hotelSupply, 12);
    assert.equal(s.current, s.players[0]!.id);
    assert.deepEqual(s.players.map((p) => p.id).sort(), [3, 5, 6]);
  });
  it('needs 2+ distinct players', () => {
    assert.throws(() => createGame([1], seededRng(1)));
    assert.throws(() => createGame([1, 1], seededRng(1)));
  });
  it('does not mutate the previous state', () => {
    const s = setup();
    const before = JSON.stringify(s);
    act(s, { t: 'roll', by: 0 }, 1, 2);
    assert.equal(JSON.stringify(s), before);
  });
  it('publicState hides deck order', () => {
    const p = publicState(setup());
    assert.deepEqual(p.chance, []);
    assert.deepEqual(p.chest, []);
  });
  it("publicState hides a rival's trap and its cooldown", () => {
    const s = setup(3);
    s.players[0]!.dice = 'trap';
    s.players[0]!.cooldown = 4;
    s.trap = { square: 7, owner: 0 };
    const before = JSON.stringify(s);
    const mine = publicState(s, 0);
    assert.deepEqual(mine.trap, { square: 7, owner: 0 });
    assert.equal(mine.players[0]!.cooldown, 4);
    for (const viewer of [1, null]) {
      const v = publicState(s, viewer);
      assert.equal(v.trap, null);
      assert.equal(v.players[0]!.cooldown, HIDDEN_COOLDOWN);
      assert.equal(v.players[1]!.cooldown, 0, 'other dice keep their cooldown');
    }
    assert.equal(JSON.stringify(s), before, 'the real state is untouched');
  });
  it('eventsFor drops the trap placement for everyone but its owner', () => {
    const placed: GameEvent = { t: 'skill', player: 0, dice: 'trap', target: 7 };
    const sprung: GameEvent = { t: 'trap', player: 1, owner: 0, square: 7, amount: 150 };
    const other: GameEvent = { t: 'skill', player: 2, dice: 'blockade', target: 3 };
    assert.deepEqual(eventsFor(0, [placed, sprung, other]), [placed, sprung, other]);
    assert.deepEqual(eventsFor(1, [placed, sprung, other]), [sprung, other]);
    assert.deepEqual(eventsFor(null, [placed]), []);
  });
});

// ---------- turn flow ----------
describe('rolling and moving', () => {
  it('moves by the dice and offers an unowned property', () => {
    const r = roll(setup(), 1, 2);
    assert.equal(player(r.state, 0).pos, 3);
    assert.deepEqual(r.state.phase, { t: 'buy', square: 3 });
  });
  it('buy takes the money, then the turn can end', () => {
    let s = roll(setup(), 1, 2).state;
    s = act(s, { t: 'buy', by: 0 }).state;
    assert.equal(player(s, 0).cash, 1440);
    assert.equal(s.props[3]!.owner, 0);
    assert.deepEqual(s.phase, { t: 'end' });
    s = act(s, { t: 'endTurn', by: 0 }).state;
    assert.equal(s.current, 1);
    assert.deepEqual(s.phase, { t: 'roll' });
  });
  it('cannot buy without enough cash', () => {
    const s = setup();
    cash(s, 0, 50);
    const r = roll(s, 1, 2).state;
    reject(r, { t: 'buy', by: 0 }, /Not enough cash/);
  });
  it('only the current player can act', () => {
    reject(setup(), { t: 'roll', by: 1 }, /Not your turn/);
  });
  it('doubles roll again after the square is resolved', () => {
    let s = roll(setup(), 3, 3).state; // Oriental
    assert.equal(s.phase.t, 'buy');
    s = act(s, { t: 'buy', by: 0 }).state;
    assert.deepEqual(s.phase, { t: 'roll' });
    assert.equal(s.current, 0);
  });
  it('third doubles in a row sends you to jail without moving, but you may still roll', () => {
    const s = setup();
    s.doubles = 2;
    const r = roll(s, 1, 1).state;
    assert.equal(player(r, 0).pos, 10);
    assert.equal(player(r, 0).inJail, true);
    assert.deepEqual(r.phase, { t: 'roll' });
    assert.equal(r.current, 0);
  });
  it('the roll after a doubles jail: non-doubles ends the turn, doubles walks out with no extra roll', () => {
    const s = setup();
    s.doubles = 2;
    const jailed = roll(s, 1, 1).state;
    const stay = roll(jailed, 1, 2).state;
    assert.equal(player(stay, 0).inJail, true);
    assert.deepEqual(stay.phase, { t: 'end' });
    const out = roll(jailed, 2, 2).state;
    assert.equal(player(out, 0).inJail, false);
    assert.equal(player(out, 0).pos, 14);
    assert.equal(out.rollAgain, false);
  });
  it('passing Go pays $200', () => {
    const s = setup();
    at(s, 0, 38);
    const r = roll(s, 1, 2);
    assert.equal(player(r.state, 0).pos, 1);
    assert.equal(player(r.state, 0).cash, 1700);
    assert.ok(r.events.some((e) => e.t === 'passGo'));
  });
  it('Go To Jail square ends the turn in jail without doubles, but doubles still roll again', () => {
    const s = setup();
    at(s, 0, 28);
    const r = roll(s, 1, 1).state;
    assert.equal(player(r, 0).inJail, true);
    assert.deepEqual(r.phase, { t: 'roll' });
    const t = setup();
    at(t, 0, 27);
    const n = roll(t, 1, 2).state;
    assert.equal(player(n, 0).inJail, true);
    assert.deepEqual(n.phase, { t: 'end' });
  });
  it('income tax is paid to the bank', () => {
    const s = setup();
    at(s, 0, 1);
    const r = roll(s, 1, 2).state;
    assert.equal(player(r, 0).cash, 1300);
    assert.deepEqual(r.phase, { t: 'end' });
  });
  it('free parking pays nothing', () => {
    const s = setup();
    at(s, 0, 15);
    const r = roll(s, 2, 3).state;
    assert.equal(player(r, 0).cash, 1500);
  });
  it('turn skips bankrupt players', () => {
    let s = setup();
    s.players[1]!.bankrupt = true;
    s = act(roll(s, 1, 3).state, { t: 'endTurn', by: 0 }).state;
    assert.equal(s.current, 2);
  });
});

// ---------- rent ----------
describe('rent', () => {
  it('pays base rent to the owner', () => {
    const s = setup();
    own(s, 1, 3);
    const r = roll(s, 1, 2).state;
    assert.equal(player(r, 0).cash, 1494);
    assert.equal(player(r, 1).cash, 1506);
    assert.deepEqual(r.phase, { t: 'end' });
  });
  it('doubles rent on a full unimproved color group', () => {
    const s = setup();
    own(s, 1, 1, 3);
    assert.equal(rentFor(s, 3), 12);
  });
  it('uses the house table', () => {
    const s = setup();
    own(s, 1, 1, 3);
    s.props[3]!.houses = 2;
    assert.equal(rentFor(s, 3), 90);
    s.props[3]!.houses = 5;
    assert.equal(rentFor(s, 3), 675);
  });
  it('railroad rent depends on how many are owned', () => {
    const s = setup();
    own(s, 1, 5);
    assert.equal(rentFor(s, 5), 25);
    own(s, 1, 15);
    assert.equal(rentFor(s, 5), 50);
    own(s, 1, 25, 35);
    assert.equal(rentFor(s, 5), 200);
  });
  it('landing on own railroad with another own railroad offers a free ride (or not)', () => {
    const s = setup();
    own(s, 0, 5, 25);
    at(s, 0, 1);
    const r = rollRaw(s, 1, 3).state; // 1 + 4 = 5 (ไม่เบิ้ล)
    assert.deepEqual(r.phase, { t: 'rail', square: 5 });
    assert.equal(whoActs(r)[0], 0);
    reject(r, { t: 'ride', by: 0, to: 15 }, /cannot ride/); // 15 ไม่ใช่ของเรา
    reject(r, { t: 'ride', by: 0, to: 5 }, /cannot ride/);
    reject(r, { t: 'endTurn', by: 0 }, /Not allowed/);
    const ride = act(r, { t: 'ride', by: 0, to: 25 });
    assert.equal(player(ride.state, 0).pos, 25);
    assert.equal(player(ride.state, 0).cash, 1500, 'riding is free and pays no Go salary');
    assert.ok(ride.events.some((e) => e.t === 'rail' && e.from === 5 && e.to === 25));
    assert.equal(ride.state.phase.t, 'end', 'no second ride offer at the destination');
    const skip = act(r, { t: 'skipRail', by: 0 });
    assert.equal(player(skip.state, 0).pos, 5);
    assert.equal(skip.state.phase.t, 'end');
  });
  it('no ride offer with a single railroad, a mortgaged one, or on someone else\'s', () => {
    const one = setup();
    own(one, 0, 5);
    at(one, 0, 1);
    assert.equal(rollRaw(one, 1, 3).state.phase.t, 'end');
    const mort = setup();
    own(mort, 0, 5, 25);
    mort.props[25]!.mortgaged = true;
    at(mort, 0, 1);
    assert.equal(rollRaw(mort, 1, 3).state.phase.t, 'end');
    const theirs = setup();
    own(theirs, 1, 5, 25);
    at(theirs, 0, 1);
    assert.equal(rollRaw(theirs, 1, 3).state.phase.t, 'rent');
  });
  it('a ride keeps the doubles roll-again', () => {
    const s = setup();
    own(s, 0, 5, 35);
    at(s, 0, 1);
    const r = rollRaw(s, 2, 2).state; // doubles
    const ride = act(r, { t: 'ride', by: 0, to: 35 }).state;
    assert.equal(ride.phase.t, 'roll');
  });
  it('utility rent is fixed: $28 with one, $70 with both, whatever the dice', () => {
    for (const [d1, d2] of [[2, 3], [6, 5]] as const) {
      const s = setup();
      own(s, 1, 12);
      at(s, 0, 12 - d1 - d2 + 40);
      const r = rollRaw(s, d1, d2).state;
      assert.equal(r.phase.t === 'rent' ? r.phase.amount : null, 28, `one utility, dice ${d1}+${d2}`);
      own(s, 1, 28);
      const r2 = rollRaw(s, d1, d2).state;
      assert.equal(r2.phase.t === 'rent' ? r2.phase.amount : null, 70, `both utilities, dice ${d1}+${d2}`);
    }
  });
  it('mortgaged and own properties collect no rent', () => {
    const s = setup();
    own(s, 1, 3);
    s.props[3]!.mortgaged = true;
    assert.equal(player(roll(s, 1, 2).state, 0).cash, 1500);
    const t = setup();
    own(t, 0, 3);
    assert.equal(player(roll(t, 1, 2).state, 0).cash, 1500);
  });
});

// ---------- rent choice / buyout / upgrade ----------
  const side = (cash = 0, props: number[] = [], jailCards = 0) => ({ cash, props, jailCards });
describe('landing on a property owned by someone else', () => {
  const landed = () => {
    const s = setup();
    own(s, 1, 3);
    return rollRaw(s, 1, 2).state;
  };
  it('waits for payRent instead of charging at once', () => {
    const s = landed();
    assert.deepEqual(s.phase, { t: 'rent', square: 3, owner: 1, amount: 6 });
    assert.equal(player(s, 0).cash, 1500);
    reject(s, { t: 'endTurn', by: 0 }, /Not allowed/);
    const r = act(s, { t: 'payRent', by: 0 }).state;
    assert.equal(player(r, 0).cash, 1494);
    assert.deepEqual(r.phase, { t: 'end' });
  });
  it('an accepted offer buys the square and skips the rent', () => {
    let s = landed();
    s = act(s, { t: 'propose', by: 0, to: 1, give: side(100), get: side(0, [3]) }).state;
    s = act(s, { t: 'acceptTrade', by: 1 }).state;
    assert.equal(s.props[3]!.owner, 0);
    assert.equal(player(s, 0).cash, 1400);
    assert.deepEqual(s.phase, { t: 'end' });
  });
  it('a rejected offer leaves the rent due', () => {
    let s = landed();
    s = act(s, { t: 'propose', by: 0, to: 1, give: side(100), get: side(0, [3]) }).state;
    s = act(s, { t: 'rejectTrade', by: 1 }).state;
    assert.equal(s.phase.t, 'rent');
    assert.equal(act(s, { t: 'payRent', by: 0 }).state.phase.t, 'end');
  });
  it('only an offer for the landed square is allowed', () => {
    const s = landed();
    reject(s, { t: 'propose', by: 0, to: 1, give: side(100), get: side() }, /Offer to buy/);
    reject(s, { t: 'propose', by: 0, to: 2, give: side(100), get: side(0, [3]) }, /Offer to buy/);
  });
  it('cannot pay the rent → debt', () => {
    let s = landed();
    cash(s, 0, 2);
    s = act(s, { t: 'payRent', by: 0 }).state;
    assert.equal(s.phase.t, 'debt');
  });
  it('the owner going bankrupt cancels the rent', () => {
    const s = act(landed(), { t: 'forfeit', by: 1 }).state;
    assert.deepEqual(s.phase, { t: 'end' });
  });
});

describe('upgrades and buyout price', () => {
  it('a full colour set still needs landing on the square or on Start', () => {
    const s = setup();
    own(s, 0, 1, 3);
    s.moved = true;
    s.phase = { t: 'end' };
    at(s, 0, 5); // ทางรถไฟ
    assert.equal(buildBlocker(s, 0, 1), 'set');
    reject(s, { t: 'build', by: 0, square: 1 }, /Land on this property/);
    at(s, 0, 1);
    const r = act(s, { t: 'build', by: 0, square: 1 }).state;
    assert.equal(r.props[1]!.houses, 1);
    assert.equal(buildBlocker(r, 0, 1), 'once');
    assert.equal(buildBlocker(r, 0, 3), 'set');
  });
  it('can build on a landed-on own square without the full group, once per visit', () => {
    const s = setup();
    own(s, 0, 3);
    at(s, 0, 3);
    s.phase = { t: 'end' };
    s.moved = true;
    assert.equal(buildBlocker(s, 0, 3), null);
    const r = act(s, { t: 'build', by: 0, square: 3 }).state;
    assert.equal(r.props[3]!.houses, 1);
    assert.equal(player(r, 0).cash, 1450);
    assert.equal(buildBlocker(r, 0, 3), 'once');
    reject(r, { t: 'build', by: 0, square: 3 }, /only once/);
    at(s, 0, 5);
    assert.equal(buildBlocker(s, 0, 3), 'set');
  });
  it('standing still at the start of the turn cannot upgrade a partial set', () => {
    const s = setup();
    own(s, 0, 3);
    at(s, 0, 3);
    assert.equal(s.moved, false);
    assert.equal(buildBlocker(s, 0, 3), 'land');
    reject(s, { t: 'build', by: 0, square: 3 }, /Land on a property first/);
  });
  it('landing exactly on Start lets you upgrade any owned street once', () => {
    const s = setup();
    own(s, 0, 6, 16); // สองช่องคนละชุด ไม่ครบสีทั้งคู่
    at(s, 0, 36);
    const r = roll(s, 1, 3).state; // 36 + 4 = 40 → ช่อง 0
    assert.equal(player(r, 0).pos, 0);
    assert.equal(buildBlocker(r, 0, 6), null);
    assert.equal(buildBlocker(r, 0, 16), null);
    const b = act(r, { t: 'build', by: 0, square: 16 }).state;
    assert.equal(b.props[16]!.houses, 1);
    assert.equal(buildBlocker(b, 0, 6), 'once');
  });
  it('a partial set does not need to be built evenly when upgrading a landed square', () => {
    const s = setup();
    own(s, 0, 6, 8); // ชมพูอ่อน 3 ช่อง ถือ 2
    s.props[6]!.houses = 1;
    at(s, 0, 8);
    s.moved = true;
    assert.equal(buildBlocker(s, 0, 8), null);
    at(s, 0, 6);
    assert.equal(buildBlocker(s, 0, 6), null); // 1 บ้าน > 0 ที่อีกช่อง: เดิมติด 'even'
  });
  it('buyout price = price + buildings, doubled for a full colour group', () => {
    const s = setup();
    own(s, 1, 1);
    assert.equal(buyoutPrice(s, 1), 60);
    s.props[1]!.houses = 2;
    assert.equal(buyoutPrice(s, 1), 160);
    own(s, 1, 3);
    assert.equal(buyoutPrice(s, 1), 320);
  });
});

// ---------- jail ----------
describe('jail', () => {
  const jailed = () => {
    const s = setup();
    at(s, 0, 10);
    player(s, 0).inJail = true;
    return s;
  };
  it('pay the fine then roll normally', () => {
    const r = act(jailed(), { t: 'payJail', by: 0 }, 1, 2).state; // จ่ายแล้วทอยให้อัตโนมัติ
    assert.equal(player(r, 0).cash, 1500 - JAIL_FINE);
    assert.equal(player(r, 0).inJail, false);
    assert.equal(player(r, 0).pos, 13);
    assert.deepEqual(r.phase, { t: 'buy', square: 13 });
  });
  it('use a Get Out of Jail Free card and return it to the deck', () => {
    const s = jailed();
    s.chance = s.chance.filter((x) => x !== cardId('chance', 'jailCard'));
    player(s, 0).jailCards = ['chance'];
    const r = act(s, { t: 'useJailCard', by: 0 }, 1, 2).state;
    assert.equal(player(r, 0).inJail, false);
    assert.equal(player(r, 0).pos, 13);
    assert.equal(r.chance.at(-1), cardId('chance', 'jailCard'));
    reject(jailed(), { t: 'useJailCard', by: 0 }, /no Get Out/);
  });
  it('rolling doubles leaves jail and moves, but gives no extra roll', () => {
    const r = roll(jailed(), 2, 2).state;
    assert.equal(player(r, 0).inJail, false);
    assert.equal(player(r, 0).pos, 14);
    const done = act(r, { t: 'buy', by: 0 }).state;
    assert.deepEqual(done.phase, { t: 'end' });
  });
  it('rolling onto the jail square puts you in jail (no just visiting)', () => {
    const s = setup();
    at(s, 0, 7);
    const r = roll(s, 1, 2);
    assert.equal(player(r.state, 0).pos, 10);
    assert.equal(player(r.state, 0).inJail, true);
    assert.equal(player(r.state, 0).jailTurns, 0);
    assert.deepEqual(r.state.phase, { t: 'end' });
    assert.deepEqual(r.events.at(-1), { t: 'jail', player: 0, landed: true });
    assert.equal(r.events.filter((e) => e.t === 'move').length, 1);
  });
  it('rolling doubles onto the jail square jails you but keeps the one roll in jail', () => {
    const s = setup();
    at(s, 0, 6);
    const r = roll(s, 2, 2).state;
    assert.equal(player(r, 0).inJail, true);
    assert.deepEqual(r.phase, { t: 'roll' });
    const after = roll(r, 1, 2).state;
    assert.equal(player(after, 0).pos, 10);
    assert.equal(player(after, 0).inJail, true);
    assert.deepEqual(after.phase, { t: 'end' });
  });
  it('a failed roll keeps you in jail and ends the turn', () => {
    const r = roll(jailed(), 1, 2).state;
    assert.equal(player(r, 0).inJail, true);
    assert.equal(player(r, 0).jailTurns, 1);
    assert.deepEqual(r.phase, { t: 'end' });
  });
  it('third failed roll forces the fine and moves', () => {
    const s = jailed();
    player(s, 0).jailTurns = 2;
    const r = roll(s, 1, 2).state;
    assert.equal(player(r, 0).inJail, false);
    assert.equal(player(r, 0).pos, 13);
    assert.equal(player(r, 0).cash, 1450);
    assert.equal(r.phase.t, 'buy');
  });
  it('third failed roll without cash makes a debt that moves you once paid', () => {
    const s = jailed();
    player(s, 0).jailTurns = 2;
    cash(s, 0, 20);
    own(s, 0, 1);
    let r = roll(s, 1, 2).state;
    assert.equal(r.phase.t, 'debt');
    assert.equal(player(r, 0).inJail, true);
    reject(r, { t: 'payDebt', by: 0 }, /Still not enough/);
    r = act(r, { t: 'mortgage', by: 0, square: 1 }).state;
    r = act(r, { t: 'payDebt', by: 0 }).state;
    assert.equal(player(r, 0).inJail, false);
    assert.equal(player(r, 0).pos, 13);
    assert.equal(player(r, 0).cash, 0);
  });
  it('can still be paid rent while in jail', () => {
    const s = setup();
    own(s, 1, 3);
    s.current = 1;
    at(s, 0, 3);
    assert.equal(rentFor(s, 3), 6);
  });
});

// ---------- cards ----------
describe('cards', () => {
  const onChance = () => {
    const s = setup();
    at(s, 0, 0);
    return s; // roll [3,4] → square 7 (Chance)
  };
  it('advance to Go collects $200', () => {
    const s = onChance();
    top(s, 'chance', cardId('chance', 'advance', (e) => e.to === 0));
    const r = roll(s, 3, 4).state;
    assert.equal(player(r, 0).pos, 0);
    assert.equal(player(r, 0).cash, 1700);
  });
  it('advance to a square past you does not collect Go but lets you buy', () => {
    const s = onChance();
    top(s, 'chance', cardId('chance', 'advance', (e) => e.to === 24));
    const r = roll(s, 3, 4).state;
    assert.equal(player(r, 0).pos, 24);
    assert.equal(player(r, 0).cash, 1500);
    assert.equal(r.phase.t, 'buy');
  });
  it('advance to a square behind you collects Go', () => {
    const s = setup();
    top(s, 'chance', cardId('chance', 'advance', (e) => e.to === 5));
    at(s, 0, 15); // 15 + 7 = 22 (Chance)
    const r = roll(s, 3, 4).state;
    assert.equal(player(r, 0).pos, 5);
    assert.equal(player(r, 0).cash, 1700);
  });
  it('nearest railroad pays double rent', () => {
    const s = onChance();
    own(s, 1, 15);
    top(s, 'chance', cardId('chance', 'nearest', (e) => e.what === 'railroad'));
    const r = roll(s, 3, 4).state;
    assert.equal(player(r, 0).pos, 15);
    assert.equal(player(r, 0).cash, 1450);
    assert.equal(player(r, 1).cash, 1550);
  });
  it('nearest utility pays the two-utility rent', () => {
    const s = onChance();
    own(s, 1, 12);
    top(s, 'chance', cardId('chance', 'nearest', (e) => e.what === 'utility'));
    const r = roll(s, 3, 4).state;
    assert.equal(player(r, 0).pos, 12);
    assert.equal(player(r, 0).cash, 1430);
  });
  it('go back 3 can chain into another card', () => {
    const s = setup();
    at(s, 0, 29);
    top(s, 'chance', cardId('chance', 'back'));
    top(s, 'chest', cardId('chest', 'collect', (e) => e.amount === 200));
    const r = roll(s, 3, 4).state; // 36 chance → 33 chest → +200
    assert.equal(player(r, 0).pos, 33);
    assert.equal(player(r, 0).cash, 1700);
  });
  it('go to jail card', () => {
    const s = onChance();
    top(s, 'chance', cardId('chance', 'jail'));
    const r = roll(s, 3, 4).state;
    assert.equal(player(r, 0).inJail, true);
    assert.equal(player(r, 0).pos, 10);
    assert.deepEqual(r.phase, { t: 'end' });
  });
  it('Get Out of Jail Free is kept by the player and leaves the deck', () => {
    const s = onChance();
    const id = cardId('chance', 'jailCard');
    top(s, 'chance', id);
    const r = roll(s, 3, 4).state;
    assert.deepEqual(player(r, 0).jailCards, ['chance']);
    assert.ok(!r.chance.includes(id));
    assert.equal(r.chance.length, CHANCE.length - 1);
  });
  it('drawn cards go to the bottom of the deck', () => {
    const s = onChance();
    const id = cardId('chance', 'collect', (e) => e.amount === 50);
    top(s, 'chance', id);
    const r = roll(s, 3, 4).state;
    assert.equal(r.chance.at(-1), id);
    assert.equal(player(r, 0).cash, 1550);
  });
  it('repairs cost per house and hotel', () => {
    const s = onChance();
    own(s, 0, 1, 3);
    s.props[1]!.houses = 2;
    s.props[3]!.houses = 5;
    top(s, 'chance', cardId('chance', 'repairs'));
    const r = roll(s, 3, 4).state;
    assert.equal(player(r, 0).cash, 1500 - (2 * 25 + 100));
  });
  it('pay each player', () => {
    const s = onChance();
    top(s, 'chance', cardId('chance', 'payEach'));
    const r = roll(s, 3, 4).state;
    assert.equal(player(r, 0).cash, 1400);
    assert.equal(player(r, 1).cash, 1550);
    assert.equal(player(r, 2).cash, 1550);
  });
  it('pay each player without the cash makes a debt that pays everyone', () => {
    const s = onChance();
    cash(s, 0, 80);
    own(s, 0, 1);
    top(s, 'chance', cardId('chance', 'payEach'));
    let r = roll(s, 3, 4).state;
    assert.deepEqual(r.phase, { t: 'debt', creditor: null, amount: 100, each: 50, resume: { t: 'after' } });
    reject(r, { t: 'payDebt', by: 0 }, /Still not enough/);
    r = act(r, { t: 'mortgage', by: 0, square: 1 }).state; // 80 + 30 = 110
    r = act(r, { t: 'payDebt', by: 0 }).state;
    assert.equal(player(r, 0).cash, 10);
    assert.equal(player(r, 1).cash, 1550);
    assert.equal(player(r, 2).cash, 1550);
  });
});

describe('the 8 added cards (4 per deck)', () => {
  const chance = () => {
    const s = setup();
    at(s, 0, 0);
    return s; // roll [3,4] → square 7 (Chance)
  };
  const chest = () => {
    const s = setup();
    at(s, 0, 10);
    return s; // roll [3,4] → square 17 (Community Chest)
  };
  it('chance: advance to Marvin Gardens', () => {
    const s = chance();
    top(s, 'chance', cardId('chance', 'advance', (e) => e.to === 29));
    const r = roll(s, 3, 4).state;
    assert.equal(player(r, 0).pos, 29);
    assert.deepEqual(r.phase, { t: 'buy', square: 29 });
  });
  it('chance: raffle +$100, speeding fine -$75', () => {
    const a = chance();
    top(a, 'chance', cardId('chance', 'collect', (e) => e.amount === 100));
    assert.equal(player(roll(a, 3, 4).state, 0).cash, 1600);
    const b = chance();
    top(b, 'chance', cardId('chance', 'pay', (e) => e.amount === 75));
    assert.equal(player(roll(b, 3, 4).state, 0).cash, 1425);
  });
  it('chance: tournament bet collects $25 from everyone', () => {
    const s = chance();
    top(s, 'chance', cardId('chance', 'collectEach', (e) => e.amount === 25));
    const r = roll(s, 3, 4).state;
    assert.deepEqual([0, 1, 2].map((i) => player(r, i).cash), [1550, 1475, 1475]);
  });
  it('chest: sell armor +$75, castle wall repairs -$75', () => {
    const a = chest();
    top(a, 'chest', cardId('chest', 'collect', (e) => e.amount === 75));
    assert.equal(player(roll(a, 3, 4).state, 0).cash, 1575);
    const b = chest();
    top(b, 'chest', cardId('chest', 'pay', (e) => e.amount === 75));
    assert.equal(player(roll(b, 3, 4).state, 0).cash, 1425);
  });
  it('chest: charity banquet pays every other player $20', () => {
    const s = chest();
    top(s, 'chest', cardId('chest', 'payEach', (e) => e.amount === 20));
    const r = roll(s, 3, 4).state;
    assert.deepEqual([0, 1, 2].map((i) => player(r, i).cash), [1460, 1520, 1520]);
  });
  it('chest: trip to Pennsylvania Railroad', () => {
    const s = chest();
    top(s, 'chest', cardId('chest', 'advance', (e) => e.to === 15));
    const r = roll(s, 3, 4).state;
    assert.equal(player(r, 0).pos, 15);
    assert.deepEqual(r.phase, { t: 'buy', square: 15 });
  });
});

// ---------- การ์ดล้มละลาย ----------
describe('doom card (bankruptcy dice)', () => {
  /** int(DOOM_ODDS) = DOOM_ODDS-1 → การ์ดล้มละลายออก; int อื่น = 0 */
  function doomRng(...d: number[]): Rng {
    const q = [...d];
    return {
      die: () => {
        const x = q.shift();
        if (x === undefined) throw new Error('test ran out of scripted dice');
        return x;
      },
      int: (n) => (n === DOOM_ODDS ? DOOM_ODDS - 1 : 0),
    };
  }
  const go = (s: GameState, a: Action, ...d: number[]) => {
    const r = applyAction(s, a, doomRng(...d));
    if (!r.ok) throw new Error(`action ${JSON.stringify(a)} rejected: ${r.error}`);
    return r;
  };
  const rejectDoom = (s: GameState, a: Action, pattern: RegExp, ...d: number[]) => {
    const r = applyAction(s, a, doomRng(...d));
    assert.equal(r.ok, false);
    if (!r.ok) assert.match(r.error, pattern);
  };
  /** ผู้เล่น 0 ทอย [3,4] ลงช่องไพ่ (chance = ช่อง 7, chest = ช่อง 17) แล้วจับได้การ์ดล้มละลาย */
  const drawn = (deck: DeckName, n = 3) => {
    const s = setup(n);
    at(s, 0, deck === 'chance' ? 0 : 10);
    return go(s, { t: 'roll', by: 0 }, 3, 4);
  };

  it('drawing it puts the player into the fate phase; the deck is untouched', () => {
    for (const deck of ['chance', 'chest'] as const) {
      const r = drawn(deck);
      assert.deepEqual(r.state.phase, { t: 'fate', deck });
      assert.equal(r.state.doomDrawn, true);
      assert.equal(r.state[deck].length, 20);
      assert.ok(r.events.some((e) => e.t === 'card' && e.deck === deck && e.id === DOOM_ID));
      assert.deepEqual(whoActs(r.state), [0]);
    }
  });
  it('nothing else can be done until the player rolls for fate', () => {
    const { state } = drawn('chance');
    rejectDoom(state, { t: 'endTurn', by: 0 }, /Not allowed now/);
    rejectDoom(state, { t: 'roll', by: 0 }, /Not allowed now/, 1, 1);
    rejectDoom(state, { t: 'rollFate', by: 1 }, /Not your turn/, 3, 4);
  });
  it('rollFate is only allowed in the fate phase', () => {
    reject(setup(), { t: 'rollFate', by: 0 }, /Not allowed now/, 3, 4);
  });
  it('7 or more survives and collects $200 (7 is the boundary)', () => {
    for (const [a, b] of [[3, 4], [6, 6], [1, 6]] as const) {
      const { state } = drawn('chest');
      const r = go(state, { t: 'rollFate', by: 0 }, a, b);
      assert.equal(player(r.state, 0).bankrupt, false);
      assert.equal(player(r.state, 0).cash, 1700);
      assert.deepEqual(r.state.phase, { t: 'end' });
      assert.deepEqual(r.events.find((e) => e.t === 'fate'), { t: 'fate', player: 0, dice: [a, b], survived: true, amount: 200 });
    }
  });
  it('6 or less is bankruptcy: everything is wiped and the turn moves on', () => {
    for (const [a, b] of [[3, 3], [1, 2], [1, 1], [2, 4]] as const) {
      const s = setup(3);
      at(s, 0, 0);
      own(s, 0, 1, 3, 5);
      s.props[1]!.houses = 2;
      s.props[3]!.houses = 5;
      s.props[5]!.mortgaged = true;
      const supply = [s.houseSupply, s.hotelSupply];
      player(s, 0).jailCards = ['chance'];
      s.chance = s.chance.filter((x) => x !== cardId('chance', 'jailCard'));
      const d = go(s, { t: 'roll', by: 0 }, 3, 4);
      assert.equal(d.state.phase.t, 'fate');
      const r = go(d.state, { t: 'rollFate', by: 0 }, a, b);
      const me = player(r.state, 0);
      assert.equal(me.bankrupt, true);
      assert.equal(me.cash, 0);
      assert.deepEqual(me.jailCards, []);
      assert.ok(r.state.props.every((pr) => pr.owner !== 0), 'all property removed');
      assert.ok([1, 3, 5].every((i) => r.state.props[i]!.owner === null && r.state.props[i]!.houses === 0 && !r.state.props[i]!.mortgaged));
      assert.equal(r.state.houseSupply, supply[0]! + 2);
      assert.equal(r.state.hotelSupply, supply[1]! + 1);
      assert.ok(r.state.chance.includes(cardId('chance', 'jailCard')), 'jail card returned to the deck');
      assert.deepEqual(r.state.eliminated, [0]);
      assert.deepEqual(r.events.find((e) => e.t === 'fate'), { t: 'fate', player: 0, dice: [a, b], survived: false, amount: 0 });
      assert.ok(r.events.some((e) => e.t === 'bankrupt' && e.player === 0 && e.to === null));
      assert.equal(r.state.current, 1);
      assert.deepEqual(r.state.phase, { t: 'roll' });
    }
  });
  it('the player who busts in a 2-player game ends it', () => {
    const { state } = drawn('chance', 2);
    const r = go(state, { t: 'rollFate', by: 0 }, 1, 2);
    assert.equal(r.state.phase.t, 'over');
    assert.equal(r.state.winner, 1);
  });
  it('shows up at most once per game, across both decks', () => {
    const s = drawn('chance').state;
    const done = go(s, { t: 'rollFate', by: 0 }, 6, 6).state; // รอด
    assert.equal(done.doomDrawn, true);
    // ตา p1 ลงช่องไพ่อีกครั้ง ต่อให้ rng จะให้ออกอีกก็ไม่ออก
    done.current = 1;
    done.phase = { t: 'roll' };
    at(done, 1, 10); // → ช่อง 17 (Chest)
    const r = go(done, { t: 'roll', by: 1 }, 3, 4);
    assert.notEqual(r.state.phase.t, 'fate');
    const card = r.events.find((e) => e.t === 'card');
    assert.ok(card && card.t === 'card' && card.id !== DOOM_ID);
  });
  it('never fires with a plain rng whose int() is always 0', () => {
    const s = setup();
    at(s, 0, 0);
    const r = roll(s, 3, 4).state;
    assert.equal(r.doomDrawn, false);
    assert.notEqual(r.phase.t, 'fate');
  });
  it('turns up about once per 100 card draws', () => {
    let hits = 0;
    const N = 4000;
    for (let seed = 1; seed <= N; seed++) {
      const s = setup();
      at(s, 0, 0);
      const base = seededRng(seed);
      const rng: Rng = { die: dice(3, 4).die, int: base.int };
      const r = applyAction(s, { t: 'roll', by: 0 }, rng);
      if (r.ok && r.state.doomDrawn) hits++;
    }
    assert.ok(hits >= 15 && hits <= 75, `doom hit ${hits}/${N} (expect ~${N / DOOM_ODDS})`);
  });
});

describe('community chest birthday', () => {
  it('collects $10 from each player (less if they are short)', () => {
    const s = setup();
    cash(s, 2, 4);
    top(s, 'chest', cardId('chest', 'collectEach'));
    at(s, 0, 0);
    const r = roll(s, 1, 1).state; // doubles → square 2 (Community Chest)
    assert.equal(player(r, 0).cash, 1500 + 10 + 4);
    assert.equal(player(r, 1).cash, 1490);
    assert.equal(player(r, 2).cash, 0);
  });
});

// ---------- auction ----------
describe('auction', () => {
  const toAuction = () => {
    const s = roll(setup(), 1, 2).state; // Baltic
    return act(s, { t: 'auction', by: 0 }).state;
  };
  it('declining to buy leaves the square unowned and does not start an auction', () => {
    let s = roll(setup(), 1, 2).state;
    s = act(s, { t: 'decline', by: 0 }).state;
    assert.equal(s.props[3]!.owner, null);
    assert.deepEqual(s.phase, { t: 'end' });
    let d = roll(setup(), 3, 3).state;
    d = act(d, { t: 'decline', by: 0 }).state;
    assert.deepEqual(d.phase, { t: 'roll' });
  });
  it('starts with the player after the decliner and sells to the highest bidder', () => {
    let s = toAuction();
    assert.equal(s.phase.t, 'auction');
    assert.deepEqual(whoActs(s), [1]);
    s = act(s, { t: 'bid', by: 1, amount: 10 }).state;
    s = act(s, { t: 'bid', by: 2, amount: 25 }).state;
    s = act(s, { t: 'pass', by: 0 }).state;
    s = act(s, { t: 'pass', by: 1 }).state;
    assert.equal(s.props[3]!.owner, 2);
    assert.equal(player(s, 2).cash, 1475);
    assert.deepEqual(s.phase, { t: 'end' });
  });
  it('nobody bids: property stays with the bank', () => {
    let s = toAuction();
    for (const id of [1, 2, 0]) s = act(s, { t: 'pass', by: id }).state;
    assert.equal(s.props[3]!.owner, null);
    assert.deepEqual(s.phase, { t: 'end' });
  });
  it('a lone remaining bidder wins at their bid', () => {
    let s = toAuction();
    s = act(s, { t: 'pass', by: 1 }).state;
    s = act(s, { t: 'pass', by: 2 }).state;
    s = act(s, { t: 'bid', by: 0, amount: 1 }).state;
    assert.equal(s.props[3]!.owner, 0);
    assert.equal(player(s, 0).cash, 1499);
  });
  it('validates bids and turn order', () => {
    const s = toAuction();
    reject(s, { t: 'bid', by: 2, amount: 10 }, /Not your turn/);
    reject(s, { t: 'bid', by: 1, amount: 0 }, /above the current bid/);
    reject(s, { t: 'bid', by: 1, amount: 2000 }, /Not enough cash/);
    reject(s, { t: 'bid', by: 1, amount: 10.5 }, /whole number/);
    const b = act(s, { t: 'bid', by: 1, amount: 10 }).state;
    reject(b, { t: 'bid', by: 2, amount: 10 }, /above the current bid/);
  });
  it('after the auction a doubles roll continues the turn', () => {
    let s = roll(setup(), 3, 3).state;
    s = act(s, { t: 'auction', by: 0 }).state;
    for (const id of [1, 2, 0]) s = act(s, { t: 'pass', by: id }).state;
    assert.deepEqual(s.phase, { t: 'roll' });
    assert.equal(s.current, 0);
  });
  it('a player who forfeits mid-auction is removed and the auction goes on', () => {
    let s = toAuction();
    s = act(s, { t: 'bid', by: 1, amount: 10 }).state;
    s = act(s, { t: 'forfeit', by: 2 }).state;
    assert.equal(s.phase.t, 'auction');
    assert.deepEqual(whoActs(s), [0]);
    s = act(s, { t: 'pass', by: 0 }).state;
    assert.equal(s.props[3]!.owner, 1);
  });
});

// ---------- buildings & mortgage ----------
describe('buildings', () => {
  const brown = () => {
    const s = setup();
    own(s, 0, 1, 3);
    s.moved = true; // ลง Go พอดี: อัพเกรดช่องไหนของตัวเองก็ได้
    at(s, 0, 0);
    return s;
  };
  it('needs landing on the square or on Start', () => {
    const s = setup();
    own(s, 0, 1);
    reject(s, { t: 'build', by: 0, square: 1 }, /Land on this property/);
  });
  it('charges the house price, once per visit, with no even-building rule', () => {
    const s = act(brown(), { t: 'build', by: 0, square: 1 }).state;
    assert.equal(player(s, 0).cash, 1450);
    assert.equal(s.houseSupply, 31);
    reject(s, { t: 'build', by: 0, square: 3 }, /only once/);
    s.upgradeUsed = false;
    assert.equal(act(s, { t: 'build', by: 0, square: 1 }).state.props[1]!.houses, 2);
  });
  it('upgrading to a hotel returns four houses to the bank', () => {
    const s = brown();
    s.props[1]!.houses = 4;
    s.props[3]!.houses = 4;
    s.houseSupply = 24;
    const r = act(s, { t: 'build', by: 0, square: 1 }).state;
    assert.equal(r.props[1]!.houses, 5);
    assert.equal(r.hotelSupply, 11);
    assert.equal(r.houseSupply, 28);
    r.upgradeUsed = false;
    reject(r, { t: 'build', by: 0, square: 1 }, /hotel/);
  });
  it('the bank never runs out of houses or hotels', () => {
    const s = brown();
    s.houseSupply = 0;
    assert.equal(act(s, { t: 'build', by: 0, square: 1 }).state.props[1]!.houses, 1);
    s.props[1]!.houses = 4;
    s.props[3]!.houses = 4;
    s.hotelSupply = 0;
    assert.equal(act(s, { t: 'build', by: 0, square: 1 }).state.props[1]!.houses, 5);
  });
  it('cannot build on a mortgaged property or when cash is short', () => {
    const s = brown();
    s.props[1]!.mortgaged = true;
    reject(s, { t: 'build', by: 0, square: 1 }, /Unmortgage/);
    const t = brown();
    cash(t, 0, 10);
    reject(t, { t: 'build', by: 0, square: 1 }, /Not enough cash/);
  });
  it('railroads and utilities cannot be built on', () => {
    const s = setup();
    own(s, 0, 5, 15, 25, 35);
    reject(s, { t: 'build', by: 0, square: 5 }, /colored/);
  });
  it('selling a building gives the property up: refund, houses back to the bank, square unowned', () => {
    const s = brown();
    s.props[1]!.houses = 2;
    s.props[3]!.houses = 1;
    s.houseSupply = 29;
    const r = act(s, { t: 'sellHouse', by: 0, square: 1 });
    assert.equal(player(r.state, 0).cash, 1500 + 50 + 30); // บ้าน 2 หลัง ครึ่งราคา 25x2 + ครึ่งราคาช่อง 30
    assert.equal(r.state.props[1]!.owner, null);
    assert.equal(r.state.props[1]!.houses, 0);
    assert.equal(r.state.props[1]!.mortgaged, false);
    assert.equal(r.state.houseSupply, 31);
    assert.deepEqual(r.events.find((e) => e.t === 'sellHouse'), { t: 'sellHouse', player: 0, square: 1, level: 0, amount: 80 });
    reject(r.state, { t: 'sellHouse', by: 0, square: 1 }, /do not own/);
    reject(brown(), { t: 'sellHouse', by: 0, square: 1 }, /Nothing to sell/);
  });
  it('selling a hotel returns the hotel to the bank', () => {
    const s = brown();
    s.props[1]!.houses = 5;
    s.hotelSupply = 11;
    const r = act(s, { t: 'sellHouse', by: 0, square: 1 }).state;
    assert.equal(r.hotelSupply, 12);
    assert.equal(r.props[1]!.owner, null);
  });
});

describe('mortgage', () => {
  it('mortgage pays half price; unmortgage costs 110%', () => {
    let s = setup();
    own(s, 0, 1);
    s = act(s, { t: 'mortgage', by: 0, square: 1 }).state;
    assert.equal(player(s, 0).cash, 1530);
    assert.equal(unmortgageCost(1), 33);
    s = act(s, { t: 'unmortgage', by: 0, square: 1 }).state;
    assert.equal(player(s, 0).cash, 1497);
    assert.equal(s.props[1]!.mortgaged, false);
  });
  it('is refused while any property of the group has buildings', () => {
    const s = setup();
    own(s, 0, 1, 3);
    s.props[3]!.houses = 1;
    reject(s, { t: 'mortgage', by: 0, square: 1 }, /Sell every building/);
  });
  it('is refused for properties you do not own, and twice', () => {
    const s = setup();
    own(s, 1, 1);
    reject(s, { t: 'mortgage', by: 0, square: 1 }, /do not own/);
    reject(s, { t: 'mortgage', by: 0, square: 0 }, /cannot be owned/);
    own(s, 0, 3);
    s.props[3]!.mortgaged = true;
    reject(s, { t: 'mortgage', by: 0, square: 3 }, /Already/);
  });
});

// ---------- debt & bankruptcy ----------
describe('debt and bankruptcy', () => {
  const owing = () => {
    const s = setup();
    own(s, 1, 3);
    cash(s, 0, 3);
    return roll(s, 1, 2).state;
  };
  it('not enough cash → debt; raise money then pay', () => {
    let s = setup();
    own(s, 1, 3);
    own(s, 0, 1);
    cash(s, 0, 3);
    s = roll(s, 1, 2).state;
    assert.deepEqual(s.phase, { t: 'debt', creditor: 1, amount: 6, resume: { t: 'after' } });
    reject(s, { t: 'payDebt', by: 0 }, /Still not enough/);
    reject(s, { t: 'endTurn', by: 0 }, /Not allowed/);
    s = act(s, { t: 'mortgage', by: 0, square: 1 }).state;
    s = act(s, { t: 'payDebt', by: 0 }).state;
    assert.equal(player(s, 0).cash, 27);
    assert.equal(player(s, 1).cash, 1506);
    assert.deepEqual(s.phase, { t: 'end' });
  });
  it('bankrupt to a player hands over everything, buildings sold first', () => {
    let s = setup();
    own(s, 1, 3);
    own(s, 0, 6, 8, 9);
    s.props[6]!.houses = 1;
    s.props[8]!.houses = 1;
    s.props[9]!.houses = 1;
    s.houseSupply = 29;
    player(s, 0).jailCards = ['chest'];
    cash(s, 0, 3);
    s = roll(s, 1, 2).state;
    const events = act(s, { t: 'bankrupt', by: 0 });
    s = events.state;
    assert.equal(player(s, 0).bankrupt, true);
    assert.deepEqual(s.eliminated, [0]);
    assert.equal(s.props[6]!.owner, 1);
    assert.equal(s.props[6]!.houses, 0);
    assert.equal(s.houseSupply, 32);
    assert.equal(player(s, 1).cash, 1500 + 3 + 25 + 25 + 25 + 0);
    assert.deepEqual(player(s, 1).jailCards, ['chest']);
    assert.equal(s.current, 1);
    assert.deepEqual(s.phase, { t: 'roll' });
  });
  it('bankrupt to the bank returns properties unmortgaged', () => {
    let s = setup();
    own(s, 0, 6, 8);
    s.props[8]!.mortgaged = true;
    player(s, 0).jailCards = ['chance'];
    cash(s, 0, 1);
    s = act(s, { t: 'forfeit', by: 0 }).state;
    assert.equal(s.props[6]!.owner, null);
    assert.equal(s.props[8]!.owner, null);
    assert.equal(s.props[8]!.mortgaged, false);
    assert.ok(s.chance.includes(cardId('chance', 'jailCard')));
  });
  it('last player standing wins and the game is over', () => {
    let s = setup(2);
    own(s, 1, 3);
    cash(s, 0, 3);
    s = act(roll(s, 1, 2).state, { t: 'bankrupt', by: 0 }).state;
    assert.equal(s.phase.t, 'over');
    assert.equal(s.winner, 1);
    assert.deepEqual(whoActs(s), []);
    reject(s, { t: 'roll', by: 1 }, /Game is over/);
    assert.deepEqual(
      standings(s).sort((a, b) => a.playerId - b.playerId),
      [
        { playerId: 0, rank: 2 },
        { playerId: 1, rank: 1 },
      ],
    );
  });
  it('bankrupt is only for debt; forfeit works anytime', () => {
    reject(setup(), { t: 'bankrupt', by: 0 }, /Not allowed/);
    assert.equal(act(setup(), { t: 'forfeit', by: 2 }).state.players[2]!.bankrupt, true);
  });
  it('a debt owed to a bankrupt player falls to the bank', () => {
    let s = owing();
    s = act(s, { t: 'forfeit', by: 1 }).state;
    assert.equal(s.phase.t, 'debt');
    assert.equal((s.phase as { creditor: number | null }).creditor, null);
  });
  it('current player forfeiting passes the turn; others forfeiting do not', () => {
    const a = act(setup(), { t: 'forfeit', by: 1 }).state;
    assert.equal(a.current, 0);
    const b = act(setup(), { t: 'forfeit', by: 0 }).state;
    assert.equal(b.current, 1);
    assert.deepEqual(b.phase, { t: 'roll' });
  });
  it('standings: survivors by net worth, then eliminated in reverse order', () => {
    let s = setup(4);
    own(s, 1, 39); // p1 is the richest survivor
    s = act(s, { t: 'forfeit', by: 3 }).state;
    s = act(s, { t: 'forfeit', by: 0 }).state;
    const rank = Object.fromEntries(standings(s).map((x) => [x.playerId, x.rank]));
    assert.equal(rank[1], 1);
    assert.equal(rank[2], 2);
    assert.equal(rank[0], 3); // ตกรอบทีหลัง
    assert.equal(rank[3], 4);
  });
  it('equal net worth shares a rank', () => {
    const r = Object.fromEntries(standings(setup(3)).map((x) => [x.playerId, x.rank]));
    assert.deepEqual(r, { 0: 1, 1: 1, 2: 1 });
  });
  it('netWorth counts cash, property and buildings', () => {
    const s = setup();
    own(s, 0, 1);
    s.props[1]!.houses = 2;
    assert.equal(netWorth(s, 0), 1500 + 60 + 100);
  });
});

// ---------- trade ----------
describe('trade', () => {
  const side = (cash = 0, props: number[] = [], jailCards = 0) => ({ cash, props, jailCards });
  const traded = () => {
    const s = setup();
    own(s, 0, 1);
    own(s, 1, 6);
    return s;
  };
  it('swaps cash and properties once the other player accepts', () => {
    let s = act(traded(), { t: 'propose', by: 0, to: 1, give: side(100, [1]), get: side(0, [6]) }).state;
    assert.deepEqual(whoActs(s), [1]);
    s = act(s, { t: 'acceptTrade', by: 1 }).state;
    assert.equal(s.props[1]!.owner, 1);
    assert.equal(s.props[6]!.owner, 0);
    assert.equal(player(s, 0).cash, 1400);
    assert.equal(player(s, 1).cash, 1600);
    assert.equal(s.trade, null);
  });
  it('blocks every other action while a trade is pending', () => {
    const s = act(traded(), { t: 'propose', by: 0, to: 1, give: side(10), get: side() }).state;
    reject(s, { t: 'roll', by: 0 }, /pending trade/);
    reject(s, { t: 'acceptTrade', by: 0 }, /Only the other player/);
    reject(s, { t: 'cancelTrade', by: 1 }, /Only the proposer/);
  });
  it('can be rejected or cancelled', () => {
    const p = act(traded(), { t: 'propose', by: 0, to: 1, give: side(10), get: side() }).state;
    assert.equal(act(p, { t: 'rejectTrade', by: 1 }).state.trade, null);
    assert.equal(act(p, { t: 'cancelTrade', by: 0 }).state.trade, null);
  });
  it('only the current player proposes, and only valid offers', () => {
    const s = traded();
    reject(s, { t: 'propose', by: 1, to: 0, give: side(10), get: side() }, /Not your turn/);
    reject(s, { t: 'propose', by: 0, to: 0, give: side(10), get: side() }, /yourself/);
    reject(s, { t: 'propose', by: 0, to: 1, give: side(), get: side() }, /Empty/);
    reject(s, { t: 'propose', by: 0, to: 1, give: side(5000), get: side() }, /Not enough cash/);
    reject(s, { t: 'propose', by: 0, to: 1, give: side(0, [6]), get: side() }, /does not own/);
    reject(s, { t: 'propose', by: 0, to: 1, give: side(-5), get: side() }, /Invalid/);
  });
  it('a property keeps its buildings when traded', () => {
    const s = traded();
    own(s, 0, 3);
    s.props[3]!.houses = 2;
    s.houseSupply -= 2;
    let r = act(s, { t: 'propose', by: 0, to: 1, give: side(0, [3]), get: side() }).state;
    r = act(r, { t: 'acceptTrade', by: 1 }).state;
    assert.equal(r.props[3]!.owner, 1);
    assert.equal(r.props[3]!.houses, 2);
  });
  it('the receiver of a mortgaged property pays a 10% fee to the bank', () => {
    const s = traded();
    s.props[6]!.mortgaged = true;
    let r = act(s, { t: 'propose', by: 0, to: 1, give: side(), get: side(0, [6]) }).state;
    r = act(r, { t: 'acceptTrade', by: 1 }).state;
    assert.equal(r.props[6]!.mortgaged, true);
    assert.equal(player(r, 0).cash, 1495);
  });
  it('cannot accept when the fee is unaffordable', () => {
    const s = traded();
    s.props[6]!.mortgaged = true;
    cash(s, 0, 3);
    const r = act(s, { t: 'propose', by: 0, to: 1, give: side(), get: side(0, [6]) }).state;
    reject(r, { t: 'acceptTrade', by: 1 }, /afford the mortgage fee/);
  });
  it('trades Get Out of Jail Free cards', () => {
    const s = traded();
    player(s, 0).jailCards = ['chance'];
    let r = act(s, { t: 'propose', by: 0, to: 1, give: side(0, [], 1), get: side(50) }).state;
    r = act(r, { t: 'acceptTrade', by: 1 }).state;
    assert.deepEqual(player(r, 1).jailCards, ['chance']);
    assert.deepEqual(player(r, 0).jailCards, []);
    assert.equal(player(r, 0).cash, 1550);
  });
  it('is cancelled when a party goes bankrupt', () => {
    const s = act(traded(), { t: 'propose', by: 0, to: 1, give: side(10), get: side() }).state;
    const r = act(s, { t: 'forfeit', by: 1 }).state;
    assert.equal(r.trade, null);
  });
});

// ---------- fuzz: เล่นสุ่มด้วยบอทง่าย ๆ ตรวจ invariant ----------
describe('random play keeps the rules consistent', () => {
  function botAction(s: GameState, rng: Rng): Action {
    const by = whoActs(s)[0] as number;
    const p = s.players.find((x) => x.id === by)!;
    if (!s.trade && rng.int(4) === 0 && skillBlocker(s, by) === null) {
      const arg = DICE[p.dice!].arg;
      const targets = skillTargets(s, by);
      if (arg === 'value') return { t: 'useSkill', by, target: 1 + rng.int(6) };
      return arg === 'player' || arg === 'square' ? { t: 'useSkill', by, target: targets[rng.int(targets.length)]! } : { t: 'useSkill', by };
    }
    switch (s.phase.t) {
      case 'roll':
        if (p.inJail && p.cash > 300 && rng.int(2) === 0) return { t: 'payJail', by };
        return { t: 'roll', by };
      case 'fate':
        return { t: 'rollFate', by };
      case 'oracle':
        return { t: 'pickCard', by, index: rng.int(2) };
      case 'buy':
        return p.cash >= (SQUARES[s.phase.square]!.price as number) && rng.int(5) > 0 ? { t: 'buy', by } : { t: 'decline', by };
      case 'auction':
        return rng.int(4) === 0 && p.cash > s.phase.bid + 1 ? { t: 'bid', by, amount: s.phase.bid + 1 } : { t: 'pass', by };
      case 'rent':
        return { t: 'payRent', by };
      case 'rail': {
        const to = railTargets(s, by, s.phase.square);
        return rng.int(2) === 0 ? { t: 'ride', by, to: to[rng.int(to.length)]! } : { t: 'skipRail', by };
      }
      case 'debt': {
        const mortgageable = s.props.findIndex(
          (pr, i) => pr.owner === by && !pr.mortgaged && pr.houses === 0 && SQUARES[i]!.mortgage !== undefined && !groupHasHouses(s, i),
        );
        const sellable = s.props.findIndex((pr, i) => pr.owner === by && pr.houses > 0 && pr.houses === Math.max(...groupSquares(SQUARES[i]!.group!).map((g) => s.props[g]!.houses)));
        if (p.cash >= s.phase.amount) return { t: 'payDebt', by };
        if (sellable >= 0) return { t: 'sellHouse', by, square: sellable };
        if (mortgageable >= 0) return { t: 'mortgage', by, square: mortgageable };
        return { t: 'bankrupt', by };
      }
      default: {
        if (s.trade) return { t: 'rejectTrade', by };
        const buildable = s.props.findIndex((_, i) => buildBlocker(s, by, i) === null && p.cash > (SQUARES[i]!.houseCost as number) + 300);
        if (buildable >= 0 && s.houseSupply > 0 && s.hotelSupply > 0) return { t: 'build', by, square: buildable };
        return { t: 'endTurn', by };
      }
    }
  }
  const groupHasHouses = (s: GameState, i: number) => groupSquares(SQUARES[i]!.group!).some((g) => s.props[g]!.houses > 0);

  function invariants(s: GameState): void {
    let houses = 0;
    let hotels = 0;
    s.props.forEach((pr, i) => {
      if (pr.houses === 5) hotels++;
      else houses += pr.houses;
      if (pr.owner === null) assert.ok(!pr.mortgaged && pr.houses === 0, `unowned ${i} has state`);
      if (pr.owner !== null) assert.ok(!s.players.find((p) => p.id === pr.owner)!.bankrupt, `bankrupt owns ${i}`);
    });
    assert.equal(houses + s.houseSupply, 32, 'house supply');
    assert.equal(hotels + s.hotelSupply, 12, 'hotel supply');
    for (const p of s.players) {
      assert.ok(Number.isInteger(p.cash), 'integer cash');
      assert.ok(p.cash >= 0, `negative cash ${p.cash}`);
      assert.ok(p.pos >= 0 && p.pos < 40);
      if (p.bankrupt) assert.equal(p.cash, 0);
    }
    const heldJail = s.players.reduce((n, p) => n + p.jailCards.length, 0);
    assert.equal(s.chance.length + s.chest.length + heldJail, CHANCE.length + CHEST.length, 'cards conserved');
  }

  it('plays 40 random games without errors or broken invariants', () => {
    let finished = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const rng = seededRng(seed);
      const ids = Array.from({ length: 2 + (seed % 5) }, (_, i) => i);
      let s = createGame(
        ids,
        rng,
        Object.fromEntries(ids.map((id) => [id, DICE_IDS[(seed + id * 5) % DICE_IDS.length]!])),
      );
      for (let step = 0; step < 4000 && s.phase.t !== 'over'; step++) {
        const a = botAction(s, rng);
        const r = applyAction(s, a, rng);
        assert.ok(r.ok, `seed ${seed} step ${step}: ${JSON.stringify(a)} → ${r.ok ? '' : r.error}`);
        s = r.state;
        invariants(s);
      }
      if (s.phase.t === 'over') {
        finished++;
        assert.equal(s.players.filter((p) => !p.bankrupt).length, 1);
        assert.equal(standings(s).find((x) => x.playerId === s.winner)!.rank, 1);
      }
      assert.equal(standings(s).length, s.players.length);
    }
    assert.ok(finished >= 5, `only ${finished}/40 games finished`);
  });
});


// ---------- round events ----------
/** rng ที่กำหนดผล int() ตามคิว (die ว่าง = error ถ้าถูกเรียก) */
function ints(...v: number[]): Rng {
  const q = [...v];
  return { die: () => 1, int: () => q.shift() ?? 0 };
}
/** ให้ทุกคนจบตาทันที (ไม่ทอย) จนครบรอบที่ต้องการ แล้วคืน state + events ทั้งหมด */
function endRounds(s: GameState, rng: Rng, until: number): { state: GameState; events: GameEvent[] } {
  const events: GameEvent[] = [];
  let guard = 0;
  while (s.round < until && guard++ < 200) {
    s.phase = { t: 'end' };
    const r = applyAction(s, { t: 'endTurn', by: s.current }, rng);
    if (!r.ok) throw new Error(r.error);
    s = r.state;
    events.push(...r.events);
  }
  return { state: s, events };
}

describe('rounds and round events', () => {
  it('starts at round 1 with no event, and counts a round each time play wraps past the first seat', () => {
    const s = setup(3);
    assert.equal(s.round, 1);
    assert.equal(s.event, null);
    const r = endRounds(s, ints(), 2);
    assert.equal(r.state.round, 2);
    assert.equal(r.events.filter((e) => e.t === 'round').length, 1);
    assert.deepEqual(
      r.events.find((e) => e.t === 'round'),
      { t: 'round', n: 2 },
    );
  });
  it('bankrupt seats do not stop the round counter', () => {
    const s = setup(3);
    s.players[0]!.bankrupt = true;
    s.current = 1;
    const r = endRounds(s, ints(), 3);
    assert.equal(r.state.round, 3);
  });
  it('no event before the first event round; one is drawn on it', () => {
    const s = setup(3);
    const early = endRounds(s, ints(), EVENT_FIRST_ROUND - 1);
    assert.equal(early.state.event, null);
    const r = endRounds(early.state, ints(0), EVENT_FIRST_ROUND); // 0 = festival
    assert.deepEqual(r.state.event, { id: 'festival', until: EVENT_FIRST_ROUND + EVENT_LASTS - 1 });
    // 'roundEvent' อยู่ระหว่าง 'round' กับ 'turn'
    const kinds = r.events.map((e) => e.t);
    const i = kinds.lastIndexOf('round');
    assert.equal(kinds[i + 1], 'roundEvent');
    assert.equal(kinds[i + 2], 'turn');
  });
  it('an event ends after its rounds and the next one comes EVENT_EVERY rounds after the first', () => {
    let s = endRounds(setup(3), ints(0), EVENT_FIRST_ROUND).state; // festival
    const ended = endRounds(s, ints(), EVENT_FIRST_ROUND + EVENT_LASTS);
    assert.equal(ended.state.event, null);
    assert.ok(ended.events.some((e) => e.t === 'roundEventEnd' && e.id === 'festival'));
    s = endRounds(ended.state, ints(1), EVENT_FIRST_ROUND + EVENT_EVERY).state; // boom
    assert.equal(s.event?.id, 'boom');
  });
  it('festival doubles the Go salary', () => {
    const s = setup(3);
    s.event = { id: 'festival', until: 9 };
    at(s, 0, 38);
    const r = roll(s, 2, 2);
    assert.ok(r.events.some((e) => e.t === 'passGo' && e.amount === GO_SALARY * 2));
  });
  it('boom raises rent by 50%', () => {
    const s = setup(3);
    own(s, 1, 3);
    const base = rentFor(s, 3);
    s.event = { id: 'boom', until: 9 };
    assert.equal(rentFor(s, 3), Math.round(base * 1.5));
  });
  it('drought waives rent for one colour set only', () => {
    const s = setup(3);
    own(s, 1, 1, 3, 6);
    s.event = { id: 'drought', until: 9, group: 'brown' };
    assert.equal(rentFor(s, 3), 0);
    assert.ok(rentFor(s, 6) > 0);
    assert.equal(player(roll(s, 1, 2).state, 0).cash, 1500); // ลงช่องสีน้ำตาลของคนอื่น: ไม่เสียค่าเช่า
  });
  it('drought on one set (dark blue) still charges rent on another set (green)', () => {
    const s = setup(3);
    own(s, 1, 31); // Pacific Avenue (เขียว)
    s.event = { id: 'drought', until: 9, group: 'darkblue' };
    at(s, 0, 29);
    const r = rollRaw(s, 1, 1).state; // rollRaw: ไม่จ่ายค่าเช่าให้อัตโนมัติ
    assert.equal(r.phase.t, 'rent');
    const paid = act(r, { t: 'payRent', by: 0 }).state;
    assert.ok(player(paid, 0).cash < 1500);
    assert.equal(player(paid, 1).cash, 1500 + (1500 - player(paid, 0).cash));
  });
  it('drought picks a colour set', () => {
    const d = endRounds(setup(3), ints(2, 5), EVENT_FIRST_ROUND).state; // 2 = drought, group index 5 = yellow
    assert.deepEqual(d.event, { id: 'drought', until: EVENT_FIRST_ROUND + EVENT_LASTS - 1, group: 'yellow' });
  });
  it('bandits take from the richest cash, once, and never push anyone into debt', () => {
    const s = setup(3);
    cash(s, 1, 2000);
    cash(s, 2, 30);
    const r = endRounds(s, ints(3), EVENT_FIRST_ROUND);
    assert.equal(player(r.state, 1).cash, 2000 - BANDIT_LOSS);
    assert.equal(r.state.event?.until, EVENT_FIRST_ROUND); // ครั้งเดียว หมดในรอบถัดไป
    assert.equal(r.events.filter((e) => e.t === 'pay' && e.reason === 'event').length, 1);
    // คนที่รวยสุดแต่มีไม่ถึง 100 ก็โดนแค่เท่าที่มี
    const poor = setup(3);
    poor.players.forEach((p) => (p.cash = 40));
    cash(poor, 2, 60);
    const r2 = endRounds(poor, ints(3), EVENT_FIRST_ROUND);
    assert.equal(player(r2.state, 2).cash, 0);
    assert.notEqual(r2.state.phase.t, 'debt');
  });
  it('a tie for richest is broken by seat order', () => {
    const r = endRounds(setup(3), ints(3), EVENT_FIRST_ROUND);
    assert.equal(player(r.state, 0).cash, 1500 - BANDIT_LOSS);
  });
});

// ---------- dice: passive abilities ----------
const give = (s: GameState, id: number, dice: DiceId) => void (player(s, id).dice = dice);

describe('dice: passive abilities', () => {
  it('createGame assigns the chosen dice, or none by default', () => {
    const none = createGame([0, 1], seededRng(1));
    assert.ok(none.players.every((p) => p.dice === null && p.cooldown === 0 && !p.frozen));
    const g = createGame([0, 1], seededRng(1), { 0: 'golden', 1: 'swap' });
    assert.equal(g.players.find((p) => p.id === 0)!.dice, 'golden');
    assert.equal(g.players.find((p) => p.id === 1)!.dice, 'swap');
  });
  it('the 15 dice are all defined, 7 passive and 8 active', () => {
    assert.equal(DICE_IDS.length, 15);
    assert.equal(new Set(DICE_IDS).size, 15);
    assert.equal(DICE_IDS.filter((d) => DICE[d].kind === 'passive').length, 7);
    for (const d of DICE_IDS) if (DICE[d].kind === 'active') assert.ok(DICE[d].cooldown > 0 && DICE[d].phases.length > 0, d);
  });
  it('golden adds a bonus to the Go salary (and festival only doubles the base)', () => {
    const s = setup(3);
    give(s, 0, 'golden');
    at(s, 0, 38);
    assert.equal(player(roll(s, 1, 2).state, 0).cash, 1500 + GO_SALARY + GOLDEN_BONUS); // ช่อง 1 (ที่ว่าง) ไม่ใช่ช่องไพ่
    const f = setup(3);
    give(f, 0, 'golden');
    f.event = { id: 'festival', until: 9 };
    at(f, 0, 38);
    assert.equal(player(roll(f, 1, 2).state, 0).cash, 1500 + GO_SALARY * 2 + GOLDEN_BONUS);
  });
  it('insurance pays 25% less rent (after tycoon), with a perk event for the saving', () => {
    const s = setup(3);
    own(s, 1, 8);
    s.props[8]!.houses = 3;
    give(s, 0, 'insurance');
    give(s, 1, 'tycoon');
    at(s, 0, 1);
    const full = rentFor(s, 8);
    const r = rollRaw(s, 3, 4);
    const ph = r.state.phase;
    assert.equal(ph.t, 'rent');
    const paid = Math.round(full * INSURANCE_RENT);
    assert.equal(ph.t === 'rent' && ph.amount, paid);
    assert.ok(r.events.some((e) => e.t === 'perk' && e.dice === 'insurance' && e.amount === full - paid));
    const other = setup(3);
    own(other, 1, 8);
    give(other, 1, 'insurance');
    at(other, 0, 1);
    const p2 = rollRaw(other, 3, 4).state.phase;
    assert.equal(p2.t === 'rent' && p2.amount, rentFor(other, 8), 'only the payer is insured');
  });
  it('merchant buys unowned squares 15% cheaper, auctions are not discounted', () => {
    const s = setup(3);
    give(s, 0, 'merchant');
    assert.equal(buyPrice(s, 0, 3), 50); // 60 * 0.85 = 51 → 50
    assert.equal(buyPrice(s, 1, 3), 60);
    const r = rollRaw(s, 1, 2).state; // ลงช่อง 3
    const bought = act(r, { t: 'buy', by: 0 });
    assert.equal(player(bought.state, 0).cash, 1500 - 50);
    assert.ok(bought.events.some((e) => e.t === 'buy' && e.price === 50));
    const poor = rollRaw(s, 1, 2).state;
    cash(poor, 0, 49);
    reject(poor, { t: 'buy', by: 0 }, /Not enough cash/);
    cash(poor, 0, 50);
    assert.equal(act(poor, { t: 'buy', by: 0 }).state.props[3]!.owner, 0);
  });
  it('builder pays 25% less per house', () => {
    const s = setup(3);
    give(s, 0, 'builder');
    own(s, 0, 1, 3);
    s.phase = { t: 'end' };
    s.moved = true;
    at(s, 0, 1);
    assert.equal(buildCost(s, 0, 1), 40); // 50 * 0.75 = 37.5 → 40
    assert.equal(buildCost(s, 1, 1), 50);
    const r = act(s, { t: 'build', by: 0, square: 1 });
    assert.equal(player(r.state, 0).cash, 1500 - 40);
    cash(s, 0, 39);
    assert.equal(buildBlocker(s, 0, 1), 'cash');
    cash(s, 0, 40);
    assert.equal(buildBlocker(s, 0, 1), null);
  });
  it('key pays no jail fine, neither voluntarily nor on the forced third turn', () => {
    const s = setup(3);
    give(s, 0, 'key');
    player(s, 0).inJail = true;
    assert.equal(jailFine(s, 0), 0);
    const r = act(s, { t: 'payJail', by: 0 }, 2, 3);
    assert.equal(player(r.state, 0).cash, 1500);
    assert.ok(!r.events.some((e) => e.t === 'pay' && e.reason === 'fine'));
    const forced = setup(3);
    give(forced, 0, 'key');
    player(forced, 0).inJail = true;
    player(forced, 0).jailTurns = 2;
    cash(forced, 0, 0);
    const f = rollRaw(forced, 2, 3);
    assert.equal(f.state.phase.t === 'debt', false, 'free fine never becomes a debt');
    assert.equal(player(f.state, 0).inJail, false);
  });
  it('tycoon collects 20% more rent (stacking with boom)', () => {
    const s = setup(3);
    own(s, 1, 3);
    const base = rentFor(s, 3);
    give(s, 1, 'tycoon');
    assert.equal(rentFor(s, 3), Math.round(base * 1.2));
    s.event = { id: 'boom', until: 9 };
    assert.equal(rentFor(s, 3), Math.round(Math.round(base * 1.5) * 1.2));
    assert.equal(rentFor({ ...s, event: null }, 3) > base, true);
  });
  it('oracle sees the top two cards and picks one; the other goes to the bottom', () => {
    const s = setup(3);
    give(s, 0, 'oracle');
    const collect = cardId('chance', 'collect', (e) => e.amount === 150);
    const jail = cardId('chance', 'jail');
    top(s, 'chance', collect);
    top(s, 'chance', jail); // [jail, collect, ...]
    at(s, 0, 2); // 2 + 5 = ช่อง 7 (Chance)
    const r = rollRaw(s, 2, 3);
    assert.deepEqual(r.state.phase, { t: 'oracle', deck: 'chance', cards: [jail, collect] });
    assert.equal(r.state.chance[0], jail, 'deck untouched until the pick');
    reject(r.state, { t: 'pickCard', by: 0, index: 2 }, /Pick one/);
    reject(r.state, { t: 'pickCard', by: 1, index: 0 }, /turn/i);
    reject(r.state, { t: 'roll', by: 0 }, /.+/);
    const p = act(r.state, { t: 'pickCard', by: 0, index: 1 });
    assert.equal(player(p.state, 0).cash, 1650);
    assert.equal(player(p.state, 0).inJail, false);
    assert.ok(p.events.some((e) => e.t === 'card' && e.id === collect));
    assert.deepEqual(p.state.chance.slice(-2), [jail, collect]);
    assert.equal(p.state.chance.length, 20);
    assert.equal(p.state.phase.t, 'end');
  });
  it('oracle keeping the jail card removes it from the deck; no pick for other players', () => {
    const s = setup(3);
    give(s, 0, 'oracle');
    const jc = cardId('chest', 'jailCard');
    top(s, 'chest', jc);
    at(s, 0, 0); // 0 + 2 = ช่อง 2 (Chest)
    const r = rollRaw(s, 1, 1);
    assert.equal(r.state.phase.t, 'oracle');
    const p = act(r.state, { t: 'pickCard', by: 0, index: 0 });
    assert.deepEqual(player(p.state, 0).jailCards, ['chest']);
    assert.equal(p.state.chest.length, 19);
    assert.equal(p.state.chest.includes(jc), false);
    const plain = setup(3);
    at(plain, 0, 0);
    assert.notEqual(rollRaw(plain, 1, 1).state.phase.t, 'oracle');
  });
});

// ---------- dice: active abilities ----------
describe('dice: active abilities', () => {
  it('only active dice can be used, and only on your own turn', () => {
    const s = setup(4);
    reject(s, { t: 'useSkill', by: 0 }, /no active ability/);
    give(s, 0, 'golden');
    reject(s, { t: 'useSkill', by: 0 }, /no active ability/);
    give(s, 1, 'twin');
    reject(s, { t: 'useSkill', by: 1 }, /Not your turn/);
  });
  it("the cooldown counts the owner's own turns", () => {
    let s = setup(3);
    give(s, 0, 'twin');
    player(s, 0).cooldown = 2;
    assert.equal(skillBlocker(s, 0), 'Ability is recharging');
    const ownerTurn = () => {
      do {
        s.phase = { t: 'end' };
        s = act(s, { t: 'endTurn', by: s.current }).state;
      } while (s.current !== 0);
    };
    ownerTurn();
    assert.equal(player(s, 0).cooldown, 1);
    ownerTurn();
    assert.equal(player(s, 0).cooldown, 0);
    assert.equal(skillBlocker(s, 0), null);
  });
  it('twin rolls doubles, so you roll again', () => {
    const s = setup(3);
    give(s, 0, 'twin');
    own(s, 0, 6); // 3+3 = 6: ลงช่องของตัวเอง ไม่ติด phase buy
    const r = act(s, { t: 'useSkill', by: 0 }, 3);
    assert.deepEqual(r.state.lastRoll, [3, 3]);
    assert.equal(player(r.state, 0).cooldown, DICE.twin.cooldown);
    assert.equal(r.state.rollAgain, true);
    assert.deepEqual(r.state.phase, { t: 'roll' });
    assert.ok(r.events.some((e) => e.t === 'skill' && e.dice === 'twin'));
    assert.deepEqual(r.events.find((e) => e.t === 'roll'), { t: 'roll', player: 0, dice: [3, 3] });
  });
  it('twin can only be used before rolling', () => {
    const s = setup(3);
    give(s, 0, 'twin');
    s.phase = { t: 'end' };
    reject(s, { t: 'useSkill', by: 0 }, /Not allowed now/);
  });
  it('loaded fixes one die and rolls the other', () => {
    const s = setup(3);
    give(s, 0, 'loaded');
    own(s, 0, 6);
    const r = act(s, { t: 'useSkill', by: 0, target: 4 }, 2); // ลูกที่สอง = 2 → รวม 6
    assert.deepEqual(r.state.lastRoll, [4, 2]);
    assert.equal(player(r.state, 0).pos, 6);
    assert.equal(player(r.state, 0).cooldown, DICE.loaded.cooldown);
  });
  it('loaded needs a number from 1 to 6', () => {
    const s = setup(3);
    give(s, 0, 'loaded');
    reject(s, { t: 'useSkill', by: 0 }, /1 to 6/, 1, 1);
    reject(s, { t: 'useSkill', by: 0, target: 0 }, /1 to 6/, 1, 1);
    reject(s, { t: 'useSkill', by: 0, target: 7 }, /1 to 6/, 1, 1);
    assert.equal(player(s, 0).cooldown, 0, 'a rejected action changes nothing');
  });
  it('shield cancels the rent that is due, then recharges', () => {
    const s = setup(4);
    give(s, 0, 'shield');
    own(s, 1, 3);
    const rolled = rollRaw(s, 1, 2).state;
    assert.equal(rolled.phase.t, 'rent');
    const r = act(rolled, { t: 'useSkill', by: 0 });
    assert.equal(player(r.state, 0).cash, 1500);
    assert.equal(player(r.state, 1).cash, 1500);
    assert.equal(r.state.phase.t, 'end');
    assert.equal(player(r.state, 0).cooldown, DICE.shield.cooldown);
    assert.deepEqual(r.events[0], { t: 'skill', player: 0, dice: 'shield', target: 1 });
    reject({ ...rolled, players: r.state.players }, { t: 'useSkill', by: 0 }, /recharging/);
  });
  it('shield only works while rent is due', () => {
    const s = setup(4);
    give(s, 0, 'shield');
    reject(s, { t: 'useSkill', by: 0 }, /Not allowed now/);
  });
  it('thief takes up to the steal amount in cash', () => {
    let s = setup(4);
    give(s, 3, 'thief');
    s.current = 3;
    s = act(s, { t: 'useSkill', by: 3, target: 0 }).state;
    assert.equal(player(s, 0).cash, 1500 - THIEF_AMOUNT);
    assert.equal(player(s, 3).cash, 1500 + THIEF_AMOUNT);
    const poor = setup(4);
    give(poor, 3, 'thief');
    poor.current = 3;
    cash(poor, 1, 30);
    cash(poor, 0, 0);
    cash(poor, 2, 0);
    const r = act(poor, { t: 'useSkill', by: 3, target: 1 });
    assert.equal(player(r.state, 1).cash, 0);
    assert.equal(player(r.state, 3).cash, 1530);
    assert.ok(r.events.some((e) => e.t === 'pay' && e.reason === 'skill' && e.amount === 30));
  });
  it('thief needs a target with cash', () => {
    const s = setup(4);
    give(s, 3, 'thief');
    s.current = 3;
    s.players.forEach((p) => p.id !== 3 && (p.cash = 0));
    assert.equal(skillBlocker(s, 3), 'No valid target');
    reject(s, { t: 'useSkill', by: 3, target: 0 }, /No valid target/);
  });
  it('frost makes the target skip their next turn, once', () => {
    let s = setup(4);
    give(s, 2, 'frost');
    s.current = 2;
    s = act(s, { t: 'useSkill', by: 2, target: 3 }).state;
    assert.ok(player(s, 3).frozen);
    s.phase = { t: 'end' };
    const r = act(s, { t: 'endTurn', by: 2 });
    assert.equal(r.state.current, 0, 'seat 3 is skipped');
    assert.ok(r.events.some((e) => e.t === 'skip' && e.player === 3));
    assert.ok(!player(r.state, 3).frozen);
  });
  it('frost needs a valid target, never yourself, never a bankrupt or already frozen player', () => {
    const s = setup(4);
    give(s, 2, 'frost');
    s.current = 2;
    reject(s, { t: 'useSkill', by: 2 }, /target/i);
    reject(s, { t: 'useSkill', by: 2, target: 2 }, /target/i);
    player(s, 1).bankrupt = true;
    reject(s, { t: 'useSkill', by: 2, target: 1 }, /target/i);
    player(s, 3).frozen = true;
    assert.deepEqual(skillTargets(s, 2), [0]);
  });
  it('the turn loop still finds a player when the others are frozen', () => {
    const s = setup(2);
    player(s, 1).frozen = true;
    s.phase = { t: 'end' };
    const r = act(s, { t: 'endTurn', by: 0 });
    assert.equal(r.state.current, 0, 'only seat 0 can play');
    assert.equal(r.state.round, 2);
  });
  it('swap trades places with a rival instead of rolling, and you land on the new square', () => {
    const s = setup(3);
    give(s, 0, 'swap');
    at(s, 0, 4);
    at(s, 1, 6); // Oriental: ว่าง → เราซื้อได้
    const r = act(s, { t: 'useSkill', by: 0, target: 1 });
    assert.equal(player(r.state, 0).pos, 6);
    assert.equal(player(r.state, 1).pos, 4);
    assert.deepEqual(r.state.phase, { t: 'buy', square: 6 });
    assert.ok(r.events.some((e) => e.t === 'swap' && e.a === 0 && e.b === 1 && e.posA === 6 && e.posB === 4));
    assert.equal(player(r.state, 0).cooldown, DICE.swap.cooldown);
    assert.equal(r.state.moved, true);
  });
  it('swap pays no Go salary and cannot be used in jail, on the same square, or on a jailed rival', () => {
    const s = setup(3);
    give(s, 0, 'swap');
    at(s, 0, 30);
    at(s, 1, 1);
    at(s, 2, 30);
    const r = act(s, { t: 'useSkill', by: 0, target: 1 });
    assert.equal(player(r.state, 0).cash, 1500, 'no salary for going backwards or forwards by swap');
    assert.deepEqual(skillTargets(s, 0), [1], 'same square excluded');
    player(s, 1).inJail = true;
    assert.deepEqual(skillTargets(s, 0), []);
    assert.equal(skillBlocker(s, 0), 'No valid target');
    const j = setup(3);
    give(j, 0, 'swap');
    player(j, 0).inJail = true;
    assert.equal(skillBlocker(j, 0), 'No valid target');
  });
  it('swap onto an owned utility charges the fixed rent', () => {
    const s = setup(3);
    give(s, 0, 'swap');
    own(s, 1, 12);
    at(s, 0, 4);
    at(s, 1, 12);
    const r = act(s, { t: 'useSkill', by: 0, target: 1 });
    assert.deepEqual(r.state.phase, { t: 'rent', square: 12, owner: 1, amount: 28 });
  });
  it('abilities are blocked while a trade is pending, in debt and after game over', () => {
    const s = setup(4);
    give(s, 3, 'thief');
    s.current = 3;
    s.trade = { from: 3, to: 0, give: side(10), get: side() };
    assert.notEqual(skillBlocker(s, 3), null);
    s.trade = null;
    s.phase = { t: 'debt', creditor: null, amount: 9999, resume: { t: 'after' } };
    assert.notEqual(skillBlocker(s, 3), null);
    s.phase = { t: 'over' };
    assert.notEqual(skillBlocker(s, 3), null);
  });
});

/** จบตาไปเรื่อย ๆ จนถึงตาของ id */
function untilTurnOf(s: GameState, id: number): GameState {
  do {
    s.phase = { t: 'end' };
    s = act(s, { t: 'endTurn', by: s.current }).state;
  } while (s.current !== id);
  return s;
}

// ---------- dice: blockade ----------
describe('blockade die', () => {
  it('blockade targets only unmortgaged squares owned by live rivals', () => {
    const s = setup(3);
    give(s, 0, 'blockade');
    own(s, 1, 1, 3);
    own(s, 0, 6);
    s.props[3]!.mortgaged = true;
    assert.deepEqual(skillTargets(s, 0), [1]);
    own(s, 2, 8);
    player(s, 2).bankrupt = true;
    assert.deepEqual(skillTargets(s, 0), [1], 'a bankrupt rival does not count');
  });
  it("blockade zeroes rent for two rounds: until the caster's second turn after using it", () => {
    let s = setup(3);
    give(s, 0, 'blockade');
    own(s, 1, 1);
    const before = rentFor(s, 1);
    assert.ok(before > 0);
    const r = act(s, { t: 'useSkill', by: 0, target: 1 });
    s = r.state;
    assert.deepEqual(s.blockade, { square: 1, owner: 0, left: BLOCKADE_ROUNDS });
    assert.equal(player(s, 0).cooldown, DICE.blockade.cooldown);
    assert.deepEqual(r.events, [{ t: 'skill', player: 0, dice: 'blockade', target: 1 }]);
    assert.equal(s.phase.t, 'roll', 'the caster still rolls');
    assert.equal(rentFor(s, 1), 0);
    s = untilTurnOf(s, 2);
    at(s, 2, 39);
    const landed = rollRaw(s, 1, 1).state; // 39 + 2 → ช่อง 1
    assert.equal(player(landed, 2).pos, 1);
    assert.notEqual(landed.phase.t, 'rent');
    assert.equal(player(landed, 1).cash, 1500);
    s = untilTurnOf(landed, 0);
    assert.deepEqual(s.blockade, { square: 1, owner: 0, left: 1 }, 'still shut after one round');
    assert.equal(rentFor(s, 1), 0);
    s = untilTurnOf(s, 0);
    assert.equal(s.blockade, null);
    assert.equal(rentFor(s, 1), before);
  });
  it('blockade is rejected in the rent phase and on own or empty squares', () => {
    const s = setup(3);
    give(s, 0, 'blockade');
    own(s, 1, 3);
    own(s, 0, 6);
    reject(s, { t: 'useSkill', by: 0, target: 6 }, /valid target/);
    reject(s, { t: 'useSkill', by: 0, target: 8 }, /valid target/);
    reject(s, { t: 'useSkill', by: 0 }, /valid target/);
    const rent = rollRaw(s, 1, 2).state;
    assert.equal(rent.phase.t, 'rent');
    reject(rent, { t: 'useSkill', by: 0, target: 3 }, /Not allowed now/);
  });
  it('blockade needs a rival square to target', () => {
    const s = setup(3);
    give(s, 0, 'blockade');
    assert.equal(skillBlocker(s, 0), 'No valid target');
  });
  it('blockade ends when its owner goes out', () => {
    const s = setup(3);
    give(s, 0, 'blockade');
    own(s, 1, 1);
    const b = act(s, { t: 'useSkill', by: 0, target: 1 }).state;
    const r = act(b, { t: 'forfeit', by: 0 }).state;
    assert.equal(r.blockade, null);
    assert.ok(rentFor(r, 1) > 0);
  });
});

// ---------- dice: trap ----------
describe('trap die', () => {
  /** p0 ถือกับดักและวางที่ช่อง sq แล้ว ส่งตาไปให้ p1 */
  function trapped(sq: number): GameState {
    const s = setup(3);
    give(s, 0, 'trap');
    const placed = act(s, { t: 'useSkill', by: 0, target: sq });
    assert.deepEqual(placed.state.trap, { square: sq, owner: 0 });
    assert.deepEqual(placed.events, [{ t: 'skill', player: 0, dice: 'trap', target: sq }]);
    assert.equal(player(placed.state, 0).cooldown, DICE.trap.cooldown);
    return untilTurnOf(placed.state, 1);
  }
  it('trap can be set anywhere except the four corners', () => {
    const s = setup(3);
    give(s, 0, 'trap');
    const targets = skillTargets(s, 0);
    assert.equal(targets.length, 36);
    for (const bad of [0, 10, 20, 30]) {
      assert.ok(!targets.includes(bad));
      reject(s, { t: 'useSkill', by: 0, target: bad }, /valid target/);
    }
  });
  it('a set trap cannot move before the full cooldown ends', () => {
    const s = trapped(7);
    player(s, 0).cooldown = 1;
    s.current = 0;
    s.phase = { t: 'roll' };
    reject(s, { t: 'useSkill', by: 0, target: 8 }, /recharging/);
  });
  it('after the cooldown a set trap moves (still one trap) with a short cooldown', () => {
    const s = trapped(7);
    player(s, 0).cooldown = 0;
    s.current = 0;
    s.phase = { t: 'roll' };
    assert.ok(!skillTargets(s, 0).includes(7), 'cannot move onto the same square');
    const r = act(s, { t: 'useSkill', by: 0, target: 8 });
    assert.deepEqual(r.state.trap, { square: 8, owner: 0 });
    assert.equal(player(r.state, 0).cooldown, TRAP_MOVE_COOLDOWN);
    assert.deepEqual(eventsFor(1, r.events), []);
  });
  it('a rival landing on the trap pays 150 to the owner and the trap is gone', () => {
    const s = trapped(7); // Chance: ไม่ต้องซื้อ/จ่ายค่าเช่า
    at(s, 1, 4);
    top(s, 'chance', cardId('chance', 'collect'));
    const r = rollRaw(s, 1, 2);
    assert.equal(r.state.trap, null);
    assert.equal(player(r.state, 1).cash, 1500 - TRAP_AMOUNT + (cardOf('chance', cardId('chance', 'collect')).effect as { amount: number }).amount);
    assert.equal(player(r.state, 0).cash, 1500 + TRAP_AMOUNT);
    const k = r.events.findIndex((e) => e.t === 'trap');
    assert.deepEqual(r.events[k], { t: 'trap', player: 1, owner: 0, square: 7, amount: TRAP_AMOUNT });
    assert.deepEqual(r.events[k + 1], { t: 'pay', from: 1, to: 0, amount: TRAP_AMOUNT, reason: 'trap' });
  });
  it('passing over the trap does not trigger it', () => {
    const s = trapped(7);
    at(s, 1, 4);
    own(s, 1, 9);
    const r = rollRaw(s, 2, 3); // 4 → 9 ผ่านช่อง 7
    assert.deepEqual(r.state.trap, { square: 7, owner: 0 });
    assert.equal(player(r.state, 1).cash, 1500);
  });
  it('the owner landing on the trap does not trigger it', () => {
    let s = setup(3);
    give(s, 0, 'trap');
    own(s, 0, 6);
    s = act(s, { t: 'useSkill', by: 0, target: 6 }).state;
    const r = rollRaw(s, 2, 4);
    assert.equal(player(r.state, 0).pos, 6);
    assert.deepEqual(r.state.trap, { square: 6, owner: 0 });
    assert.ok(!r.events.some((e) => e.t === 'trap'));
  });
  it('trap takes only the cash the victim has', () => {
    const s = trapped(7);
    at(s, 1, 4);
    cash(s, 1, 40);
    top(s, 'chance', cardId('chance', 'collect'));
    const r = rollRaw(s, 1, 2);
    assert.notEqual(r.state.phase.t, 'debt');
    assert.equal(player(r.state, 0).cash, 1540);
    assert.ok(r.events.some((e) => e.t === 'trap' && e.amount === 40));
  });
  it('trap then buy on an empty square', () => {
    const s = trapped(6);
    at(s, 1, 4);
    const r = rollRaw(s, 1, 1);
    assert.deepEqual(r.state.phase, { t: 'buy', square: 6 });
    assert.equal(player(r.state, 1).cash, 1500 - TRAP_AMOUNT);
    assert.equal(r.state.trap, null);
  });
  it('trap is removed when its owner goes bankrupt', () => {
    const s = trapped(7);
    const r = act(s, { t: 'forfeit', by: 0 }).state;
    assert.equal(r.trap, null);
  });
});
