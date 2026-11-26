// Rules engine ของ Monopoly: pure function (state, action, rng) → state ใหม่ + events
// ห้าม import three / DOM / node. server เป็นคนเรียกและตัดสินทุกอย่าง

import { BOARD_SIZE, GO_TO_JAIL_POS, JAIL_POS, RAILROADS, SQUARES, UTILITIES, groupSquares, isOwnable, square } from './board.ts';
import { CHANCE, CHEST, DOOM, DOOM_ID, DOOM_ODDS, cardOf, deckCards } from './cards.ts';
import { BLOCKADE_ROUNDS, BUILDER_DISCOUNT, DICE, GOLDEN_BONUS, HIDDEN_COOLDOWN, INSURANCE_RENT, MERCHANT_DISCOUNT, THIEF_AMOUNT, TRAP_AMOUNT, TRAP_FORBIDDEN, TYCOON_RENT, round5, type DiceInfo } from './dice.ts';
import type {
  Action,
  ApplyResult,
  DeckName,
  DiceId,
  EventId,
  GameEvent,
  Group,
  GameState,
  PayReason,
  Phase,
  PlayerState,
  PropState,
  Resume,
  Rng,
  Trade,
  TradeSide,
} from './types.ts';

export const START_CASH = 1500;
export const GO_SALARY = 200;
export const JAIL_FINE = 50;
export const MAX_JAIL_TURNS = 3;
export const HOUSE_SUPPLY = 32;
export const HOTEL_SUPPLY = 12;
export const UNMORTGAGE_RATE = 1.1;
export const EVENT_FIRST_ROUND = 3; // อีเวนต์แรกเริ่มรอบนี้ (ให้เปิดเกมสงบก่อน)
export const EVENT_EVERY = 3; // สุ่มอีเวนต์ใหม่ทุก ๆ กี่รอบ
export const EVENT_LASTS = 2; // อีเวนต์ที่มีผลต่อเนื่อง ยาวกี่รอบ
export const FESTIVAL_MULT = 2; // เงินเดือนผ่าน Go
export const BOOM_MULT = 1.5; // ค่าเช่าทุกช่อง
export const BANDIT_LOSS = 100; // โจรปล้นคนที่มีเงินสดมากสุด
export const FATE_SURVIVE_MIN = 7; // การ์ดล้มละลาย: แต้มรวมเต๋า 2 ลูกต้องได้อย่างน้อยเท่านี้ถึงรอด (≤ 6 ล้มละลาย)
export const FATE_REWARD = 200; // รางวัลถ้ารอด
const EVENT_IDS: readonly EventId[] = ['festival', 'boom', 'drought', 'bandits'];
/** ชุดสีที่ drought สุ่มเลือกได้ (ไม่รวมรถไฟ/สาธารณูปโภค) */
const DROUGHT_GROUPS: readonly Group[] = ['brown', 'lightblue', 'pink', 'orange', 'red', 'yellow', 'green', 'darkblue'];
/** ช่องจุดเริ่มต้น: เดินลงพอดี = อัพเกรดทรัพย์สินช่องไหนก็ได้ที่เป็นของตัวเอง */
const GO_POS = 0;

class Invalid extends Error {}
const fail = (msg: string): never => {
  throw new Invalid(msg);
};

// ---------- utilities ----------

/** rng แบบกำหนด seed (ใช้ใน test / บอท). server จริงควรใช้ crypto.randomInt */
export function seededRng(seed: number): Rng {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return { die: () => 1 + Math.floor(next() * 6), int: (n) => Math.floor(next() * n) };
}

function shuffle<T>(list: T[], rng: Rng): T[] {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = rng.int(i + 1);
    [a[i], a[j]] = [a[j] as T, a[i] as T];
  }
  return a;
}

const P = (s: GameState, id: number): PlayerState => s.players.find((p) => p.id === id) ?? fail(`Unknown player ${id}`);
const cur = (s: GameState): PlayerState => P(s, s.current);
const prop = (s: GameState, i: number): PropState => s.props[i] ?? fail(`Unknown square ${i}`);
const alive = (s: GameState): PlayerState[] => s.players.filter((p) => !p.bankrupt);

/** dice = ลูกเต๋าที่แต่ละที่นั่งเลือก (ไม่ใส่ = ไม่มีความสามารถ) */
export function createGame(playerIds: number[], rng: Rng, dice: Record<number, DiceId> = {}): GameState {
  if (new Set(playerIds).size !== playerIds.length) throw new RangeError('duplicate player ids');
  if (playerIds.length < 2) throw new RangeError('Monopoly needs at least 2 players');
  const order = shuffle(playerIds, rng);
  return {
    players: order.map((id) => ({
      id,
      cash: START_CASH,
      pos: 0,
      inJail: false,
      jailTurns: 0,
      jailCards: [],
      bankrupt: false,
      dice: dice[id] ?? null,
      cooldown: 0,
      frozen: false,
    })),
    props: Array.from({ length: BOARD_SIZE }, () => ({ owner: null, mortgaged: false, houses: 0 })),
    current: order[0] as number,
    phase: { t: 'roll' },
    lastRoll: null,
    doubles: 0,
    rollAgain: false,
    upgradeUsed: false,
    moved: false,
    chance: shuffle(
      CHANCE.map((c) => c.id),
      rng,
    ),
    chest: shuffle(
      CHEST.map((c) => c.id),
      rng,
    ),
    houseSupply: HOUSE_SUPPLY,
    hotelSupply: HOTEL_SUPPLY,
    trade: null,
    eliminated: [],
    turn: 1,
    round: 1,
    event: null,
    doomDrawn: false,
    blockade: null,
    trap: null,
    winner: null,
  };
}

/**
 * state ที่ส่งให้ client ของ viewer ได้ (null = ไม่ใช่ผู้เล่นคนไหน): ซ่อนลำดับไพ่ในสำรับ, กับดักของคนอื่น
 * และคูลดาวน์ของผู้ถือลูกเต๋ากับดัก (ไม่งั้นคนอื่นรู้ว่าเพิ่งวาง). ไม่แก้ s
 */
export function publicState(s: GameState, viewer: number | null = null): GameState {
  return {
    ...s,
    chance: [],
    chest: [],
    trap: s.trap && s.trap.owner === viewer ? s.trap : null,
    players: s.players.map((p) => (p.dice === 'trap' && p.id !== viewer ? { ...p, cooldown: HIDDEN_COOLDOWN } : p)),
  };
}

/** events ที่ viewer ควรเห็น: การวางกับดักเห็นเฉพาะเจ้าของ (ตอนมีคนโดนเห็นทุกคน) */
export function eventsFor(viewer: number | null, events: GameEvent[]): GameEvent[] {
  return events.filter((e) => !(e.t === 'skill' && e.dice === 'trap' && e.player !== viewer));
}

/** ใครที่ action ถัดไปมาจากเขาได้ (สำหรับ UI / บอท / timer) */
export function whoActs(s: GameState): number[] {
  if (s.phase.t === 'over') return [];
  if (s.trade) return [s.trade.to];
  if (s.phase.t === 'auction') return [s.phase.turn];
  return [s.current];
}

// ---------- queries ----------

export function ownsGroup(s: GameState, owner: number, squareIdx: number): boolean {
  const g = SQUARES[squareIdx]?.group;
  return g !== undefined && groupSquares(g).every((i) => prop(s, i).owner === owner);
}

