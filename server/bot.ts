// บอท: เล่นแทนที่นั่งบอท (dev), คนที่ออกกลางเกม หรือคนที่ AFK. ฟังก์ชันบริสุทธิ์ (state → action) + หน่วยความจำเล็ก ๆ ต่อห้อง
import { JAIL_POS, groupSquares, square } from '../shared/board.ts';
import { cardOf } from '../shared/cards.ts';
import { THIEF_AMOUNT } from '../shared/dice.ts';
import { BOARD_SIZE } from '../shared/board.ts';
import { GO_SALARY, buildBlocker, buildCost, buyPrice, buyoutPrice, jailFine, netWorth, railTargets, rentFor, skillBlocker, skillTargets, unmortgageCost } from '../shared/rules.ts';
import type { Action, DeckName, GameState, Trade, TradeSide } from '../shared/types.ts';

const RESERVE_BUY = 100; // เงินสำรองหลังซื้อ
const RESERVE_BUILD = 150;
const RESERVE_TRADE = 150;
const SHIELD_MIN_RENT = 100; // shield: ใช้เมื่อค่าเช่าที่ต้องจ่ายตั้งแต่เท่านี้ขึ้นไป
const TWIN_MIN_CASH = 400; // twin: ทอยเบิ้ลเพิ่มเมื่อมีเงินพอรับความเสี่ยง (ติดคุกอยู่ = ใช้เพื่อออกคุกเสมอ)
const LOADED_MIN_EDGE = 50; // loaded: เลือกแต้มเมื่อดีกว่าทอยเฉย ๆ อย่างน้อยเท่านี้ (หน่วยคะแนนด้านล่าง)
const SWAP_MIN_SCORE = 80; // swap: สลับเมื่อช่องของคู่แข่งดีพอ
const BLOCKADE_MIN_RENT = 100; // blockade: ปิดช่องคู่แข่งที่ค่าเช่าตั้งแต่เท่านี้ ในระยะทอยถึง (2-12 ช่องข้างหน้า)
const TRAP_AHEAD = 7; // trap: วางห่างจากคู่แข่งคนถัดไป 7 ช่อง (ผลรวมเต๋าที่ออกบ่อยสุด)
const RAIL_MIN_EDGE = 15; // rail: นั่งรถไฟเมื่อคะแนนช่องที่คาดว่าจะไปลงดีขึ้นอย่างน้อยเท่านี้
const BUYOUT_COOLDOWN_TURNS = 6; // เสนอซื้อช่องที่ลงอยู่ซ้ำได้ทุก ๆ 6 ตา
const TRADE_COOLDOWN_TURNS = 8; // บอทเสนอเทรดซ้ำได้ทุก ๆ 8 ตา (ประมาณสองรอบโต๊ะ) กันเสนอวนไม่จบ

/** ความจำของบอททั้งห้อง (Room ถือไว้, เริ่มใหม่ทุกเกม) */
export interface BotMemory {
  lastProposeTurn: Record<number, number>;
  /** ตาล่าสุดที่บอทเสนอซื้อช่องที่ลงอยู่ (phase rent) */
  lastBuyoutTurn: Record<number, number>;
}
export const newBotMemory = (): BotMemory => ({ lastProposeTurn: {}, lastBuyoutTurn: {} });

const owned = (s: GameState, id: number) => s.props.flatMap((pr, i) => (pr.owner === id ? [i] : []));
const priceOf = (i: number) => (square(i).price as number | undefined) ?? 0;
const groupOf = (i: number) => groupSquares(square(i).group!);
const isColor = (i: number) => square(i).kind === 'property';
const fullSet = (s: GameState, id: number, i: number) => groupSquares(square(i).group!).every((g) => s.props[g]!.owner === id);
/** มูลค่าของช่องที่ผู้เล่นจะเสียถ้าขายทิ้ง: ราคา + บ้านที่ต่อเติม */
const worthOf = (s: GameState, i: number) => priceOf(i) + s.props[i]!.houses * ((square(i).houseCost as number | undefined) ?? 0);

