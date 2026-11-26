import { randomBytes, randomInt, randomUUID } from 'node:crypto';
import {
  AVATAR_COUNT,
  AFK_STRIKES_MAX,
  BOT_DELAY_MS,
  ENDED_MAX_WAIT_SEC,
  LOBBY_MAX_WAIT_SEC,
  MATCH_WAIT_SEC,
  MAX_PLAYERS,
  MIN_PLAYERS,
  PICK_REVEAL_MS,
  PICK_ALL_SEC,
  PICK_SEC,
  RECONNECT_GRACE_SEC,
  TURN_SEC,
} from '../shared/constants.ts';
import type { GameActionMsg, PlayerInfo, RoomOpts, RoomState, ServerMsg } from '../shared/protocol.ts';
import { DICE_IDS } from '../shared/dice.ts';
import { EMOTE_COOLDOWN_MS, type EmoteId, botReaction } from '../shared/emotes.ts';
import { applyAction, createGame, eventsFor, publicState, standings, whoActs } from '../shared/rules.ts';
import type { Action, DiceId, GameEvent, GameState, Rng } from '../shared/types.ts';
import type { MatchInfo, MatchReport } from './platform/adapter.ts';
import { type BotMemory, chooseAction, newBotMemory } from './bot.ts';
import { pickBotName } from './botNames.ts';
import { cryptoRng } from './rng.ts';
import type { EntrySource, GameLogger } from './gamelog.ts';

/** บอทส่งอีโมจิหลัง event ประมาณนี้ (ให้ตรงกับตอนแอนิเมชันจ่ายเงินเล่นจบ) */
const BOT_EMOTE_DELAY_MS = 2200;

export interface Conn {
  send(msg: ServerMsg): void;
  close(): void;
}

export interface Seat {
  id: number;
  name: string;
  avatar: number;
  ready: boolean;
  bot: boolean;
  token: string;
  conn: Conn | null;
  joinedAt: number;
  droppedAt: number | null; // เวลาที่ socket หลุด (null = ต่ออยู่)
  /** ผู้เล่นจากแพลตฟอร์ม (ที่นั่งของ roster) */
  userId?: string;
  /** จำนวนครั้งที่หมดเวลาติดกันโดยไม่ได้ action */
  afk: number;
  /** บอทเล่นแทนจนจบตา (เลข turn ของเกม) หลังหมดเวลา; -1 = ไม่มี */
  autoTurn: number;
  /** เวลาที่ส่งอีโมจิล่าสุด (จำกัดความถี่) */
  emoteAt?: number;
}

export type SeatResult = { seat: Seat } | { error: string };

/** เกมนี้เล่นได้เฉพาะ 4 คน: จำนวนที่นั่งคงที่เสมอ */
export const clampSeats = (_n?: number) => MAX_PLAYERS;

export interface RoomEnv {
  rng?: Rng;
  /** บอทเติมที่นั่งได้ (เฉพาะ dev: โหมดจริงต้องเป็นคนครบ 4) */
  allowBots?: boolean;
  /** เวลาเลือกลูกเต๋า (วินาที) ค่าเริ่มต้น PICK_SEC; 0 = ข้ามหน้าเลือก สุ่มให้ทุกคนแล้วเริ่มเกมทันที (ใช้ในเทสต์) */
  pickSec?: number;
  /** ถูกเรียกครั้งเดียวเมื่อเกมจบ พร้อมอันดับทุกคน (ใช้ส่งผลให้แพลตฟอร์ม) */
  onResult?: (result: { playerId: number; rank: number }[]) => void;
  /** ห้องของ match จากแพลตฟอร์ม: ถูกเรียกครั้งเดียวเมื่อจบ (อันดับเฉพาะผู้เล่นใน roster) */
  onMatch?: (report: MatchReport) => void;
  /** บันทึกประวัติเกม (action/event ทุกตา) ไว้ย้อนดู; ไม่ตั้ง = ไม่บันทึก */
  log?: GameLogger;
  /** ชื่อแพลตฟอร์ม (local/naka) เก็บไว้ในประวัติ */
  platform?: string;
}

