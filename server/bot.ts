// บอท: เล่นแทนที่นั่งบอท (dev), คนที่ออกกลางเกม หรือคนที่ AFK. ฟังก์ชันบริสุทธิ์ (state → action) + หน่วยความจำเล็ก ๆ ต่อห้อง
import { groupSquares, square } from '../shared/board.ts';
import { buildBlocker, unmortgageCost } from '../shared/rules.ts';
import type { Action, GameState, Trade, TradeSide } from '../shared/types.ts';

const RESERVE_BUY = 100; // เงินสำรองหลังซื้อ
const RESERVE_BUILD = 150;
const RESERVE_TRADE = 150;
const TRADE_COOLDOWN_TURNS = 8; // บอทเสนอเทรดซ้ำได้ทุก ๆ 8 ตา (ประมาณสองรอบโต๊ะ) กันเสนอวนไม่จบ

/** ความจำของบอททั้งห้อง (Room ถือไว้, เริ่มใหม่ทุกเกม) */
export interface BotMemory {
  lastProposeTurn: Record<number, number>;
}
export const newBotMemory = (): BotMemory => ({ lastProposeTurn: {} });

const owned = (s: GameState, id: number) => s.props.flatMap((pr, i) => (pr.owner === id ? [i] : []));
const priceOf = (i: number) => (square(i).price as number | undefined) ?? 0;
const groupOf = (i: number) => groupSquares(square(i).group!);
const isColor = (i: number) => square(i).kind === 'property';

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

export function chooseAction(s: GameState, by: number, mem: BotMemory = newBotMemory()): Action {
  const p = s.players.find((x) => x.id === by);
  if (!p) return { t: 'forfeit', by };
  if (s.trade) {
    if (s.trade.from === by) return { t: 'cancelTrade', by };
    return tradeGain(s, s.trade, by) > 20 ? { t: 'acceptTrade', by } : { t: 'rejectTrade', by };
  }

  switch (s.phase.t) {
    case 'roll':
      if (p.inJail && p.jailCards.length > 0) return { t: 'useJailCard', by };
      if (p.inJail && p.cash > 300) return { t: 'payJail', by };
      return { t: 'roll', by };

    case 'buy': {
      const price = priceOf(s.phase.square);
      const sq = square(s.phase.square);
      const mine = groupSquares(sq.group!).filter((g) => s.props[g]?.owner === by).length;
      const reserve = mine > 0 ? 30 : RESERVE_BUY; // ต่อชุดที่ถืออยู่แล้ว ยอมเหลือเงินน้อยลง
      return p.cash - price >= reserve ? { t: 'buy', by } : { t: 'decline', by };
    }

    case 'rent':
      return { t: 'payRent', by };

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
      const maxHouses = (i: number) => Math.max(...groupSquares(square(i).group!).filter((g) => s.props[g]!.owner === by).map((g) => s.props[g]!.houses));
      const sell = mine.find((i) => s.props[i]!.houses > 0 && s.props[i]!.houses === maxHouses(i) && !(s.props[i]!.houses === 5 && s.houseSupply < 4));
      if (sell !== undefined) return { t: 'sellHouse', by, square: sell };
      const mortgage = mine.find((i) => !s.props[i]!.mortgaged && !groupSquares(square(i).group!).some((g) => s.props[g]!.houses > 0));
      if (mortgage !== undefined) return { t: 'mortgage', by, square: mortgage };
      return { t: 'bankrupt', by };
    }

    case 'end': {
      const offer = proposeTrade(s, by, p.cash, mem);
      if (offer) return offer;
      const mine = owned(s, by);
      const buildable = mine.find((i) => buildBlocker(s, by, i) === null && p.cash - (square(i).houseCost as number) >= RESERVE_BUILD);
      if (buildable !== undefined) return { t: 'build', by, square: buildable };
      const lift = mine.find((i) => s.props[i]!.mortgaged && p.cash - unmortgageCost(i) >= RESERVE_BUILD);
      if (lift !== undefined) return { t: 'unmortgage', by, square: lift };
      return { t: 'endTurn', by };
    }

    default:
      return { t: 'forfeit', by };
  }
}