// ---------- ประเมินเทรด ----------

/** กำไรสุทธิ (หน่วยเงิน) ของการยอมรับเทรดนี้ ในมุมของ `me` */
export function tradeGain(s: GameState, t: Trade, me: number): number {
  const other = t.from === me ? t.to : t.from;
  const receive: TradeSide = t.to === me ? t.give : t.get;
  const send: TradeSide = t.to === me ? t.get : t.give;
  const worth = (side: TradeSide) =>
    side.cash + side.jailCards * 50 + side.props.reduce((sum, i) => sum + priceOf(i) * (s.props[i]!.mortgaged ? 0.6 : 1) + s.props[i]!.houses * ((square(i).houseCost as number | undefined) ?? 0), 0);

  // เจ้าของหลังเทรด → ดูว่าใครครบชุดสีเพิ่ม/เสียชุด
  const after = s.props.map((pr) => pr.owner);
  for (const i of receive.props) after[i] = me;
  for (const i of send.props) after[i] = other;
  let bonus = 0;
  const groups = new Set([...receive.props, ...send.props].map((i) => square(i).group!));
  for (const g of groups) {
    const sq = groupSquares(g);
    const weight = isColor(sq[0]!) ? 1 : 0.35; // รถไฟ/สาธารณูปโภค ค่าน้อยกว่าชุดสี
    const total = sq.reduce((sum, i) => sum + priceOf(i), 0);
    const full = (who: number, owners: (number | null)[]) => sq.every((i) => owners[i] === who);
    const before = s.props.map((pr) => pr.owner);
    if (!full(me, before) && full(me, after)) bonus += 0.6 * total * weight;
    if (full(me, before) && !full(me, after)) bonus -= 0.6 * total * weight;
    if (!full(other, before) && full(other, after)) bonus -= 0.5 * total * weight; // ไม่ยกชุดให้คู่แข่งง่าย ๆ
  }
  return worth(receive) - worth(send) + bonus;
}

/** คะแนนคร่าว ๆ ของการไปลงช่อง pos ในมุม by (บวก = ดี): ช่องว่างที่ซื้อไหว +, ช่องคนอื่น −ค่าเช่า, ภาษี/เข้าคุกลบ */
function landScore(s: GameState, by: number, pos: number, cash: number): number {
  const sq = square(pos);
  const pr = s.props[pos]!;
  switch (sq.kind) {
    case 'gotojail':
    case 'jail':
      return -150;
    case 'tax':
      return -(sq.amount ?? 0);
    case 'go':
      return 40;
    case 'property':
    case 'railroad':
    case 'utility':
      if (pr.owner === null) return cash - buyPrice(s, by, pos) >= RESERVE_BUY ? 80 : 0;
      if (pr.owner === by || pr.mortgaged) return 0;
      return -rentFor(s, pos, 7);
    default:
      return 0;
  }
}

/** อัพเกรดที่คุ้มสุดในจังหวะนี้ (engine ตัดสินว่าช่องไหนได้: ช่องที่เพิ่งลง หรือทุกช่องถ้าลง Go พอดี): ชุดสีครบก่อน แล้วช่องที่บ้านน้อยสุด */
function upgradeIfWorth(s: GameState, by: number, cash: number): Action | null {
  const best = owned(s, by)
    .filter((i) => buildBlocker(s, by, i) === null && cash - buildCost(s, by, i) >= RESERVE_BUILD)
    .sort((x, y) => Number(fullSet(s, by, y)) - Number(fullSet(s, by, x)) || s.props[x]!.houses - s.props[y]!.houses || priceOf(y) - priceOf(x))[0];
  return best === undefined ? null : { t: 'build', by, square: best };
}