/** ค่าเช่าของช่อง i ตอนนี้ (รวมผลอีเวนต์ boom / drought และช่องที่ถูกปิดด่าน) */
export function rentFor(s: GameState, i: number, dice: number, opts: { rentMult?: number; utilityTen?: boolean } = {}): number {
  if (s.blockade?.square === i) return 0;
  let rent = baseRent(s, i, dice, opts);
  const e = s.event;
  if (rent > 0 && e) {
    if (e.id === 'drought' && square(i).group === e.group) return 0;
    if (e.id === 'boom') rent = Math.round(rent * BOOM_MULT);
  }
  const owner = prop(s, i).owner;
  if (rent > 0 && owner !== null && P(s, owner).dice === 'tycoon') rent = Math.round(rent * TYCOON_RENT);
  return rent;
}

function baseRent(s: GameState, i: number, dice: number, opts: { rentMult?: number; utilityTen?: boolean }): number {
  const sq = square(i);
  const pr = prop(s, i);
  const owner = pr.owner;
  if (owner === null) return 0;
  if (sq.kind === 'property') {
    const rent = sq.rent as readonly number[];
    if (pr.houses > 0) return rent[pr.houses] as number;
    return ownsGroup(s, owner, i) ? (rent[0] as number) * 2 : (rent[0] as number);
  }
  if (sq.kind === 'railroad') {
    const n = RAILROADS.filter((r) => prop(s, r).owner === owner).length;
    return 25 * 2 ** (n - 1) * (opts.rentMult ?? 1);
  }
  if (sq.kind === 'utility') {
    const n = UTILITIES.filter((u) => prop(s, u).owner === owner).length;
    return (opts.utilityTen ? 10 : n >= 2 ? 10 : 4) * dice;
  }
  return 0;
}

export function netWorth(s: GameState, id: number): number {
  const p = P(s, id);
  let total = p.cash;
  s.props.forEach((pr, i) => {
    if (pr.owner !== id) return;
    const sq = square(i);
    total += pr.mortgaged ? (sq.mortgage as number) : (sq.price as number);
    total += pr.houses * (sq.houseCost ?? 0);
  });
  return total;
}

/**
 * อันดับของทุกคน (ใช้ส่งผลให้แพลตฟอร์ม): คนที่ยังอยู่เรียงตาม net worth (เท่ากัน = rank เท่ากัน, ผู้ชนะได้ 1)
 * แล้วคนที่ล้มละลายเรียงตามลำดับกลับของการตกรอบ (คนตกรอบทีหลังได้อันดับดีกว่า)
 */
export function standings(s: GameState): { playerId: number; rank: number }[] {
  const live = alive(s);
  const worth = new Map(live.map((p) => [p.id, s.winner === p.id ? Infinity : netWorth(s, p.id)]));
  const out = live.map((p) => ({
    playerId: p.id,
    rank: 1 + live.filter((o) => (worth.get(o.id) as number) > (worth.get(p.id) as number)).length,
  }));
  const gone = [...s.eliminated].reverse();
  gone.forEach((id, i) => out.push({ playerId: id, rank: live.length + 1 + i }));
  return out;
}

// ---------- main entry ----------

export function applyAction(state: GameState, action: Action, rng: Rng): ApplyResult {
  const s = structuredClone(state);
  const ev: GameEvent[] = [];
  try {
    run(s, action, rng, ev);
    // ขึ้นรอบใหม่: จบ/สุ่มอีเวนต์ แล้วแทรก event ต่อท้าย 'round' (ก่อน 'turn')
    let at = -1;
    ev.forEach((e, k) => {
      if (e.t === 'round') at = k;
    });
    if (at >= 0) {
      const extra: GameEvent[] = [];
      startRound(s, extra, rng);
      ev.splice(at + 1, 0, ...extra);
    }
  } catch (e) {
    if (e instanceof Invalid) return { ok: false, error: e.message };
    throw e;
  }
  return { ok: true, state: s, events: ev };
}

function needTurn(s: GameState, by: number): void {
  if (by !== s.current) fail('Not your turn');
}
function needPhase(s: GameState, ...allowed: Phase['t'][]): void {
  if (!allowed.includes(s.phase.t)) fail(`Not allowed now (${s.phase.t})`);
}