function clampAvatar(v: number): number {
  return Number.isInteger(v) && v >= 0 && v < AVATAR_COUNT ? v : 0;
}

export class Room {
  readonly code: string;
  opts: RoomOpts;
  /** quick-play room: ไม่มี host, เริ่มเองเมื่อเต็มหรือนับถอยหลังหมด */
  readonly auto: boolean;
  state: RoomState = 'lobby';
  hostId = -1;
  /** state ของเกมที่กำลังเล่น/เพิ่งจบ (null ตอน lobby) */
  game: GameState | null = null;
  result: { playerId: number; rank: number }[] | null = null;
  onClose?: (reason: string) => void;
  /** match จากแพลตฟอร์ม (null = ห้องปกติ) */
  match: { sessionId: string; startedAtMs: number } | null = null;

  private seats: (Seat | null)[] = Array.from({ length: MAX_PLAYERS }, () => null);
  private closed = false;
  private stateAt: number;
  private botAt = 0;
  private turnAt = 0; // เวลาที่ผู้ถึงตาต้องตัดสินใจก่อน (ms ตาม clock)
  private gameAt = 0; // เวลาที่เกมเริ่ม (ms ตาม clock)
  private matchId: string | null = null; // id ของเกมนี้ในบันทึกประวัติ (null = ยังไม่เริ่ม/ไม่ได้บันทึก)
  private botMem: BotMemory = newBotMemory();
  /** หน้าเลือกลูกเต๋า (null = ไม่ได้อยู่ช่วงเลือก). locked = ทุกที่นั่งได้ลูกเต๋าแล้ว กำลังโชว์ผลก่อนเริ่มเกมที่ endsAt */
  private pick: { picks: Map<number, DiceId>; endsAt: number; locked: boolean } | null = null;
  /** อีโมจิของบอทที่รอส่ง (หน่วงให้แอนิเมชันของ event นั้นเล่นจบก่อน) */
  private emoteQueue: { at: number; by: number; e: EmoteId }[] = [];
  private readonly clock: () => number;
  private readonly env: RoomEnv;

  constructor(code: string, opts: RoomOpts, auto: boolean, clock: () => number = Date.now, env: RoomEnv = {}) {
    this.code = code;
    this.opts = { seats: clampSeats(), isPublic: auto ? true : opts.isPublic };
    this.auto = auto;
    this.clock = clock;
    this.env = env;
    this.stateAt = clock();
  }

  private get rng(): Rng {
    return this.env.rng ?? cryptoRng;
  }

  // ---------- query ----------
  occupied(): Seat[] {
    return this.seats.filter((s): s is Seat => s !== null);
  }
  humans(): Seat[] {
    return this.occupied().filter((s) => !s.bot);
  }
  count(): number {
    return this.occupied().length;
  }
  isFull(): boolean {
    return this.count() >= this.opts.seats;
  }
  isClosed(): boolean {
    return this.closed;
  }
  seatOf(id: number): Seat | null {
    return this.seats[id] ?? null;
  }

  // ---------- match จากแพลตฟอร์ม: ที่นั่งตาม roster, ที่เหลือเติมบอท ----------
  initMatch(info: MatchInfo): void {
    this.match = { sessionId: info.sessionId, startedAtMs: 0 };
    info.roster.slice(0, MAX_PLAYERS).forEach((r, i) => {
      this.seats[i] = {
        id: i,
        name: r.name,
        avatar: clampAvatar(r.avatar ?? i),
        ready: true,
        bot: false,
        token: randomBytes(16).toString('hex'),
        conn: null,
        joinedAt: this.clock(),
        droppedAt: null,
        afk: 0,
        autoTurn: -1,
        userId: r.userId,
      };
    });
  }