/** ลูกเต๋าแบบกดใช้ (ใช้ซ้ำได้พร้อมคูลดาวน์): คืน action ถ้าถึงเวลาใช้ — ผ่าน skillBlocker/skillTargets ของ engine เสมอ กัน action ถูกปฏิเสธ */
function useSkillIfWorth(s: GameState, by: number): Action | null {
  const p = s.players.find((x) => x.id === by);
  if (!p || skillBlocker(s, by) !== null) return null;
  const richest = () => [...skillTargets(s, by)].sort((a, b) => s.players.find((x) => x.id === b)!.cash - s.players.find((x) => x.id === a)!.cash)[0];
  switch (p.dice) {
    case 'shield':
      return s.phase.t === 'rent' && s.phase.amount >= SHIELD_MIN_RENT ? { t: 'useSkill', by } : null;
    case 'twin':
      return p.inJail || p.cash >= TWIN_MIN_CASH ? { t: 'useSkill', by } : null;
    case 'loaded': {
      if (p.inJail) return null;
      // แต้มลูกแรก v (อีกลูกสุ่ม 1-6): คะแนนเฉลี่ยของช่องที่จะไปลง เทียบกับทอยเฉย ๆ
      const avg = (v: number) => {
        let sum = 0;
        for (let d = 1; d <= 6; d++) {
          const to = p.pos + v + d;
          sum += landScore(s, by, to % BOARD_SIZE, p.cash) + (to >= BOARD_SIZE ? GO_SALARY : 0);
        }
        return sum / 6;
      };
      const scores = [1, 2, 3, 4, 5, 6].map((v) => ({ v, sc: avg(v) }));
      const base = scores.reduce((t, x) => t + x.sc, 0) / 6;
      const best = scores.reduce((m, x) => (x.sc > m.sc ? x : m));
      return best.sc - base >= LOADED_MIN_EDGE ? { t: 'useSkill', by, target: best.v } : null;
    }
    case 'swap': {
      const best = skillTargets(s, by)
        .map((id) => ({ id, sc: landScore(s, by, s.players.find((x) => x.id === id)!.pos, p.cash) }))
        .sort((a, b) => b.sc - a.sc)[0];
      return best && best.sc >= SWAP_MIN_SCORE ? { t: 'useSkill', by, target: best.id } : null;
    }
    case 'frost': {
      // หยุดผู้นำ: เป้าหมายคือคนที่มั่งคั่งสุด (ต้องรวยกว่าเรา) ใช้ตอนท้ายตา
      if (s.phase.t !== 'end') return null;
      const lead = [...skillTargets(s, by)].sort((a, b) => netWorth(s, b) - netWorth(s, a))[0];
      return lead !== undefined && netWorth(s, lead) > netWorth(s, by) ? { t: 'useSkill', by, target: lead } : null;
    }
    case 'thief': {
      if (s.phase.t !== 'end') return null;
      const rich = richest();
      return rich !== undefined && s.players.find((x) => x.id === rich)!.cash >= THIEF_AMOUNT * 1.5 ? { t: 'useSkill', by, target: rich } : null;
    }
    case 'blockade': {
      // ก่อนทอย: ปิดช่องคู่แข่งที่แพงสุดในระยะ 2-12 ช่องข้างหน้า
      if (s.phase.t !== 'roll' || p.inJail) return null;
      const best = skillTargets(s, by)
        .filter((i) => {
          const d = (i - p.pos + BOARD_SIZE) % BOARD_SIZE;
          return d >= 2 && d <= 12;
        })
        .map((i) => ({ i, rent: rentFor(s, i, 7) }))
        .sort((a, b) => b.rent - a.rent)[0];
      return best && best.rent >= BLOCKADE_MIN_RENT ? { t: 'useSkill', by, target: best.i } : null;
    }
    case 'trap': {
      // ท้ายตา: วางกับดักข้างหน้าคู่แข่งคนถัดไป (ช่องที่วางไม่ได้ = ขยับไปช่องถัดไป)
      if (s.phase.t !== 'end') return null;
      const k = s.players.findIndex((x) => x.id === by);
      const next = [1, 2, 3, 4, 5, 6, 7, 8].map((j) => s.players[(k + j) % s.players.length]!).find((x) => x.id !== by && !x.bankrupt);
      if (!next) return null;
      // วางอยู่แล้วและยังอยู่ข้างหน้าคู่แข่งคนถัดไปในระยะเต๋า = ไม่ต้องย้าย
      if (s.trap?.owner === by) {
        const d = (s.trap.square - next.pos + BOARD_SIZE) % BOARD_SIZE;
        if (d >= 2 && d <= 12) return null;
      }
      const ok = new Set(skillTargets(s, by));
      for (let j = 0; j < BOARD_SIZE; j++) {
        const sq = (next.pos + TRAP_AHEAD + j) % BOARD_SIZE;
        if (ok.has(sq)) return { t: 'useSkill', by, target: sq };
      }
      return null;
    }
    default:
      return null;
  }
}

