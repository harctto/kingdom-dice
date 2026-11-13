import { randomInt } from 'node:crypto';
import { CODE_ALPHABET, CODE_LENGTH, DEFAULT_SEATS, MAX_PLAYERS, ROOMS_PER_IP } from '../shared/constants.ts';
import type { JoinMode, RoomOpts } from '../shared/protocol.ts';
import type { MatchInfo } from './platform/adapter.ts';
import { Room, type Conn, type RoomEnv, type Seat } from './room.ts';

export type JoinOutcome = { room: Room; seat: Seat } | { error: string };

export class RoomManager {
  private rooms = new Map<string, Room>();
  private roomIp = new Map<string, string>();
  private bySession = new Map<string, Room>();
  private ipCount = new Map<string, number>();
  private readonly clock: () => number;

  constructor(
    clock: () => number = Date.now,
    private readonly env: RoomEnv = {},
  ) {
    this.clock = clock;
  }

  get size(): number {
    return this.rooms.size;
  }

  get(code: string): Room | undefined {
    return this.rooms.get(code);
  }

  private makeCode(): string {
    let code: string;
    do code = Array.from({ length: CODE_LENGTH }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join('');
    while (this.rooms.has(code));
    return code;
  }

  private create(ip: string, opts: RoomOpts, auto: boolean): Room | null {
    if ((this.ipCount.get(ip) ?? 0) >= ROOMS_PER_IP) return null;
    const room = new Room(this.makeCode(), opts, auto, this.clock, this.env);
    this.rooms.set(room.code, room);
    this.roomIp.set(room.code, ip);
    this.ipCount.set(ip, (this.ipCount.get(ip) ?? 0) + 1);
    room.onClose = () => {
      this.rooms.delete(room.code);
      const owner = this.roomIp.get(room.code);
      this.roomIp.delete(room.code);
      if (owner) {
        const n = (this.ipCount.get(owner) ?? 1) - 1;
        if (n <= 0) this.ipCount.delete(owner);
        else this.ipCount.set(owner, n);
      }
    };
    return room;
  }

  join(
    conn: Conn,
    ip: string,
    mode: JoinMode,
    name: string,
    avatar: number,
    code?: string,
    opts?: Partial<RoomOpts>,
  ): JoinOutcome {
    if (mode === 'code') {
      const room = this.rooms.get((code ?? '').toUpperCase());
      if (!room) return { error: 'Room not found' };
      const r = room.join(conn, name, avatar);
      return 'error' in r ? r : { room, seat: r.seat };
    }

    if (mode === 'quick') {
      const open = [...this.rooms.values()]
        .filter((r) => r.state === 'lobby' && r.opts.isPublic && !r.isFull())
        .sort((a, b) => b.count() - a.count())[0];
      if (open) {
        const r = open.join(conn, name, avatar);
        if (!('error' in r)) return { room: open, seat: r.seat };
      }
    }

    const auto = mode === 'quick';
    const room = this.create(
      ip,
      { seats: opts?.seats ?? DEFAULT_SEATS, isPublic: auto ? true : (opts?.isPublic ?? false) },
      auto,
    );
    if (!room) return { error: 'Too many rooms from your connection' };
    const r = room.join(conn, name, avatar);
    if ('error' in r) {
      room.close('join failed');
      return r;
    }
    return { room, seat: r.seat };
  }

  /** ผู้เล่นจากแพลตฟอร์ม: ห้องเดียวต่อ session, นั่งเฉพาะ roster (ไม่จำกัดห้องต่อ IP, ไม่มีรหัสห้อง) */
  joinMatch(conn: Conn, userId: string, match: MatchInfo): JoinOutcome {
    if (match.roster.length < 1 || match.roster.length > MAX_PLAYERS) return { error: 'This match does not fit a 4-player game' };
    let room = this.bySession.get(match.sessionId);
    if (!room) {
      const made = new Room(this.makeCode(), { seats: MAX_PLAYERS, isPublic: false }, true, this.clock, this.env);
      made.initMatch(match);
      this.rooms.set(made.code, made);
      this.bySession.set(match.sessionId, made);
      made.onClose = () => {
        this.rooms.delete(made.code);
        if (this.bySession.get(match.sessionId) === made) this.bySession.delete(match.sessionId);
      };
      room = made;
    }
    const r = room.joinMatch(conn, userId);
    return 'error' in r ? r : { room, seat: r.seat };
  }

  resume(conn: Conn, code: string, token: string): JoinOutcome {
    const room = this.rooms.get(code.toUpperCase());
    if (!room) return { error: 'Room not found' };
    const r = room.resume(conn, token);
    return 'error' in r ? r : { room, seat: r.seat };
  }

  tick(now: number = this.clock()): void {
    for (const room of [...this.rooms.values()]) room.tick(now);
  }
}