  /** ผู้เล่นใน roster เข้า/กลับเข้าที่นั่งของตัวเอง (แท็บเก่าถูกปิด) */
  joinMatch(conn: Conn, userId: string): SeatResult {
    if (this.closed) return { error: 'Room not found' };
    const seat = this.occupied().find((s) => s.userId === userId);
    if (!seat) return { error: 'You are not in this match' };
    if (this.state === 'ended') return { error: 'This match is already over' };
    const old = seat.conn;
    seat.conn = conn;
    seat.droppedAt = null;
    if (seat.bot) {
      seat.bot = false; // กลับมาเอาที่นั่งคืนจากบอท
      seat.afk = 0;
      seat.autoTurn = -1;
    }
    if (old && old !== conn) old.close();
    this.welcome(seat);
    this.changed();
    return { seat };
  }

  /** เริ่ม match: คนที่ไม่มาให้บอทเล่นแทน (ยังอยู่ในผล) แล้วเติมบอทให้ครบ 4 ที่นั่ง */
  private startMatch(): void {
    for (const s of this.occupied()) {
      if (s.userId && s.conn === null) {
        s.bot = true;
        s.ready = true;
      }
    }
    for (let i = 0; i < MAX_PLAYERS; i++) if (this.seats[i] === null) this.seats[i] = this.makeBot(i);
    this.start();
  }

  // ---------- join / leave ----------
  join(conn: Conn, name: string, avatar: number): SeatResult {
    if (this.closed) return { error: 'Room not found' };
    if (this.state !== 'lobby') return { error: 'Game already started' };
    const id = this.seats.findIndex((s, i) => s === null && i < this.opts.seats);
    if (id < 0) return { error: 'Room is full' };
    const seat: Seat = {
      id,
      name,
      avatar: clampAvatar(avatar),
      ready: false,
      bot: false,
      token: randomBytes(16).toString('hex'),
      conn,
      joinedAt: this.clock(),
      droppedAt: null,
      afk: 0,
      autoTurn: -1,
    };
    this.seats[id] = seat;
    if (!this.auto && this.hostId < 0) this.hostId = id;
    this.welcome(seat);
    this.changed();
    return { seat };
  }

  /** กลับเข้าที่นั่งเดิมด้วย token. แท็บเก่า (ถ้ามี) ถูกปิด */
  resume(conn: Conn, token: string): SeatResult {
    if (this.closed) return { error: 'Room not found' };
    const seat = this.occupied().find((s) => !s.bot && s.token === token);
    if (!seat) return { error: 'Session expired' };
    const old = seat.conn;
    seat.conn = conn;
    seat.droppedAt = null;
    if (old && old !== conn) old.close();
    this.welcome(seat);
    this.changed();
    return { seat };
  }

  /** ผู้เล่นกดออกเอง */
  leave(seat: Seat): void {
    if (this.seats[seat.id] !== seat) return;
    seat.conn = null;
    if (this.match) {
      // ที่นั่งของ roster ไม่ถูกลบ: ระหว่างเกมให้บอทเล่นแทน (ยังอยู่ในผลลัพธ์)
      if (this.state === 'playing') {
        seat.bot = true;
        seat.ready = true;
      }
      this.changed();
      return;
    }
    if (this.state === 'playing') {
      seat.bot = true; // ที่นั่งอยู่ต่อ ให้บอทเล่นแทน
      seat.ready = true;
    } else {
      this.seats[seat.id] = null;
    }
    this.changed();
  }

  /** socket หลุด (ไม่ใช่ leave) ที่นั่งรอ RECONNECT_GRACE */
  disconnect(seat: Seat, conn: Conn): void {
    if (seat.conn !== conn) return; // ถูกแท็บใหม่แทนที่แล้ว
    seat.conn = null;
    seat.droppedAt = this.clock();
    this.broadcast();
  }

  // ---------- lobby actions ----------
  setReady(seat: Seat, v: boolean): void {
    if (this.state !== 'lobby') return;
    seat.ready = v;
    this.broadcast();
  }

  setAvatar(seat: Seat, v: number): void {
    if (this.state !== 'lobby') return;
    seat.avatar = clampAvatar(v);
    this.broadcast();
  }

  /** เริ่มได้เมื่อครบ 4 ที่นั่งพอดี และทุกคนพร้อม */
  canStart(): boolean {
    if (this.state !== 'lobby' || this.count() !== MIN_PLAYERS) return false;
    return this.humans().every((s) => s.ready && s.conn !== null);
  }