/** บอทเสนอเทรดซื้อทรัพย์สินชิ้นสุดท้ายของชุดสีที่ตัวเองเกือบครบ (ถ้าเข้าเงื่อนไข) */
function proposeTrade(s: GameState, by: number, cash: number, mem: BotMemory): Action | null {
  const last = mem.lastProposeTurn[by];
  if (last !== undefined && s.turn - last < TRADE_COOLDOWN_TURNS) return null;
  const mine = owned(s, by);
  const seen = new Set<string>();
  for (const i of mine) {
    if (!isColor(i)) continue;
    const g = square(i).group!;
    if (seen.has(g)) continue;
    seen.add(g);
    const sq = groupSquares(g);
    const missing = sq.filter((x) => s.props[x]!.owner !== by);
    if (missing.length !== 1) continue;
    const target = missing[0]!;
    const holder = s.props[target]!.owner;
    if (holder === null || s.players.find((p) => p.id === holder)?.bankrupt) continue;
    if (sq.some((x) => s.props[x]!.houses > 0 || s.props[x]!.mortgaged)) continue;
    const offer = Math.min(cash - RESERVE_TRADE, Math.round((priceOf(target) * 2.5) / 10) * 10);
    if (offer < priceOf(target)) continue;
    mem.lastProposeTurn[by] = s.turn;
    return {
      t: 'propose',
      by,
      to: holder,
      give: { cash: offer, props: [], jailCards: 0 },
      get: { cash: 0, props: [target], jailCards: 0 },
    };
  }
  return null;
}

/**
 * ลงช่องสีของคู่แข่งที่ทำให้เราครบชุดสีถ้าได้มา: เสนอซื้อช่องนั้น (×2 ของราคาฐานถ้าเงินพอ ไม่งั้น ×1.5) แทนการจ่ายค่าเช่าเฉย ๆ
 * (เจ้าของตอบรับ = ไม่เสียค่าเช่า, ปฏิเสธ = จ่ายค่าเช่าต่อ ไม่เสียอะไรเพิ่ม). มี cooldown กันเสนอซ้ำในตาเดียว/ติดกัน
 */
function proposeBuyout(s: GameState, by: number, cash: number, mem: BotMemory): Action | null {
  if (s.phase.t !== 'rent') return null;
  const { square: i, owner } = s.phase;
  if (!isColor(i)) return null;
  const last = mem.lastBuyoutTurn[by];
  if (last !== undefined && s.turn - last < BUYOUT_COOLDOWN_TURNS) return null;
  const holder = s.players.find((p) => p.id === owner);
  if (!holder || holder.bankrupt) return null;
  if (!groupOf(i).every((g) => g === i || s.props[g]!.owner === by)) return null; // ซื้อแล้วต้องครบชุด
  const base = buyoutPrice(s, i);
  const amount = [2, 1.5].map((m) => Math.round((base * m) / 10) * 10).find((amt) => cash - amt >= RESERVE_TRADE);
  if (amount === undefined) return null;
  mem.lastBuyoutTurn[by] = s.turn;
  return { t: 'propose', by, to: owner, give: { cash: amount, props: [], jailCards: 0 }, get: { cash: 0, props: [i], jailCards: 0 } };
}