function run(s: GameState, a: Action, rng: Rng, ev: GameEvent[]): void {
  if (s.phase.t === 'over') fail('Game is over');
  const by = P(s, a.by);
  if (by.bankrupt) fail('You are out of the game');

  if (a.t === 'forfeit') return eliminate(s, ev, by.id, null);

  if (s.trade) {
    if (a.t === 'acceptTrade' || a.t === 'rejectTrade' || a.t === 'cancelTrade') {
      tradeResponse(s, ev, a);
      // ซื้อช่องที่ลงอยู่สำเร็จ = ไม่ต้องจ่ายค่าเช่าแล้ว
      if (s.phase.t === 'rent' && !s.trade && prop(s, s.phase.square).owner !== s.phase.owner) afterLanding(s, ev);
      return;
    }
    return fail('Resolve the pending trade first');
  }

  switch (a.t) {
    case 'roll':
      needTurn(s, a.by);
      needPhase(s, 'roll');
      return roll(s, ev, rng);

    case 'payJail': {
      needTurn(s, a.by);
      needPhase(s, 'roll');
      const p = cur(s);
      if (!p.inJail) fail('You are not in jail');
      const fine = jailFine(s, p.id);
      if (p.cash < fine) fail('Not enough cash');
      p.cash -= fine;
      leaveJail(s, ev, p, 'fine');
      if (fine > 0) ev.push({ t: 'pay', from: p.id, to: null, amount: fine, reason: 'fine' });
      return roll(s, ev, rng); // จ่ายแล้วทอยให้เลย
    }

    case 'useJailCard': {
      needTurn(s, a.by);
      needPhase(s, 'roll');
      const p = cur(s);
      if (!p.inJail) fail('You are not in jail');
      const deck = p.jailCards.pop();
      if (!deck) return fail('You have no Get Out of Jail Free card');
      returnJailCard(s, deck);
      leaveJail(s, ev, p, 'card');
      return roll(s, ev, rng); // ใช้บัตรแล้วทอยให้เลย
    }

    case 'buy': {
      needTurn(s, a.by);
      needPhase(s, 'buy');
      const ph = s.phase as Extract<Phase, { t: 'buy' }>;
      const p = cur(s);
      const price = buyPrice(s, p.id, ph.square);
      if (p.cash < price) fail('Not enough cash');
      p.cash -= price;
      prop(s, ph.square).owner = p.id;
      ev.push({ t: 'buy', player: p.id, square: ph.square, price });
      return afterLanding(s, ev);
    }

    case 'decline': {
      // ไม่ซื้อ = ช่องยังว่างอยู่ ไม่เปิดประมูล
      needTurn(s, a.by);
      needPhase(s, 'buy');
      return afterLanding(s, ev);
    }

    case 'ride': {
      needTurn(s, a.by);
      needPhase(s, 'rail');
      const ph = s.phase as Extract<Phase, { t: 'rail' }>;
      if (!railTargets(s, a.by, ph.square).includes(a.to)) fail('You cannot ride to that railroad');
      const p = cur(s);
      p.pos = a.to;
      s.upgradeUsed = false;
      s.moved = true;
      ev.push({ t: 'rail', player: p.id, from: ph.square, to: a.to });
      // ลงทางรถไฟปลายทาง (ของเราเอง ไม่มีค่าเช่า) ไม่เสนอให้นั่งต่อ
      if (land(s, ev, rng, { noRail: true })) afterLanding(s, ev);
      return;
    }

    case 'skipRail':
      needTurn(s, a.by);
      needPhase(s, 'rail');
      return afterLanding(s, ev);

    case 'rollFate':
      needTurn(s, a.by);
      needPhase(s, 'fate');
      return rollFate(s, ev, rng);

    case 'pickCard': {
      needTurn(s, a.by);
      needPhase(s, 'oracle');
      if (a.index !== 0 && a.index !== 1) fail('Pick one of the two cards');
      const ph = s.phase as Extract<Phase, { t: 'oracle' }>;
      const top = [s[ph.deck].shift(), s[ph.deck].shift()];
      if (top[0] !== ph.cards[0] || top[1] !== ph.cards[1]) fail('Deck changed');
      s[ph.deck].push(ph.cards[1 - a.index] as number); // ใบที่ไม่เลือกไปท้ายกอง
      if (applyCard(s, ev, rng, ph.deck, ph.cards[a.index] as number)) afterLanding(s, ev);
      return;
    }

    case 'auction': {
      needTurn(s, a.by);
      needPhase(s, 'buy');
      const ph = s.phase as Extract<Phase, { t: 'buy' }>;
      const idx = s.players.findIndex((p) => p.id === s.current);
      const order = [...s.players.slice(idx + 1), ...s.players.slice(0, idx + 1)].filter((p) => !p.bankrupt).map((p) => p.id);
      s.phase = { t: 'auction', square: ph.square, bid: 0, bidder: null, order, active: [...order], turn: order[0] as number };
      ev.push({ t: 'auctionStart', square: ph.square });
      return;
    }

    case 'bid': {
      needPhase(s, 'auction');
      const ph = s.phase as Extract<Phase, { t: 'auction' }>;
      if (a.by !== ph.turn) fail('Not your turn to bid');
      if (!Number.isInteger(a.amount) || a.amount <= ph.bid) fail('Bid must be a whole number above the current bid');
      if (a.amount > by.cash) fail('Not enough cash');
      ph.bid = a.amount;
      ph.bidder = a.by;
      ev.push({ t: 'bid', player: a.by, amount: a.amount });
      return settleAuction(s, ev, a.by, true);
    }

    case 'pass': {
      needPhase(s, 'auction');
      const ph = s.phase as Extract<Phase, { t: 'auction' }>;
      if (a.by !== ph.turn) fail('Not your turn to bid');
      ph.active = ph.active.filter((id) => id !== a.by);
      ev.push({ t: 'pass', player: a.by });
      return settleAuction(s, ev, a.by, true);
    }

    case 'build':
      needTurn(s, a.by);
      needPhase(s, 'roll', 'end');
      return build(s, ev, by, a.square);

    case 'sellHouse':
      needTurn(s, a.by);
      needPhase(s, 'roll', 'end', 'debt');
      return sellHouse(s, ev, by, a.square);

    case 'mortgage':
      needTurn(s, a.by);
      needPhase(s, 'roll', 'end', 'debt');
      return mortgage(s, ev, by, a.square);

    case 'unmortgage':
      needTurn(s, a.by);
      needPhase(s, 'roll', 'end');
      return unmortgage(s, ev, by, a.square);

    case 'payRent': {
      needTurn(s, a.by);
      needPhase(s, 'rent');
      const r = s.phase as Extract<Phase, { t: 'rent' }>;
      if (!pay(s, ev, a.by, r.owner, r.amount, { t: 'after' }, 'rent')) return;
      return afterLanding(s, ev);
    }

    case 'payDebt': {
      needTurn(s, a.by);
      needPhase(s, 'debt');
      return payDebt(s, ev, rng);
    }

    case 'bankrupt': {
      needTurn(s, a.by);
      needPhase(s, 'debt');
      const d = s.phase as Extract<Phase, { t: 'debt' }>;
      return eliminate(s, ev, a.by, d.each === undefined ? d.creditor : null);
    }

    case 'endTurn':
      needTurn(s, a.by);
      needPhase(s, 'end');
      return nextTurn(s, ev);

    case 'useSkill':
      needTurn(s, a.by);
      return useSkill(s, ev, rng, by, a.target);

    case 'propose':
      needTurn(s, a.by);
      needPhase(s, 'roll', 'end', 'rent');
      if (s.phase.t === 'rent' && (a.to !== s.phase.owner || !a.get.props.includes(s.phase.square))) fail('Offer to buy this property or pay the rent');
      return propose(s, ev, a.by, a.to, a.give, a.get);

    case 'acceptTrade':
    case 'rejectTrade':
    case 'cancelTrade':
      return fail('No trade is pending');
  }
}

// ---------- turn flow ----------

function nextTurn(s: GameState, ev: GameEvent[]): void {
  const n = s.players.length;
  const start = s.players.findIndex((p) => p.id === s.current);
  const round0 = s.round;
  const skipped: GameEvent[] = [];
  // เดินทีละที่นั่ง: ผ่านต้นโต๊ะ (index 0) = ขึ้นรอบใหม่. 2 รอบ: รอบแรกอาจข้ามคนที่ถูก freeze (ล้างธงให้) รอบสองจึงเจอคนที่เล่นได้แน่
  for (let k = 1; k <= 2 * n; k++) {
    const idx = (start + k) % n;
    if (idx === 0) s.round++;
    const cand = s.players[idx] as PlayerState;
    if (cand.bankrupt) continue;
    if (cand.frozen) {
      cand.frozen = false;
      skipped.push({ t: 'skip', player: cand.id });
      continue;
    }
    s.current = cand.id;
    if (cand.cooldown > 0) cand.cooldown--; // ตาของเจ้าของมาถึง: คูลดาวน์ลด 1
    // ปิดด่านนับเป็นรอบ: ต้นตาของคนใช้ลด 1, ครบแล้วเปิด
    if (s.blockade?.owner === cand.id && --s.blockade.left <= 0) s.blockade = null;
    break;
  }
  s.phase = { t: 'roll' };
  s.doubles = 0;
  s.rollAgain = false;
  s.upgradeUsed = false;
  s.moved = false;
  s.lastRoll = null;
  s.turn++;
  if (s.round !== round0) ev.push({ t: 'round', n: s.round });
  ev.push(...skipped, { t: 'turn', player: s.current });
}

/** จัดการช่องเสร็จแล้ว: ทอยอีก (doubles) หรือจบตา */
function afterLanding(s: GameState, ev: GameEvent[]): void {
  const p = cur(s);
  if (p.bankrupt) return nextTurn(s, ev);
  // ทอยได้ดับเบิลแล้วติดคุก ก็ยังได้ทอยต่อ (ทอยในคุก: ดับเบิล = ออก, ไม่ดับเบิล = จบตา)
  s.phase = s.rollAgain ? { t: 'roll' } : { t: 'end' };
}

function sendToJail(s: GameState, ev: GameEvent[], p: PlayerState): void {
  const from = p.pos;
  p.pos = JAIL_POS;
  p.inJail = true;
  p.jailTurns = 0;
  ev.push({ t: 'move', player: p.id, from, to: JAIL_POS });
  ev.push({ t: 'jail', player: p.id });
}