  hostAction(
    seat: Seat,
    a: 'start' | 'kick' | 'addBot' | 'removeBot' | 'opts',
    id?: number,
    opts?: Partial<RoomOpts>,
  ): string | null {
    if (this.auto) return 'No host in this room';
    if (seat.id !== this.hostId) return 'Only the host can do that';
    if (this.state !== 'lobby') return 'Game already started';
    switch (a) {
      case 'start':
        if (!this.canStart()) return `Need exactly ${MIN_PLAYERS} players, all ready`;
        this.start();
        return null;
      case 'kick': {
        const target = id === undefined ? null : this.seatOf(id);
        if (!target || target.id === seat.id) return 'Cannot kick that seat';
        const c = target.conn;
        c?.send({ t: 'kicked' });
        this.seats[target.id] = null;
        target.conn = null;
        c?.close();
        this.changed();
        return null;
      }
      case 'addBot': {
        if (!this.env.allowBots) return 'Bots are disabled: a game needs 4 real players';
        const free = this.seats.findIndex((s, i) => s === null && i < this.opts.seats);
        if (free < 0) return 'Room is full';
        this.seats[free] = this.makeBot(free);
        this.changed();
        return null;
      }
      case 'removeBot': {
        const bots = this.occupied().filter((s) => s.bot);
        const target = id === undefined ? bots[bots.length - 1] : bots.find((b) => b.id === id);
        if (!target) return 'No bot to remove';
        this.seats[target.id] = null;
        this.changed();
        return null;
      }
      case 'opts': {
        if (!opts) return null;
        if (typeof opts.isPublic === 'boolean') this.opts.isPublic = opts.isPublic;
        this.changed();
        return null;
      }
    }
  }

  // ---------- state transitions ----------
  /** กดเริ่ม: เข้าหน้าเลือกลูกเต๋าก่อน (ครบทุกคนหรือหมดเวลา → เริ่มเกมจริง) */
  start(): void {
    if (this.state !== 'lobby' || this.count() !== MIN_PLAYERS) return;
    this.state = 'playing';
    this.stateAt = this.clock();
    if (this.match) this.match.startedAtMs = Date.now();
    this.result = null;
    for (const s of this.occupied()) {
      s.afk = 0;
      s.autoTurn = -1;
    }
    const sec = this.env.pickSec ?? PICK_SEC;
    this.pick = { picks: new Map(), endsAt: this.clock() + sec * 1000, locked: false };
    if (sec <= 0) return this.lockPicks();
    this.broadcast();
  }

  /** เลือกลูกเต๋า: เลือกก่อนได้ก่อน ซ้ำกับคนอื่นไม่ได้ เปลี่ยนใจได้จนกว่าจะล็อก (ลูกเดิมกลับไปให้คนอื่นเลือกได้).
   *  ทุกคนจริงที่ยังต่ออยู่เลือกครบ = ลดเวลาที่เหลือเป็น PICK_ALL_SEC (ยังเปลี่ยนได้) แล้วล็อกใน tick */
  pickDice(seat: Seat, dice: DiceId): string | null {
    const pk = this.pick;
    if (this.state !== 'playing' || !pk || pk.locked) return 'Not picking now';
    if (pk.picks.get(seat.id) === dice) return null;
    if ([...pk.picks.values()].includes(dice)) return 'Dice already taken';
    pk.picks.set(seat.id, dice);
    if (this.humans().filter((s) => s.conn !== null).every((s) => pk.picks.has(s.id))) {
      pk.endsAt = Math.min(pk.endsAt, this.clock() + PICK_ALL_SEC * 1000);
    }
    this.broadcast();
    return null;
  }

  /** ที่นั่งที่ยังไม่เลือก (บอท / คนที่ไม่ทัน / หลุด) ถูกสุ่มจากลูกเต๋าที่เหลือ แล้วโชว์ผลสั้น ๆ ก่อนเริ่มเกม */
  private lockPicks(): void {
    const pk = this.pick;
    if (!pk || pk.locked) return;
    const free = DICE_IDS.filter((d) => ![...pk.picks.values()].includes(d));
    for (const seat of this.occupied()) {
      if (pk.picks.has(seat.id)) continue;
      pk.picks.set(seat.id, free.splice(this.rng.int(free.length), 1)[0] as DiceId);
    }
    pk.locked = true;
    if ((this.env.pickSec ?? PICK_SEC) <= 0) return this.beginGame();
    pk.endsAt = this.clock() + PICK_REVEAL_MS;
    this.broadcast();
  }