/** คะแนนคร่าว ๆ ของไพ่ (oracle เลือกใบที่คะแนนสูงกว่า): เงินเข้า/ออกตรง ๆ, ย้ายไปช่องไหน = landScore + เงินเดือน Go */
function cardScore(s: GameState, by: number, deck: DeckName, id: number, cash: number): number {
  const e = cardOf(deck, id).effect;
  const me = s.players.find((p) => p.id === by)!;
  const others = s.players.filter((p) => !p.bankrupt && p.id !== by);
  const goTo = (to: number, passGo: boolean) => landScore(s, by, to, cash) + (passGo && to < me.pos ? GO_SALARY : 0);
  switch (e.k) {
    case 'collect':
      return e.amount;
    case 'pay':
      return -e.amount;
    case 'collectEach':
      return others.reduce((sum, o) => sum + Math.min(o.cash, e.amount), 0);
    case 'payEach':
      return -e.amount * others.length;
    case 'repairs':
      return -s.props.reduce((sum, pr) => sum + (pr.owner === by ? (pr.houses === 5 ? e.hotel : pr.houses * e.house) : 0), 0);
    case 'jail':
      return me.pos === JAIL_POS ? -100 : -150;
    case 'jailCard':
      return 50;
    case 'advance':
      return e.to === 0 ? GO_SALARY + 40 : goTo(e.to, true);
    case 'back':
      return goTo((me.pos - e.steps + BOARD_SIZE) % BOARD_SIZE, false);
    case 'nearest':
      return -40; // ไปช่องที่มักเป็นของคนอื่นและเสียค่าเช่าแพงขึ้น
    default:
      return 0;
  }
}