/** ทอย/สลับตำแหน่งมาลงช่องคุกเอง = ติดคุกจริง (ไม่มีแวะเยี่ยม) ; ไม่มี event move เพิ่ม เพราะยืนอยู่บนช่องแล้ว */
function landInJail(ev: GameEvent[], p: PlayerState): void {
  p.inJail = true;
  p.jailTurns = 0;
  ev.push({ t: 'jail', player: p.id, landed: true });
}

function leaveJail(s: GameState, ev: GameEvent[], p: PlayerState, how: 'doubles' | 'fine' | 'card'): void {
  p.inJail = false;
  p.jailTurns = 0;
  ev.push({ t: 'jailOut', player: p.id, how });
}

function returnJailCard(s: GameState, deck: DeckName): void {
  const card = deckCards(deck).find((c) => c.effect.k === 'jailCard');
  if (card) s[deck].push(card.id);
}

/** force: ความสามารถของลูกเต๋า (twin = ออกแต้มเบิ้ล, loaded = กำหนดแต้มลูกแรก) */
function roll(s: GameState, ev: GameEvent[], rng: Rng, force: { d1?: number; double?: boolean } = {}): void {
  const p = cur(s);
  const d1 = force.d1 ?? rng.die();
  const d2 = force.double ? d1 : rng.die();
  const dbl = d1 === d2;
  s.lastRoll = [d1, d2];
  ev.push({ t: 'roll', player: p.id, dice: [d1, d2] });

  if (p.inJail) {
    s.rollAgain = false;
    if (dbl) {
      leaveJail(s, ev, p, 'doubles');
      return doMove(s, ev, rng, d1 + d2);
    }
    p.jailTurns++;
    if (p.jailTurns < MAX_JAIL_TURNS) {
      s.phase = { t: 'end' };
      return;
    }
    // ครบ 3 ตาไม่ได้ doubles: ต้องจ่ายค่าปรับแล้วเดินตามเต๋า
    const fine = jailFine(s, p.id);
    if (p.cash >= fine) {
      p.cash -= fine;
      if (fine > 0) ev.push({ t: 'pay', from: p.id, to: null, amount: fine, reason: 'fine' });
      leaveJail(s, ev, p, 'fine');
      return doMove(s, ev, rng, d1 + d2);
    }
    s.phase = { t: 'debt', creditor: null, amount: fine, resume: { t: 'jailMove', steps: d1 + d2 } };
    ev.push({ t: 'debt', player: p.id, creditor: null, amount: fine });
    return;
  }

  if (dbl) {
    s.doubles++;
    if (s.doubles >= 3) {
      sendToJail(s, ev, p);
      s.rollAgain = true;
      s.phase = { t: 'roll' };
      return;
    }
  } else {
    s.doubles = 0;
  }
  s.rollAgain = dbl;
  doMove(s, ev, rng, d1 + d2);
}

function doMove(s: GameState, ev: GameEvent[], rng: Rng, steps: number): void {
  const p = cur(s);
  moveTo(s, ev, p, (p.pos + steps) % BOARD_SIZE, true);
  if (land(s, ev, rng, {})) afterLanding(s, ev);
}

function moveTo(s: GameState, ev: GameEvent[], p: PlayerState, to: number, collectGo: boolean): void {
  const from = p.pos;
  p.pos = to;
  s.upgradeUsed = false;
  s.moved = true;
  ev.push({ t: 'move', player: p.id, from, to });
  if (collectGo && to < from) {
    const salary = GO_SALARY * (s.event?.id === 'festival' ? FESTIVAL_MULT : 1) + (p.dice === 'golden' ? GOLDEN_BONUS : 0);
    p.cash += salary;
    ev.push({ t: 'passGo', player: p.id, amount: salary });
  }
}

/** จัดการช่องที่ยืนอยู่. true = จบแล้วไปต่อได้, false = มี phase รอ (buy / debt) */
/** ทางรถไฟอื่นของ id ที่นั่งไปได้จากช่อง from (ทั้งต้นทางและปลายทางต้องเป็นของ id และไม่ได้จำนอง). ว่าง = ไม่มีให้เลือก */
export function railTargets(s: GameState, id: number, from: number): number[] {
  const ok = (i: number) => prop(s, i).owner === id && !prop(s, i).mortgaged;
  if (square(from).kind !== 'railroad' || !ok(from)) return [];
  return RAILROADS.filter((r) => r !== from && ok(r));
}

function land(s: GameState, ev: GameEvent[], rng: Rng, opts: { rentMult?: number; utilityTen?: boolean; noRail?: boolean }): boolean {
  const p = cur(s);
  const sq = square(p.pos);
  springTrap(s, ev, p);
  switch (sq.kind) {
    case 'gotojail':
      sendToJail(s, ev, p);
      return true;
    case 'jail':
      if (!p.inJail) landInJail(ev, p);
      return true;
    case 'chance':
      return drawCard(s, ev, rng, 'chance');
    case 'chest':
      return drawCard(s, ev, rng, 'chest');
    case 'tax':
      return pay(s, ev, p.id, null, sq.amount as number, { t: 'after' }, 'tax');
    case 'property':
    case 'railroad':
    case 'utility': {
      const pr = prop(s, p.pos);
      if (pr.owner === null) {
        s.phase = { t: 'buy', square: p.pos };
        return false;
      }
      if (pr.owner === p.id && !opts.noRail && railTargets(s, p.id, p.pos).length > 0) {
        s.phase = { t: 'rail', square: p.pos };
        return false;
      }
      if (pr.owner === p.id || pr.mortgaged) return true;
      let dice = s.lastRoll ? s.lastRoll[0] + s.lastRoll[1] : 0;
      if (opts.utilityTen || (sq.kind === 'utility' && !s.lastRoll)) {
        const d1 = rng.die();
        const d2 = rng.die();
        dice = d1 + d2;
        s.lastRoll = [d1, d2];
        ev.push({ t: 'roll', player: p.id, dice: [d1, d2] });
      }
      const full = rentFor(s, p.pos, dice, opts);
      const amount = p.dice === 'insurance' ? Math.round(full * INSURANCE_RENT) : full;
      if (full > amount) ev.push({ t: 'perk', player: p.id, dice: 'insurance', amount: full - amount });
      if (amount <= 0) return true;
      s.phase = { t: 'rent', square: p.pos, owner: pr.owner, amount };
      return false;
    }
    default:
      return true;
  }
}

/** p ลงช่องที่มีกับดักของคนอื่น: จ่ายเท่าที่มี (สูงสุด TRAP_AMOUNT, ไม่เข้า debt) ให้เจ้าของ แล้วกับดักหาย */
function springTrap(s: GameState, ev: GameEvent[], p: PlayerState): void {
  const tr = s.trap;
  if (!tr || tr.square !== p.pos || tr.owner === p.id) return;
  const amount = Math.min(p.cash, TRAP_AMOUNT);
  s.trap = null;
  p.cash -= amount;
  P(s, tr.owner).cash += amount;
  ev.push({ t: 'trap', player: p.id, owner: tr.owner, square: tr.square, amount });
  if (amount > 0) ev.push({ t: 'pay', from: p.id, to: tr.owner, amount, reason: 'skill' });
}