  /** เริ่มเกมจริงด้วยลูกเต๋าที่ทุกที่นั่งได้ */
  private beginGame(): void {
    const pk = this.pick;
    if (!pk) return;
    this.pick = null;
    this.game = createGame(
      this.occupied().map((s) => s.id),
      this.rng,
      Object.fromEntries(pk.picks),
    );
    this.botAt = this.clock() + BOT_DELAY_MS;
    this.turnAt = this.clock() + TURN_SEC * 1000;
    this.gameAt = this.clock();
    this.botMem = newBotMemory();
    this.logStart(pk.picks);
    this.broadcast();
    this.sendGameToAll([]);
  }

  /** เริ่มบันทึกประวัติเกม (log พังต้องไม่กระทบเกม) */
  private logStart(picks: Map<number, DiceId>): void {
    const log = this.env.log;
    if (!log) return;
    try {
      this.matchId = randomUUID();
      log.start({
        id: this.matchId,
        room: this.code,
        startedAt: this.gameAt,
        platform: this.env.platform ?? 'local',
        players: this.occupied().map((s) => ({ id: s.id, name: s.name, bot: s.bot, dice: picks.get(s.id), ...(s.userId ? { userId: s.userId } : {}) })),
      });
    } catch (e) {
      this.matchId = null;
      console.error('[gamelog] start failed:', e);
    }
  }

  /** บันทึก action + event ที่เกิดจาก action นั้น (round/turn = ของตาที่เล่น action นี้ ก่อนเปลี่ยนตา) */
  private logStep(before: GameState, action: Action, source: EntrySource, events: GameEvent[]): void {
    if (!this.env.log || !this.matchId) return;
    try {
      const base = { ts: this.clock(), round: before.round, turn: before.turn };
      this.env.log.record(this.matchId, [
        { ...base, kind: 'action', actor: action.by, source, data: action },
        ...events.map((e) => ({ ...base, kind: 'event' as const, actor: null, source: 'system' as const, data: e })),
      ]);
    } catch (e) {
      console.error('[gamelog] record failed:', e);
    }
  }

  /** จบเกม (ผู้ชนะครบ หรือ dev) → ส่งอันดับทุกคนออกไปครั้งเดียว */
  finish(): void {
    if (this.state !== 'playing') return;
    this.state = 'ended';
    this.pick = null;
    this.stateAt = this.clock();
    if (this.game) {
      this.result = standings(this.game);
      if (this.env.log && this.matchId) {
        try {
          this.env.log.end(this.matchId, { endedAt: this.clock(), winner: this.game.winner, standings: this.result });
        } catch (e) {
          console.error('[gamelog] end failed:', e);
        }
        this.matchId = null;
      }
      this.env.onResult?.(this.result);
      this.reportMatch(this.result);
    }
    this.broadcast();
  }

  /** อันดับเฉพาะคนใน roster (นับใหม่ไม่รวมบอท: เสมอ = เลขเท่ากัน) ส่งให้แพลตฟอร์มครั้งเดียว */
  private reportMatch(result: { playerId: number; rank: number }[]): void {
    if (!this.match) return;
    const mine = this.occupied()
      .filter((s): s is Seat & { userId: string } => s.userId !== undefined)
      .map((s) => ({ userId: s.userId, r: result.find((x) => x.playerId === s.id)?.rank ?? MAX_PLAYERS }));
    const players = mine.map((m) => ({ userId: m.userId, rank: 1 + mine.filter((o) => o.r < m.r).length }));
    this.env.onMatch?.({ sessionId: this.match.sessionId, startedAt: this.match.startedAtMs || Date.now(), endedAt: Date.now(), players });
  }

