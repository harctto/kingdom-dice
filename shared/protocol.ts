// type ของทุกข้อความ client ↔ server (discriminated union ด้วย `t`)

import type { EmoteId } from './emotes.ts';
import type { Action, DiceId, GameEvent, GameState } from './types.ts';

export type RoomState = 'lobby' | 'playing' | 'ended';

export interface RoomOpts {
  /** เกมนี้ล็อก 4 ที่นั่งเสมอ (MAX_PLAYERS) เก็บฟิลด์ไว้เพื่อให้ protocol ไม่เปลี่ยน */
  seats: number;
  isPublic: boolean;
}

export interface PlayerInfo {
  id: number; // เลขที่นั่ง (คงที่ตลอดห้อง) = player id ใน rules engine
  name: string;
  avatar: number;
  ready: boolean;
  bot: boolean;
  connected: boolean;
}

export type JoinMode = 'quick' | 'create' | 'code' | 'naka';

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;
/** action ที่ client ส่ง (server ใส่ `by` เองจากที่นั่งของ socket) */
export type GameActionMsg = DistributiveOmit<Action, 'by'>;

export type ClientMsg =
  | { t: 'join'; mode: JoinMode; name: string; avatar: number; code?: string; opts?: Partial<RoomOpts>; token?: string }
  | { t: 'resume'; code: string; token: string }
  | { t: 'ready'; v: boolean }
  | { t: 'avatar'; v: number }
  | { t: 'host'; a: 'start' | 'kick' | 'addBot' | 'removeBot' | 'opts'; id?: number; opts?: Partial<RoomOpts> }
  | { t: 'leave' }
  | { t: 'rematch' }
  | { t: 'act'; a: GameActionMsg }
  /** เลือกลูกเต๋าตอนหน้าเลือก (เลือกก่อนได้ก่อน เปลี่ยนไม่ได้) */
  | { t: 'pickDice'; dice: DiceId }
  /** อีโมจิตอบโต้ (ระหว่างเกม) */
  | { t: 'emote'; e: EmoteId }
  | { t: 'ping'; c: number }
  | { t: 'dev'; a: 'end' }; // ใช้ได้เฉพาะ --dev

export type ServerMsg =
  | { t: 'welcome'; you: number; token: string; code: string }
  | {
      t: 'room';
      code: string;
      state: RoomState;
      host: number;
      players: PlayerInfo[];
      opts: RoomOpts;
      startsIn: number; // เก็บไว้ (-1 เสมอ: ไม่มีนับถอยหลังแล้ว เพราะต้องครบ 4 คน)
      match?: boolean; // ห้องของ match จากแพลตฟอร์ม (ไม่มีรหัสห้อง/ready/rematch)
      elapsedMs?: number; // เวลาที่เกมดำเนินมาแล้ว (ms) ตอนกำลังเล่น: ใช้โชว์นาฬิกาเวลาเกม
      /** มีเฉพาะตอนหน้าเลือกลูกเต๋า (state = playing แต่ยังไม่มีเกม): picks = ที่นั่ง → ลูกเต๋าที่เลือกแล้ว, locked = ครบแล้วกำลังโชว์ผลก่อนเริ่ม */
      pick?: { picks: Record<number, DiceId>; endsInMs: number; locked: boolean };
    }
  /** state เกมเต็ม (ซ่อนลำดับไพ่) + events ของ action ล่าสุดสำหรับแอนิเมชัน (ว่างตอน resume)
   *  turnMs = เวลาที่เหลือให้ผู้ที่ต้อง action (ไม่มี = บอทเล่นอยู่) */
  | { t: 'game'; state: GameState; events: GameEvent[]; turnMs?: number }
  /** ที่นั่ง from ส่งอีโมจิ e */
  | { t: 'emote'; from: number; e: EmoteId }
  | { t: 'kicked' }
  | { t: 'closed'; reason: string }
  | { t: 'error'; msg: string }
  | { t: 'pong'; c: number };
