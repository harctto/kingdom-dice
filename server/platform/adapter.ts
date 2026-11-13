import { AVATAR_COUNT, NAME_MAX } from '../../shared/constants.ts';
import type { ClientMsg } from '../../shared/protocol.ts';

export type JoinMsg = Extract<ClientMsg, { t: 'join' }>;

export interface RankEntry {
  playerId: string;
  rank: number;
}

/** match ที่แพลตฟอร์มสร้าง: ใครอยู่ใน roster (ลำดับที่นั่ง) */
export interface MatchInfo {
  sessionId: string;
  roster: { userId: string; name: string; avatar?: number }[];
}

/** ผลของ match ที่ต้องรายงานกลับ: เฉพาะผู้เล่นใน roster (ไม่รวมบอท) อันดับนับเฉพาะคนใน roster */
export interface MatchReport {
  sessionId: string;
  startedAt: number;
  endedAt: number;
  players: { userId: string; rank: number }[];
}

export type Identity = { playerId: string; name: string; avatar?: number; roomHint?: string; match?: MatchInfo };

/** ตัวกลางระหว่าง game logic กับแพลตฟอร์ม. ห้ามเขียนชื่อแพลตฟอร์มลงใน game logic */
export interface PlatformAdapter {
  /** แปลงข้อความ join เป็นตัวตนผู้เล่น (Local: ชื่อที่พิมพ์ / Naka: launch token → identify) */
  identify(join: JoinMsg): Promise<Identity | { error: string }>;
  /** อนุญาตให้เล่นไหม (Local: true) */
  canPlay(playerId: string, roomCode: string): Promise<boolean>;
  /** ส่งผลจบเกมของห้องทั่วไป (Local: log) */
  saveResult(roomCode: string, ranking: RankEntry[]): Promise<{ ok: boolean; retry: boolean }>;
  /** ส่งผลของ match จากแพลตฟอร์ม (ครั้งเดียวต่อ match). Local ไม่มี */
  reportMatch?(report: MatchReport): Promise<void>;
  /** true = เปิดเฉพาะผ่านแพลตฟอร์ม (ปิดเมนู/รหัสห้อง) */
  readonly platformOnly: boolean;
}

export function sanitizeName(raw: unknown): string {
  const s = typeof raw === 'string' ? raw.replace(/[<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, NAME_MAX) : '';
  return s || `Guest${String(Math.floor(Math.random() * 10000)).padStart(4, '0')}`;
}

export class LocalAdapter implements PlatformAdapter {
  readonly platformOnly = false;
  async identify(join: JoinMsg) {
    if (join.mode === 'naka') return { error: 'Platform mode is not enabled' };
    const avatar = Number.isInteger(join.avatar) && join.avatar >= 0 && join.avatar < AVATAR_COUNT ? join.avatar : 0;
    return { playerId: crypto.randomUUID(), name: sanitizeName(join.name), avatar };
  }
  async canPlay() {
    return true;
  }
  async saveResult(roomCode: string, ranking: RankEntry[]) {
    console.log(`[local] result ${roomCode}:`, JSON.stringify(ranking));
    return { ok: true, retry: false };
  }
}