  /** action จากผู้เล่น (server ใส่ `by` เองจากที่นั่ง) คืน error หรือ null */
  act(seat: Seat, a: GameActionMsg): string | null {
    if (this.state !== 'playing' || !this.game) return 'No game is running';
    const action = { ...a, by: seat.id } as Action;
    const r = applyAction(this.game, action, this.rng);
    if (!r.ok) return r.error;
    seat.afk = 0; // ผู้เล่นยังอยู่
    seat.autoTurn = -1;
    this.logStep(this.game, action, 'human', r.events);
    this.commit(r.state, r.events);
    return null;
  }

  private commit(state: GameState, events: GameEvent[]): void {
    this.game = state;
    this.botAt = this.clock() + BOT_DELAY_MS;
    this.turnAt = this.clock() + TURN_SEC * 1000;
    this.sendGameToAll(events);
    // บอทตอบโต้ค่าเช่าก้อนใหญ่/การล้มละลาย (สุ่มด้วย crypto แยกจาก rng ของเกม: ไม่กระทบผลเกม)
    const react = botReaction(events, (id) => this.seats[id]?.bot === true, (n) => randomInt(n));
    if (react) this.emoteQueue.push({ at: this.clock() + BOT_EMOTE_DELAY_MS, ...react });
    if (state.phase.t === 'over') this.finish();
  }

  /** อีโมจิตอบโต้: ส่งต่อให้ทุกคนในห้อง; ถี่เกิน EMOTE_COOLDOWN_MS = ทิ้งเงียบ ๆ */
  emote(seat: Seat, e: EmoteId, now: number = this.clock()): void {
    if (this.state === 'lobby') return;
    if (seat.emoteAt !== undefined && now - seat.emoteAt < EMOTE_COOLDOWN_MS) return;
    seat.emoteAt = now;
    const msg: ServerMsg = { t: 'emote', from: seat.id, e };
    for (const s of this.occupied()) s.conn?.send(msg);
  }

  /** ใครต้อง action ตอนนี้ (ที่นั่ง) */
  private actor(): Seat | null {
    const who = this.game ? whoActs(this.game)[0] : undefined;
    return who === undefined ? null : this.seatOf(who);
  }

  /** ผู้เล่นจริงที่ยังไม่ล้มละลายเหลืออยู่ไหม (false = เหลือแต่บอท) */
  private noHumanAlive(): boolean {
    const g = this.game;
    if (!g || g.phase.t === 'over') return false;
    return !g.players.some((p) => !p.bankrupt && this.seatOf(p.id)?.bot === false);
  }

  /** บอทเล่นแทนอยู่ไหม: ที่นั่งบอท หรือคนที่หมดเวลาในตานี้ (จนจบตา) */
  private isAuto(seat: Seat): boolean {
    return seat.bot || (this.game !== null && seat.autoTurn === this.game.turn);
  }

  /** เวลาที่เหลือ (ms) ของคนที่ต้อง action; undefined ถ้าไม่ต้องนับ (บอทเล่นอยู่/ไม่ได้เล่น) */
  private turnLeft(): number | undefined {
    const seat = this.state === 'playing' ? this.actor() : null;
    if (!seat || this.isAuto(seat)) return undefined;
    return Math.max(0, this.turnAt - this.clock());
  }