/** จ่ายเงิน. true = จ่ายแล้ว, false = เงินไม่พอ (เข้า phase debt) */
function pay(s: GameState, ev: GameEvent[], from: number, to: number | null, amount: number, resume: Resume, reason: PayReason): boolean {
  if (amount <= 0) return true;
  const p = P(s, from);
  if (p.cash >= amount) {
    p.cash -= amount;
    if (to !== null) P(s, to).cash += amount;
    ev.push({ t: 'pay', from, to, amount, reason });
    return true;
  }
  s.phase = { t: 'debt', creditor: to, amount, resume };
  ev.push({ t: 'debt', player: from, creditor: to, amount });
  return false;
}

function nearest(pos: number, list: readonly number[]): number {
  return list.find((x) => x > pos) ?? (list[0] as number);
}

/** ทอยเต๋าตัดสินการ์ดล้มละลาย: ≥ FATE_SURVIVE_MIN รอด + FATE_REWARD, น้อยกว่านั้นล้มละลายต่อธนาคาร (ทรัพย์สินกลับเป็นของว่าง) */
function rollFate(s: GameState, ev: GameEvent[], rng: Rng): void {
  const p = cur(s);
  const d1 = rng.die();
  const d2 = rng.die();
  const survived = d1 + d2 >= FATE_SURVIVE_MIN;
  ev.push({ t: 'fate', player: p.id, dice: [d1, d2], survived, amount: survived ? FATE_REWARD : 0 });
  if (!survived) return eliminate(s, ev, p.id, null);
  p.cash += FATE_REWARD;
  afterLanding(s, ev);
}

function drawCard(s: GameState, ev: GameEvent[], rng: Rng, deck: DeckName): boolean {
  // การ์ดล้มละลาย: โอกาส 1/DOOM_ODDS ต่อการหยิบ ออกได้ครั้งเดียวต่อเกม (ไม่อยู่ในสำรับ ไม่ต้องคืนกอง)
  // เทียบกับ DOOM_ODDS-1 (ไม่ใช่ 0) กัน rng ปลอมของเทสต์ที่ int() = 0 เสมอ
  if (!s.doomDrawn && rng.int(DOOM_ODDS) === DOOM_ODDS - 1) {
    s.doomDrawn = true;
    ev.push({ t: 'card', player: cur(s).id, deck, id: DOOM_ID, text: DOOM[deck].text });
    s.phase = { t: 'fate', deck };
    return false;
  }
  // oracle: เห็น 2 ใบบนสุด ยังไม่หยิบออกจากกองจนกว่าจะเลือก (ล้มละลายกลางทาง = ไพ่ไม่หาย)
  if (cur(s).dice === 'oracle' && s[deck].length >= 2) {
    s.phase = { t: 'oracle', deck, cards: [s[deck][0] as number, s[deck][1] as number] };
    return false;
  }
  return applyCard(s, ev, rng, deck, s[deck].shift() as number);
}

/** ใช้ผลไพ่ id (หยิบออกจากกองแล้ว): คืนกองท้ายสุด ยกเว้นบัตรออกคุกที่ผู้เล่นเก็บไว้ */
function applyCard(s: GameState, ev: GameEvent[], rng: Rng, deck: DeckName, id: number): boolean {
  const card = cardOf(deck, id);
  const p = cur(s);
  const e = card.effect;
  ev.push({ t: 'card', player: p.id, deck, id, text: card.text });
  if (e.k === 'jailCard') p.jailCards.push(deck);
  else s[deck].push(id);

  switch (e.k) {
    case 'doom':
      return fail('doom card is not part of the deck');
    case 'advance':
      moveTo(s, ev, p, e.to, true);
      return land(s, ev, rng, {});
    case 'nearest':
      moveTo(s, ev, p, nearest(p.pos, e.what === 'railroad' ? RAILROADS : UTILITIES), true);
      return land(s, ev, rng, e.what === 'railroad' ? { rentMult: 2 } : { utilityTen: true });
    case 'back':
      moveTo(s, ev, p, (p.pos - e.steps + BOARD_SIZE) % BOARD_SIZE, false);
      return land(s, ev, rng, {});
    case 'jail':
      sendToJail(s, ev, p);
      return true;
    case 'jailCard':
      return true;
    case 'collect':
      p.cash += e.amount;
      return true;
    case 'pay':
      return pay(s, ev, p.id, null, e.amount, { t: 'after' }, 'card');
    case 'repairs': {
      let cost = 0;
      s.props.forEach((pr) => {
        if (pr.owner !== p.id) return;
        cost += pr.houses === 5 ? e.hotel : pr.houses * e.house;
      });
      return pay(s, ev, p.id, null, cost, { t: 'after' }, 'card');
    }
    case 'payEach': {
      const others = alive(s).filter((o) => o.id !== p.id);
      const total = e.amount * others.length;
      if (p.cash >= total) {
        for (const o of others) {
          p.cash -= e.amount;
          o.cash += e.amount;
          ev.push({ t: 'pay', from: p.id, to: o.id, amount: e.amount, reason: 'card' });
        }
        return true;
      }
      s.phase = { t: 'debt', creditor: null, amount: total, each: e.amount, resume: { t: 'after' } };
      ev.push({ t: 'debt', player: p.id, creditor: null, amount: total });
      return false;
    }
    case 'collectEach': {
      // ผู้เล่นที่เงินไม่พอจ่ายเท่าที่มี (ไม่เข้า debt ใน phase ของคนอื่น)
      for (const o of alive(s).filter((x) => x.id !== p.id)) {
        const take = Math.min(o.cash, e.amount);
        o.cash -= take;
        p.cash += take;
        if (take > 0) ev.push({ t: 'pay', from: o.id, to: p.id, amount: take, reason: 'card' });
      }
      return true;
    }
  }
}

// ---------- round events ----------

/** ขึ้นรอบใหม่ (เรียกหลัง nextTurn ที่ขึ้นรอบ): จบอีเวนต์ที่หมดเวลา แล้วสุ่มอีเวนต์ใหม่ตามรอบ */
function startRound(s: GameState, ev: GameEvent[], rng: Rng): void {
  if (s.phase.t === 'over') return;
  if (s.event && s.round > s.event.until) {
    ev.push({ t: 'roundEventEnd', id: s.event.id });
    s.event = null;
  }
  if (s.event || s.round < EVENT_FIRST_ROUND || (s.round - EVENT_FIRST_ROUND) % EVENT_EVERY !== 0) return;
  const id = EVENT_IDS[rng.int(EVENT_IDS.length)] as EventId;
  // bandits มีผลครั้งเดียวทันที: นับว่ามีผลถึงรอบนี้รอบเดียว
  const until = s.round + (id === 'bandits' ? 0 : EVENT_LASTS - 1);
  const group = id === 'drought' ? (DROUGHT_GROUPS[rng.int(DROUGHT_GROUPS.length)] as Group) : undefined;
  s.event = group ? { id, until, group } : { id, until };
  ev.push({ t: 'roundEvent', id, until, ...(group ? { group } : {}) });
  if (id === 'bandits') {
    // คนที่มีเงินสดมากสุดโดนปล้น (เท่ากัน = คนที่นั่งก่อนในลำดับตา). เอาเท่าที่มี ไม่เข้า debt เพราะไม่ใช่ตาของเขา
    const live = alive(s);
    const rich = live.reduce((best, p) => (p.cash > best.cash ? p : best), live[0] as PlayerState);
    const take = Math.min(rich.cash, BANDIT_LOSS);
    if (take > 0) {
      rich.cash -= take;
      ev.push({ t: 'pay', from: rich.id, to: null, amount: take, reason: 'event' });
    }
  }
}