/** useSkills=false: คนจริงที่หมดเวลา (AFK) บอทเล่นแทนได้ แต่ห้ามเผาความสามารถที่ผู้เล่นเก็บไว้ */
export function chooseAction(s: GameState, by: number, mem: BotMemory = newBotMemory(), useSkills = true): Action {
  const p = s.players.find((x) => x.id === by);
  if (!p) return { t: 'forfeit', by };
  if (s.trade) {
    if (s.trade.from === by) return { t: 'cancelTrade', by };
    return tradeGain(s, s.trade, by) > 20 ? { t: 'acceptTrade', by } : { t: 'rejectTrade', by };
  }

  switch (s.phase.t) {
    case 'roll': {
      // ทอยได้ดับเบิล: ตายังไม่จบ ต้องอัพเกรดช่องที่เพิ่งลงก่อนทอยต่อ ไม่งั้นเสียสิทธิ์
      const upgrade = upgradeIfWorth(s, by, p.cash);
      if (upgrade) return upgrade;
      const skill = useSkills ? useSkillIfWorth(s, by) : null;
      if (skill) return skill;
      if (p.inJail && p.jailCards.length > 0) return { t: 'useJailCard', by };
      if (p.inJail && (jailFine(s, by) === 0 || p.cash > 300)) return { t: 'payJail', by };
      return { t: 'roll', by };
    }

    case 'buy': {
      const price = buyPrice(s, by, s.phase.square);
      const sq = square(s.phase.square);
      const mine = groupSquares(sq.group!).filter((g) => s.props[g]?.owner === by).length;
      const reserve = mine > 0 ? 30 : RESERVE_BUY; // ต่อชุดที่ถืออยู่แล้ว ยอมเหลือเงินน้อยลง
      if (p.cash - price >= reserve) return { t: 'buy', by };
      // ไม่ซื้อเอง: เปิดประมูลให้คนอื่น (บอทอื่นอาจซื้อ) ยกเว้นไม่มีเงินเหลือพอจะประมูลเลย
      return p.cash >= 20 ? { t: 'auction', by } : { t: 'decline', by };
    }

    case 'rail': {
      // นั่งรถไฟเมื่อจุดปลายทางทำให้ทอยครั้งหน้าดีขึ้นพอ (หลบค่าเช่าคู่แข่ง/เข้าใกล้ช่องที่ซื้อได้/Go)
      const from = s.phase.square;
      const avg = (pos: number) => {
        let sum = 0;
        for (let d = 2; d <= 12; d++) {
          const to = pos + d;
          sum += (6 - Math.abs(7 - d)) * (landScore(s, by, to % BOARD_SIZE, p.cash) + (to >= BOARD_SIZE ? GO_SALARY : 0));
        }
        return sum / 36;
      };
      const here = avg(from);
      const best = railTargets(s, by, from)
        .map((to) => ({ to, sc: avg(to) }))
        .sort((a, b) => b.sc - a.sc)[0];
      return best && best.sc - here >= RAIL_MIN_EDGE ? { t: 'ride', by, to: best.to } : { t: 'skipRail', by };
    }

    case 'fate':
      return { t: 'rollFate', by };

    case 'oracle': {
      const { deck, cards } = s.phase;
      const [a, b] = cards.map((id) => cardScore(s, by, deck, id, p.cash));
      return { t: 'pickCard', by, index: (b as number) > (a as number) ? 1 : 0 };
    }

    case 'rent':
      // AFK (คนจริง) จ่ายค่าเช่าเฉย ๆ ไม่ใช้สกิล/ไม่เสนอซื้อแทนเจ้าของ
      return (useSkills ? (useSkillIfWorth(s, by) ?? proposeBuyout(s, by, p.cash, mem)) : null) ?? { t: 'payRent', by };

    case 'auction': {
      const sq = square(s.phase.square);
      const mine = groupSquares(sq.group!).filter((g) => s.props[g]?.owner === by).length;
      const value = Math.floor((sq.price as number) * (mine > 0 ? 1.3 : 0.9));
      const next = s.phase.bid + Math.max(1, Math.round((sq.price as number) / 20));
      return next <= Math.min(value, p.cash - 100) ? { t: 'bid', by, amount: next } : { t: 'pass', by };
    }

    case 'debt': {
      if (p.cash >= s.phase.amount) return { t: 'payDebt', by };
      const mine = owned(s, by);
      const groupHasHouses = (i: number) => groupSquares(square(i).group!).some((g) => s.props[g]!.houses > 0);
      // ช่องที่ถือไว้เป็นชุดสี (ถือ ≥ 2 ช่องของกลุ่ม) สำคัญกว่าช่องเดี่ยว: ปล่อยช่องเดี่ยวก่อน
      const keep = (i: number) => (groupSquares(square(i).group!).filter((g) => s.props[g]!.owner === by).length >= 2 ? 1 : 0);
      // 1) จำนอง (ยังเป็นเจ้าของอยู่): ช่องเดี่ยวก่อน แล้วค่อยช่องที่อยู่ในชุด; ในกลุ่มเดียวกันเอาที่ได้เงินมากก่อน (ทำน้อยครั้ง)
      const mortgageable = mine
        .filter((i) => !s.props[i]!.mortgaged && !groupHasHouses(i))
        .sort((x, y) => keep(x) - keep(y) || (square(y).mortgage as number) - (square(x).mortgage as number));
      if (mortgageable[0] !== undefined) return { t: 'mortgage', by, square: mortgageable[0] };
      // 2) ขายสิ่งปลูกสร้าง = เสียช่องนั้นทั้งช่อง: เลือกช่องที่เสียมูลค่าน้อยสุดก่อน
      const sellable = mine.filter((i) => s.props[i]!.houses > 0).sort((x, y) => worthOf(s, x) - worthOf(s, y));
      if (sellable[0] !== undefined) return { t: 'sellHouse', by, square: sellable[0] };
      return { t: 'bankrupt', by };
    }

    case 'end': {
      const offer = proposeTrade(s, by, p.cash, mem);
      if (offer) return offer;
      const upgrade = upgradeIfWorth(s, by, p.cash);
      if (upgrade) return upgrade;
      const mine = owned(s, by);
      const lift = mine.find((i) => s.props[i]!.mortgaged && p.cash - unmortgageCost(i) >= RESERVE_BUILD);
      if (lift !== undefined) return { t: 'unmortgage', by, square: lift };
      return (useSkills ? useSkillIfWorth(s, by) : null) ?? { t: 'endTurn', by };
    }

    default:
      return { t: 'forfeit', by };
  }
}