  /** เดินหนึ่ง action แทนที่นั่งที่เป็นบอท หรือคนที่หมดเวลา (AFK) */
  private runBot(now: number): void {
    const seat = this.actor();
    if (!this.game || !seat) return;
    if (!this.isAuto(seat)) {
      if (seat.bot || now < this.turnAt) return;
      // หมดเวลา: บอทเล่นแทนจนจบตา; หมดเวลาติดกันหลายครั้ง → รับที่นั่งถาวร
      seat.afk++;
      // ประมูลมีหลายรอบในตาเดียว: บอทตอบแค่ราคานี้ รอบถัดไปผู้เล่นต้องได้เวลาเต็มเอง (ไม่ผูกทั้งตา)
      if (this.game.phase.t !== 'auction') seat.autoTurn = this.game.turn;
      if (seat.afk >= AFK_STRIKES_MAX) {
        seat.bot = true;
        seat.ready = true;
        this.broadcast();
      }
    } else if (now < this.botAt) {
      return;
    }
    const before = this.game;
    const source: EntrySource = seat.bot ? 'bot' : 'afk'; // afk = คนจริงที่หมดเวลา บอทเล่นแทนจนจบตา
    let action = chooseAction(before, seat.id, this.botMem, seat.bot); // AFK (คนจริง) ไม่ใช้สกิลแทนเจ้าของ
    let r = applyAction(before, action, this.rng);
    if (!r.ok) {
      action = { t: 'forfeit', by: seat.id }; // กันเกมค้างถ้าบอทเลือกพลาด
      r = applyAction(before, action, this.rng);
    }
    if (r.ok) {
      this.logStep(before, action, source, r.events);
      this.commit(r.state, r.events);
    } else this.botAt = now + BOT_DELAY_MS;
  }

  private sendGameToAll(events: GameEvent[]): void {
    if (!this.game) return;
    const turnMs = this.turnLeft();
    // ส่งแยกต่อที่นั่ง: แต่ละคนเห็นเฉพาะข้อมูลลับของตัวเอง (กับดัก)
    for (const s of this.occupied()) s.conn?.send(this.gameMsg(s.id, events, turnMs));
  }

  private gameMsg(viewer: number, events: GameEvent[], turnMs: number | undefined): ServerMsg {
    return { t: 'game', state: publicState(this.game!, viewer), events: eventsFor(viewer, events), ...(turnMs === undefined ? {} : { turnMs }) };
  }

  /** หลังจบเกม: host (หรือใครก็ได้ในห้อง auto) พากลับ lobby */
  rematch(seat: Seat): string | null {
    if (this.match) return 'Rematch is not available';
    if (this.state !== 'ended') return 'Game is not over';
    if (!this.auto && seat.id !== this.hostId) return 'Only the host can do that';
    for (const s of this.occupied()) {
      if (s.bot) continue;
      if (s.conn === null) this.seats[s.id] = null; // คนหลุดไม่ตามกลับ lobby
      else s.ready = false;
    }
    this.state = 'lobby';
    this.stateAt = this.clock();
    this.pick = null;
    this.game = null;
    this.emoteQueue = [];
    this.result = null;
    this.changed();
    return null;
  }

  // ---------- loop ----------
  tick(now: number = this.clock()): void {
    if (this.closed) return;
    const graceMs = RECONNECT_GRACE_SEC * 1000;
    let dirty = false;

    for (const s of this.occupied()) {
      if (s.bot || s.droppedAt === null || now - s.droppedAt <= graceMs) continue;
      if (this.match && this.state === 'lobby') continue; // ที่นั่ง roster รอเริ่มเกม
      if (this.state === 'playing') {
        s.bot = true; // เกิน grace → บอทเล่นแทนถาวร
        s.ready = true;
      } else {
        this.seats[s.id] = null;
      }
      dirty = true;
    }
    if (dirty) this.fixHost();
    if (this.humans().length === 0) return this.close('empty');
    if (this.emoteQueue.length) {
      const due = this.emoteQueue.filter((q) => q.at <= now);
      this.emoteQueue = this.emoteQueue.filter((q) => q.at > now);
      for (const q of due) {
        const s = this.seats[q.by];
        if (s?.bot) this.emote(s, q.e, now);
      }
    }

    if (this.state === 'lobby') {
      if (now - this.stateAt > LOBBY_MAX_WAIT_SEC * 1000) return this.close('lobby timeout');
      if (this.match) {
        const seated = this.occupied();
        const here = seated.filter((s) => s.conn !== null);
        // roster มาครบ → เริ่มทันที; ไม่ครบแต่รอเกินกำหนดและมีคนอยู่ → เริ่มเลย คนที่ไม่มาให้บอทเล่นแทน
        if (here.length > 0 && (here.length === seated.length || now - this.stateAt > MATCH_WAIT_SEC * 1000)) return this.startMatch();
      } else if (this.auto && this.isFull()) return this.start(); // quick-play: เริ่มเองเมื่อครบ 4 คน
    } else if (this.state === 'ended' && now - this.stateAt > ENDED_MAX_WAIT_SEC * 1000) {
      return this.close('result timeout');
    } else if (this.state === 'playing') {
      // ไม่เหลือคนจริงที่ยังอยู่ในเกม (ล้มละลาย/ออก/หมดเวลาจนบอทรับที่นั่ง) → ตัดสินอันดับตอนนี้เลย ไม่ต้องรอบอทเล่นกันเอง
      if (this.pick) {
        // ช่วงเลือกลูกเต๋า: หมดเวลา → สุ่มให้ที่เหลือ; โชว์ผลครบกำหนด → เริ่มเกม
        if (now >= this.pick.endsAt) {
          if (this.pick.locked) return this.beginGame();
          this.lockPicks();
        }
        return;
      }
      if (this.noHumanAlive()) return this.finish();
      this.runBot(now);
      if (this.closed) return;
    }

    if (dirty) this.broadcast();
  }