// ---------- dice abilities ----------

const diceOf = (p: PlayerState): DiceInfo | null => (p.dice ? DICE[p.dice] : null);

/** ราคาซื้อช่องว่างของผู้เล่น id (merchant ลดให้; ประมูลไม่ลด) */
export function buyPrice(s: GameState, id: number, i: number): number {
  const price = square(i).price as number;
  return P(s, id).dice === 'merchant' ? round5(price * (1 - MERCHANT_DISCOUNT)) : price;
}

/** ค่าสร้างบ้านของผู้เล่น id บนช่อง i (builder ลดให้) */
export function buildCost(s: GameState, id: number, i: number): number {
  const cost = square(i).houseCost as number;
  return P(s, id).dice === 'builder' ? round5(cost * (1 - BUILDER_DISCOUNT)) : cost;
}

/** ค่าปรับออกคุกของผู้เล่น id (key = ฟรี) */
export function jailFine(s: GameState, id: number): number {
  return P(s, id).dice === 'key' ? 0 : JAIL_FINE;
}

/** เป้าหมายของลูกเต๋าที่กดใช้ได้: arg player = id ผู้เล่น, arg square = id ช่อง, อื่น ๆ = ว่าง */
export function skillTargets(s: GameState, id: number): number[] {
  const p = P(s, id);
  const others = alive(s).filter((o) => o.id !== id);
  switch (p.dice) {
    case 'blockade':
      return s.props.flatMap((pr, i) => (pr.owner !== null && pr.owner !== id && !pr.mortgaged && !P(s, pr.owner).bankrupt ? [i] : []));
    case 'trap':
      return Array.from({ length: BOARD_SIZE }, (_, i) => i).filter((i) => !TRAP_FORBIDDEN.includes(i));
    case 'thief':
      return others.filter((o) => o.cash > 0).map((o) => o.id);
    case 'frost':
      return others.filter((o) => !o.frozen).map((o) => o.id);
    case 'swap':
      return p.inJail ? [] : others.filter((o) => !o.inJail && o.pos !== p.pos).map((o) => o.id);
    default:
      return [];
  }
}

/** กดใช้ความสามารถได้ตอนนี้ไหม (ไม่รวมการเลือกเป้าหมาย/แต้ม): null = ได้, ไม่ใช่ = เหตุผลที่ใช้ไม่ได้ */
export function skillBlocker(s: GameState, id: number): string | null {
  const p = P(s, id);
  const d = diceOf(p);
  if (p.bankrupt) return 'You are out of the game';
  if (!d || d.kind !== 'active') return 'Your dice has no active ability';
  if (s.phase.t === 'over' || s.trade) return 'Not allowed now';
  if (s.current !== id) return 'Not your turn';
  if (p.cooldown > 0) return 'Ability is recharging';
  if (p.dice === 'trap' && s.trap?.owner === id) return 'Your trap is still set';
  if (!d.phases.includes(s.phase.t)) return `Not allowed now (${s.phase.t})`;
  if ((d.arg === 'player' || d.arg === 'square') && skillTargets(s, id).length === 0) return 'No valid target';
  return null;
}

function useSkill(s: GameState, ev: GameEvent[], rng: Rng, p: PlayerState, target: number | undefined): void {
  const why = skillBlocker(s, p.id);
  if (why) fail(why);
  const dice = p.dice as DiceId;
  const info = DICE[dice];
  if ((info.arg === 'player' || info.arg === 'square') && (target === undefined || !skillTargets(s, p.id).includes(target))) fail('Choose a valid target');
  if (dice === 'loaded' && !(Number.isInteger(target) && (target as number) >= 1 && (target as number) <= 6)) fail('Choose a number from 1 to 6');
  p.cooldown = info.cooldown;
  switch (dice) {
    case 'twin':
      ev.push({ t: 'skill', player: p.id, dice });
      return roll(s, ev, rng, { double: true });
    case 'loaded':
      ev.push({ t: 'skill', player: p.id, dice, target: target as number });
      return roll(s, ev, rng, { d1: target as number });
    case 'shield': {
      const r = s.phase as Extract<Phase, { t: 'rent' }>;
      ev.push({ t: 'skill', player: p.id, dice, target: r.owner });
      return afterLanding(s, ev);
    }
    case 'thief': {
      const victim = P(s, target as number);
      const take = Math.min(victim.cash, THIEF_AMOUNT);
      victim.cash -= take;
      p.cash += take;
      ev.push({ t: 'skill', player: p.id, dice, target: victim.id });
      ev.push({ t: 'pay', from: victim.id, to: p.id, amount: take, reason: 'skill' });
      return;
    }
    case 'frost':
      P(s, target as number).frozen = true;
      ev.push({ t: 'skill', player: p.id, dice, target: target as number });
      return;
    case 'swap': {
      // สลับตำแหน่งแทนการทอย: เราลงช่องใหม่ตามปกติ (ไม่ได้เงินเดือน Go), อีกฝ่ายแค่ย้ายที่
      const other = P(s, target as number);
      const [a, b] = [p.pos, other.pos];
      p.pos = b;
      other.pos = a;
      s.upgradeUsed = false;
      s.moved = true;
      ev.push({ t: 'skill', player: p.id, dice, target: other.id });
      ev.push({ t: 'swap', a: p.id, b: other.id, posA: b, posB: a });
      if (land(s, ev, rng, {})) afterLanding(s, ev);
      return;
    }
    case 'blockade':
      s.blockade = { square: target as number, owner: p.id, left: BLOCKADE_ROUNDS };
      ev.push({ t: 'skill', player: p.id, dice, target: target as number });
      return;
    case 'trap':
      // ลับ: event นี้ถูกกรองออกจากทุกคนยกเว้นเจ้าของ (eventsFor)
      s.trap = { square: target as number, owner: p.id };
      ev.push({ t: 'skill', player: p.id, dice, target: target as number });
      return;
    default:
      return fail('Your dice has no active ability');
  }
}

// ---------- debt / bankruptcy ----------

function payDebt(s: GameState, ev: GameEvent[], rng: Rng): void {
  const d = s.phase as Extract<Phase, { t: 'debt' }>;
  const p = cur(s);
  if (d.each !== undefined) {
    const others = alive(s).filter((o) => o.id !== p.id);
    const total = d.each * others.length;
    if (p.cash < total) fail('Still not enough cash: sell or mortgage, or declare bankruptcy');
    for (const o of others) {
      p.cash -= d.each;
      o.cash += d.each;
      ev.push({ t: 'pay', from: p.id, to: o.id, amount: d.each, reason: 'debt' });
    }
  } else {
    if (p.cash < d.amount) fail('Still not enough cash: sell or mortgage, or declare bankruptcy');
    p.cash -= d.amount;
    if (d.creditor !== null) P(s, d.creditor).cash += d.amount;
    ev.push({ t: 'pay', from: p.id, to: d.creditor, amount: d.amount, reason: 'debt' });
  }
  if (d.resume.t === 'jailMove') {
    leaveJail(s, ev, p, 'fine');
    s.rollAgain = false;
    return doMove(s, ev, rng, d.resume.steps);
  }
  afterLanding(s, ev);
}

