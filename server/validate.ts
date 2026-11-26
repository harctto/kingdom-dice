import type { ClientMsg, GameActionMsg, JoinMode, RoomOpts } from '../shared/protocol.ts';
import { DICE_IDS } from '../shared/dice.ts';
import { isEmote } from '../shared/emotes.ts';
import type { DiceId, TradeSide } from '../shared/types.ts';

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isInt = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v);

function parseOpts(v: unknown): Partial<RoomOpts> | undefined {
  if (!isObj(v)) return undefined;
  const out: Partial<RoomOpts> = {};
  if (isInt(v.seats)) out.seats = v.seats;
  if (typeof v.isPublic === 'boolean') out.isPublic = v.isPublic;
  return out;
}

const SQUARE = (v: unknown): v is number => isInt(v) && v >= 0 && v < 40;

function parseSide(v: unknown): TradeSide | null {
  if (!isObj(v) || !isInt(v.cash) || v.cash < 0 || !isInt(v.jailCards) || v.jailCards < 0 || v.jailCards > 4) return null;
  if (!Array.isArray(v.props) || v.props.length > 28 || !v.props.every(SQUARE)) return null;
  return { cash: v.cash, jailCards: v.jailCards, props: [...(v.props as number[])] };
}

/** ตรวจ action ของเกม (ไม่มี `by`: server ใส่เอง) */
function parseAction(a: unknown): GameActionMsg | null {
  if (!isObj(a) || typeof a.t !== 'string') return null;
  switch (a.t) {
    case 'roll':
    case 'payJail':
    case 'useJailCard':
    case 'buy':
    case 'decline':
    case 'auction':
    case 'pass':
    case 'payDebt':
    case 'payRent':
    case 'bankrupt':
    case 'endTurn':
    case 'acceptTrade':
    case 'rejectTrade':
    case 'cancelTrade':
    case 'forfeit':
    case 'rollFate':
      return { t: a.t };
    case 'skipRail':
      return { t: 'skipRail' };
    case 'pickCard':
      return a.index === 0 || a.index === 1 ? { t: 'pickCard', index: a.index } : null;
    case 'ride':
      return SQUARE(a.to) ? { t: 'ride', to: a.to } : null;
    case 'bid':
      return isInt(a.amount) && a.amount >= 0 && a.amount <= 1_000_000 ? { t: 'bid', amount: a.amount } : null;
    case 'build':
    case 'sellHouse':
    case 'mortgage':
    case 'unmortgage':
      return SQUARE(a.square) ? { t: a.t, square: a.square } : null;
    case 'useSkill':
      if (a.target === undefined) return { t: 'useSkill' };
      // target = id ผู้เล่น / แต้ม 1-6 / ช่อง 0-39 (engine ตรวจความถูกต้องอีกที)
      return isInt(a.target) && a.target >= 0 && a.target < 40 ? { t: 'useSkill', target: a.target } : null;
    case 'propose': {
      const give = parseSide(a.give);
      const get = parseSide(a.get);
      return isInt(a.to) && give && get ? { t: 'propose', to: a.to, give, get } : null;
    }
    default:
      return null;
  }
}

/** แปลงข้อความดิบเป็น ClientMsg ที่ผ่านการตรวจ field แล้ว (null = ทิ้ง) */
export function parseClientMsg(raw: string): ClientMsg | null {
  let m: unknown;
  try {
    m = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isObj(m) || typeof m.t !== 'string') return null;

  switch (m.t) {
    case 'join': {
      if (m.mode !== 'quick' && m.mode !== 'create' && m.mode !== 'code' && m.mode !== 'naka') return null;
      const code = typeof m.code === 'string' ? m.code.slice(0, 8) : undefined;
      return {
        t: 'join',
        mode: m.mode as JoinMode,
        name: typeof m.name === 'string' ? m.name.slice(0, 64) : '',
        avatar: isInt(m.avatar) ? m.avatar : 0,
        ...(code !== undefined ? { code } : {}),
        ...(typeof m.token === 'string' ? { token: m.token.slice(0, 4096) } : {}),
        ...(parseOpts(m.opts) ? { opts: parseOpts(m.opts) } : {}),
      };
    }
    case 'resume':
      if (typeof m.code !== 'string' || typeof m.token !== 'string') return null;
      return { t: 'resume', code: m.code.slice(0, 8), token: m.token.slice(0, 64) };
    case 'ready':
      return typeof m.v === 'boolean' ? { t: 'ready', v: m.v } : null;
    case 'avatar':
      return isInt(m.v) ? { t: 'avatar', v: m.v } : null;
    case 'host': {
      const a = m.a;
      if (a !== 'start' && a !== 'kick' && a !== 'addBot' && a !== 'removeBot' && a !== 'opts') return null;
      return {
        t: 'host',
        a,
        ...(isInt(m.id) ? { id: m.id } : {}),
        ...(parseOpts(m.opts) ? { opts: parseOpts(m.opts) } : {}),
      };
    }
    case 'act': {
      const a = parseAction(m.a);
      return a ? { t: 'act', a } : null;
    }
    case 'pickDice':
      return typeof m.dice === 'string' && (DICE_IDS as readonly string[]).includes(m.dice) ? { t: 'pickDice', dice: m.dice as DiceId } : null;
    case 'emote':
      return isEmote(m.e) ? { t: 'emote', e: m.e } : null;
    case 'leave':
      return { t: 'leave' };
    case 'rematch':
      return { t: 'rematch' };
    case 'ping':
      return isInt(m.c) ? { t: 'ping', c: m.c } : null;
    case 'dev':
      return m.a === 'end' ? { t: 'dev', a: 'end' } : null;
    default:
      return null;
  }
}