  close(reason: string): void {
    if (this.closed) return;
    if (this.match && this.state === 'playing') this.finish(); // match จากแพลตฟอร์ม: ปิดกลางเกมก็ต้องรายงานผล (ผู้เล่นทุกคนอยู่ในผล)
    this.closed = true;
    for (const s of this.occupied()) {
      s.conn?.send({ t: 'closed', reason });
      s.conn?.close();
      s.conn = null;
    }
    this.seats.fill(null);
    this.onClose?.(reason);
  }

  // ---------- internals ----------
  private makeBot(id: number): Seat {
    return {
      id,
      // ชื่อสุ่มแบบชื่อผู้เล่นจริง ไม่ซ้ำกับที่นั่งอื่นในห้อง (ทั้งคนและบอท)
      name: pickBotName(this.occupied().map((s) => s.name)),
      avatar: randomInt(AVATAR_COUNT),
      ready: true,
      bot: true,
      token: '',
      conn: null,
      joinedAt: this.clock(),
      droppedAt: null,
      afk: 0,
      autoTurn: -1,
    };
  }

  /** host หายไป → โอนให้คนที่เข้ามานานสุด */
  private fixHost(): void {
    if (this.auto) return;
    const cur = this.hostId >= 0 ? this.seatOf(this.hostId) : null;
    if (cur && !cur.bot) return;
    const next = this.humans().sort((a, b) => a.joinedAt - b.joinedAt)[0];
    this.hostId = next ? next.id : -1;
  }

  /** หลังที่นั่งเปลี่ยน: เช็คห้องว่าง, host, แล้วส่ง state */
  private changed(): void {
    this.fixHost();
    if (this.humans().length === 0) return this.close('empty');
    this.broadcast();
  }

  private welcome(seat: Seat): void {
    seat.conn?.send({ t: 'welcome', you: seat.id, token: seat.token, code: this.code });
    // กลับเข้าห้องกลางเกม: ส่ง state เต็มให้ทันที (events ว่าง = ไม่เล่นแอนิเมชันซ้ำ)
    if (this.game) seat.conn?.send(this.gameMsg(seat.id, [], this.turnLeft()));
  }

  private players(): PlayerInfo[] {
    return this.occupied().map((s) => ({
      id: s.id,
      name: s.name,
      avatar: s.avatar,
      ready: s.ready,
      bot: s.bot,
      connected: s.bot || s.conn !== null,
    }));
  }

  private broadcast(): void {
    const msg: ServerMsg = {
      t: 'room',
      code: this.code,
      state: this.state,
      host: this.hostId,
      players: this.players(),
      opts: { ...this.opts },
      startsIn: -1,
      ...(this.match ? { match: true } : {}),
      ...(this.state === 'playing' && !this.pick ? { elapsedMs: Math.max(0, this.clock() - this.gameAt) } : {}),
      ...(this.pick
        ? { pick: { picks: Object.fromEntries(this.pick.picks), endsInMs: Math.max(0, this.pick.endsAt - this.clock()), locked: this.pick.locked } }
        : {}),
    };
    for (const s of this.occupied()) s.conn?.send(msg);
  }
}