/** ตกรอบ (ล้มละลาย / ยอมแพ้). creditor null = ยกทรัพย์สินคืนธนาคาร */
function eliminate(s: GameState, ev: GameEvent[], id: number, creditor: number | null): void {
  const p = P(s, id);
  const owed = creditor !== null ? P(s, creditor) : null;

  // ขายบ้าน/โรงแรมคืนธนาคารครึ่งราคา
  s.props.forEach((pr, i) => {
    if (pr.owner !== id || pr.houses === 0) return;
    const cost = square(i).houseCost as number;
    p.cash += (cost / 2) * pr.houses;
    if (pr.houses === 5) s.hotelSupply++;
    else s.houseSupply += pr.houses;
    pr.houses = 0;
  });

  if (owed && !owed.bankrupt) {
    owed.cash += p.cash;
    owed.jailCards.push(...p.jailCards);
    s.props.forEach((pr) => {
      if (pr.owner === id) pr.owner = owed.id;
    });
  } else {
    for (const d of p.jailCards) returnJailCard(s, d);
    s.props.forEach((pr) => {
      if (pr.owner !== id) return;
      pr.owner = null;
      pr.mortgaged = false;
    });
  }
  p.cash = 0;
  p.jailCards = [];
  p.bankrupt = true;
  p.inJail = false;
  if (s.blockade?.owner === id) s.blockade = null;
  if (s.trap?.owner === id) s.trap = null;
  s.eliminated.push(id);
  ev.push({ t: 'bankrupt', player: id, to: owed && !owed.bankrupt ? owed.id : null });

  if (s.trade && (s.trade.from === id || s.trade.to === id)) {
    ev.push({ t: 'tradeEnded', from: s.trade.from, to: s.trade.to, why: 'void' });
    s.trade = null;
  }

  const left = alive(s);
  if (left.length <= 1) {
    s.phase = { t: 'over' };
    s.winner = left[0]?.id ?? null;
    ev.push({ t: 'gameOver', winner: s.winner });
    return;
  }

  if (s.phase.t === 'debt' && s.phase.creditor === id) s.phase.creditor = null;

  if (s.phase.t === 'auction' && s.phase.order.includes(id)) {
    const a = s.phase;
    const wasTurn = a.turn === id;
    a.active = a.active.filter((x) => x !== id);
    if (a.bidder === id) {
      a.bid = 0;
      a.bidder = null;
    }
    return settleAuction(s, ev, id, wasTurn);
  }
  if (s.phase.t === 'rent' && s.phase.owner === id && id !== s.current) return afterLanding(s, ev);
  if (id === s.current) nextTurn(s, ev);
}

// ---------- auction ----------

function settleAuction(s: GameState, ev: GameEvent[], lastActor: number, advance: boolean): void {
  const a = s.phase as Extract<Phase, { t: 'auction' }>;
  if (a.active.length === 0) {
    ev.push({ t: 'auctionEnd', square: a.square, winner: null, price: 0 });
    return afterLanding(s, ev);
  }
  if (a.bidder !== null && a.active.length === 1 && a.active[0] === a.bidder) {
    const w = P(s, a.bidder);
    w.cash -= a.bid;
    prop(s, a.square).owner = w.id;
    ev.push({ t: 'auctionEnd', square: a.square, winner: w.id, price: a.bid });
    ev.push({ t: 'buy', player: w.id, square: a.square, price: a.bid });
    return afterLanding(s, ev);
  }
  if (!advance) return;
  const from = a.order.indexOf(lastActor);
  for (let k = 1; k <= a.order.length; k++) {
    const cand = a.order[(from + k) % a.order.length] as number;
    if (a.active.includes(cand)) {
      a.turn = cand;
      return;
    }
  }
}

// ---------- buildings / mortgage ----------

function ownedProperty(s: GameState, p: PlayerState, i: number): PropState {
  if (!isOwnable(i)) fail('That square cannot be owned');
  const pr = prop(s, i);
  if (pr.owner !== p.id) fail('You do not own that property');
  return pr;
}

function groupHouses(s: GameState, i: number): number[] {
  return groupSquares(square(i).group as NonNullable<ReturnType<typeof square>['group']>).map((g) => prop(s, g).houses);
}

/** ช่องในชุดสีเดียวกับ i ที่ผู้เล่น id เป็นเจ้าของ */
function ownGroup(s: GameState, id: number, i: number): number[] {
  return groupSquares(square(i).group as NonNullable<ReturnType<typeof square>['group']>).filter((g) => prop(s, g).owner === id);
}

export type BuildBlocker = 'color' | 'set' | 'land' | 'once' | 'mortgaged' | 'hotel' | 'even' | 'cash' | 'supply';
const BUILD_MSG: Record<BuildBlocker, string> = {
  color: 'You can only build on colored properties',
  land: 'Land on a property first: you cannot upgrade at the start of your turn',
  once: 'You can upgrade a landed-on square only once per visit',
  set: 'You need the whole color group, or to land on this property (or on Start), to build',
  mortgaged: 'Unmortgage this property first',
  hotel: 'Already has a hotel',
  even: 'Build evenly across the group',
  cash: 'Not enough cash',
  supply: 'No houses left in the bank',
};

/**
 * เหตุผลที่ id สร้างบ้านบนช่อง i ไม่ได้ (null = ได้).
 * ครบสี: สร้างได้ตามปกติ (เสมอกันทั้งกลุ่ม). ไม่ครบสี: ต้อง "เดินลงช่องนั้นในตานี้" (ต้นตายืนอยู่เฉย ๆ ไม่นับ)
 * หรือเดินลงจุดเริ่มต้นพอดี (อัพเกรดช่องไหนที่เป็นของตัวเองก็ได้) และอัพเกรดได้ครั้งเดียวต่อการลงช่อง
 */
export function buildBlocker(s: GameState, id: number, i: number): BuildBlocker | null {
  const sq = square(i);
  const pr = prop(s, i);
  if (sq.kind !== 'property') return 'color';
  if (pr.owner !== id) return 'set';
  const me = P(s, id);
  const full = ownsGroup(s, id, i);
  if (!full) {
    if (!s.moved) return me.pos === i ? 'land' : 'set';
    if (me.pos !== i && me.pos !== GO_POS) return 'set';
    if (s.upgradeUsed) return 'once';
    if (pr.mortgaged) return 'mortgaged';
  } else if (ownGroup(s, id, i).some((g) => prop(s, g).mortgaged)) return 'mortgaged';
  if (pr.houses >= 5) return 'hotel';
  if (full && pr.houses > Math.min(...ownGroup(s, id, i).map((g) => prop(s, g).houses))) return 'even';
  if (me.cash < buildCost(s, id, i)) return 'cash';
  if (pr.houses === 4 ? s.hotelSupply < 1 : s.houseSupply < 1) return 'supply';
  return null;
}

/** ราคาที่ต้องเสนอซื้อช่องนี้ (ฐาน): ราคาช่อง + บ้านที่ต่อเติม, ครบสีแล้ว x2 */
export function buyoutPrice(s: GameState, i: number): number {
  const sq = square(i);
  const pr = prop(s, i);
  const base = ((sq.price as number | undefined) ?? 0) + pr.houses * ((sq.houseCost as number | undefined) ?? 0);
  return sq.kind === 'property' && pr.owner !== null && ownsGroup(s, pr.owner, i) ? base * 2 : base;
}

function build(s: GameState, ev: GameEvent[], p: PlayerState, i: number): void {
  const pr = ownedProperty(s, p, i);
  const sq = square(i);
  const why = buildBlocker(s, p.id, i);
  if (why === 'supply' && pr.houses === 4) fail('No hotels left in the bank');
  if (why) fail(BUILD_MSG[why]);
  const cost = buildCost(s, p.id, i);
  if (pr.houses === 4) {
    s.hotelSupply--;
    s.houseSupply += 4;
  } else {
    s.houseSupply--;
  }
  if (!ownsGroup(s, p.id, i)) s.upgradeUsed = true;
  p.cash -= cost;
  pr.houses++;
  ev.push({ t: 'build', player: p.id, square: i, level: pr.houses });
}

/** เงินที่ได้เมื่อขายช่อง i ทิ้ง: ครึ่งราคาบ้านทุกหลัง + ครึ่งราคาช่อง */
export function sellValue(s: GameState, i: number): number {
  const sq = square(i);
  return (prop(s, i).houses * ((sq.houseCost as number | undefined) ?? 0)) / 2 + ((sq.mortgage as number | undefined) ?? 0);
}

/** ขายสิ่งปลูกสร้าง = ถอนสิทธิ์ช่องนั้นทิ้งทั้งช่อง: ได้เงินคืน บ้าน/โรงแรมกลับธนาคาร ช่องกลับเป็นของว่าง (ต้องวนมาซื้อใหม่) */
function sellHouse(s: GameState, ev: GameEvent[], p: PlayerState, i: number): void {
  const pr = ownedProperty(s, p, i);
  if (pr.houses === 0) fail('Nothing to sell there');
  const amount = sellValue(s, i);
  if (pr.houses === 5) s.hotelSupply++;
  else s.houseSupply += pr.houses;
  pr.houses = 0;
  pr.owner = null;
  pr.mortgaged = false;
  p.cash += amount;
  ev.push({ t: 'sellHouse', player: p.id, square: i, level: 0, amount });
}

function mortgage(s: GameState, ev: GameEvent[], p: PlayerState, i: number): void {
  const pr = ownedProperty(s, p, i);
  if (pr.mortgaged) fail('Already mortgaged');
  if (groupHouses(s, i).some((h) => h > 0)) fail('Sell every building in the group first');
  pr.mortgaged = true;
  p.cash += square(i).mortgage as number;
  ev.push({ t: 'mortgage', player: p.id, square: i, amount: square(i).mortgage as number });
}

export const unmortgageCost = (i: number): number => Math.ceil((square(i).mortgage as number) * UNMORTGAGE_RATE);

function unmortgage(s: GameState, ev: GameEvent[], p: PlayerState, i: number): void {
  const pr = ownedProperty(s, p, i);
  if (!pr.mortgaged) fail('Not mortgaged');
  const cost = unmortgageCost(i);
  if (p.cash < cost) fail('Not enough cash');
  p.cash -= cost;
  pr.mortgaged = false;
  ev.push({ t: 'unmortgage', player: p.id, square: i, amount: cost });
}

// ---------- trade ----------

const isCount = (n: number) => Number.isInteger(n) && n >= 0;

function checkTrade(s: GameState, t: Trade): void {
  const from = P(s, t.from);
  const to = P(s, t.to);
  if (from.bankrupt || to.bankrupt) fail('Player is out of the game');
  if (t.from === t.to) fail('Cannot trade with yourself');
  for (const side of [t.give, t.get]) {
    if (!isCount(side.cash) || !isCount(side.jailCards)) fail('Invalid trade amounts');
    if (new Set(side.props).size !== side.props.length) fail('Duplicate property in trade');
  }
  if (t.give.cash > from.cash || t.get.cash > to.cash) fail('Not enough cash for that trade');
  if (t.give.jailCards > from.jailCards.length || t.get.jailCards > to.jailCards.length) fail('Not enough jail cards');
  const emptySide = (x: TradeSide) => x.cash === 0 && x.jailCards === 0 && x.props.length === 0;
  if (emptySide(t.give) && emptySide(t.get)) fail('Empty trade');
  const checkProps = (list: number[], owner: number) => {
    for (const i of list) {
      if (!isOwnable(i)) fail('That square cannot be traded');
      if (prop(s, i).owner !== owner) fail('Trade includes a property the player does not own');
    }
  };
  checkProps(t.give.props, t.from);
  checkProps(t.get.props, t.to);
}

const mortgageFee = (s: GameState, props: number[]): number =>
  props.reduce((sum, i) => sum + (prop(s, i).mortgaged ? Math.ceil((square(i).mortgage as number) * 0.1) : 0), 0);

function propose(s: GameState, ev: GameEvent[], by: number, to: number, give: TradeSide, get: TradeSide): void {
  const t: Trade = {
    from: by,
    to,
    give: { cash: give.cash, props: [...give.props], jailCards: give.jailCards },
    get: { cash: get.cash, props: [...get.props], jailCards: get.jailCards },
  };
  checkTrade(s, t);
  s.trade = t;
  ev.push({ t: 'tradeProposed', from: by, to });
}

function tradeResponse(s: GameState, ev: GameEvent[], a: Extract<Action, { t: 'acceptTrade' | 'rejectTrade' | 'cancelTrade' }>): void {
  const t = s.trade as Trade;
  if (a.t === 'cancelTrade') {
    if (a.by !== t.from) fail('Only the proposer can cancel');
    s.trade = null;
    ev.push({ t: 'tradeEnded', from: t.from, to: t.to, why: 'cancelled' });
    return;
  }
  if (a.by !== t.to) fail('Only the other player can answer');
  if (a.t === 'rejectTrade') {
    s.trade = null;
    ev.push({ t: 'tradeEnded', from: t.from, to: t.to, why: 'rejected' });
    return;
  }

  checkTrade(s, t); // สถานะอาจเปลี่ยนตั้งแต่ propose: ถ้าใช้ไม่ได้ ผู้ตอบ reject / ผู้เสนอ cancel ได้
  const from = P(s, t.from);
  const to = P(s, t.to);
  // ผู้รับทรัพย์สินที่จำนองอยู่ ต้องจ่ายค่าธรรมเนียม 10% ให้ธนาคารทันที
  const feeFrom = mortgageFee(s, t.get.props);
  const feeTo = mortgageFee(s, t.give.props);
  if (from.cash - t.give.cash + t.get.cash < feeFrom) fail(`${t.from} cannot afford the mortgage fee`);
  if (to.cash - t.get.cash + t.give.cash < feeTo) fail('You cannot afford the mortgage fee');

  from.cash += t.get.cash - t.give.cash - feeFrom;
  to.cash += t.give.cash - t.get.cash - feeTo;
  for (const i of t.give.props) prop(s, i).owner = t.to;
  for (const i of t.get.props) prop(s, i).owner = t.from;
  to.jailCards.push(...from.jailCards.splice(from.jailCards.length - t.give.jailCards, t.give.jailCards));
  from.jailCards.push(...to.jailCards.splice(to.jailCards.length - t.get.jailCards, t.get.jailCards));
  if (feeFrom > 0) ev.push({ t: 'pay', from: t.from, to: null, amount: feeFrom, reason: 'fee' });
  if (feeTo > 0) ev.push({ t: 'pay', from: t.to, to: null, amount: feeTo, reason: 'fee' });
  s.trade = null;
  ev.push({ t: 'tradeDone', from: t.from, to: t.to });
}
