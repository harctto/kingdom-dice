// อีโมจิตอบโต้ระหว่างเกม (สติกเกอร์ลอยเหนือหัวตัวละคร) รูปอยู่ที่ client/public/assets/emotes/<id>.png

import { MAX_PLAYERS } from './constants.ts';
import type { GameEvent } from './types.ts';

export const EMOTES = [
  'knight_gg',
  'mage_laugh',
  'archer_clap',
  'hunter_rich',
  'knight_angry',
  'mage_shock',
  'archer_think',
  'hunter_pay',
] as const;
export type EmoteId = (typeof EMOTES)[number];

export const isEmote = (v: unknown): v is EmoteId => typeof v === 'string' && (EMOTES as readonly string[]).includes(v);

/** ส่งได้ 1 ครั้งต่อช่วงนี้ต่อที่นั่ง (server ทิ้งที่ถี่กว่านี้เงียบ ๆ) */
export const EMOTE_COOLDOWN_MS = 2500;
/** สติกเกอร์ค้างเหนือหัวนานเท่านี้ */
export const EMOTE_SHOW_MS = 2600;

/** บอทตอบโต้เมื่อค่าเช่า/ค่าปรับก้อนใหญ่ตั้งแต่เท่านี้ */
export const BOT_EMOTE_MIN = 150;
/** โอกาสที่บอทจะส่งอีโมจิเมื่อเข้าเงื่อนไข (เต็ม 100) */
export const BOT_EMOTE_ODDS = 45;

/**
 * อีโมจิที่บอทควรส่งหลัง action หนึ่ง (สูงสุด 1 อัน): ได้ค่าเช่าก้อนใหญ่ = ดีใจ, จ่ายก้อนใหญ่ = เสียใจ/โกรธ,
 * คนอื่นล้มละลาย = GG. `roll(n)` คืนเลข 0..n-1
 */
export function botReaction(events: readonly GameEvent[], isBot: (id: number) => boolean, roll: (n: number) => number): { by: number; e: EmoteId } | null {
  for (const ev of events) {
    let pick: { by: number; options: EmoteId[] } | null = null;
    if (ev.t === 'pay' && ev.amount >= BOT_EMOTE_MIN) {
      if (ev.to !== null && isBot(ev.to)) pick = { by: ev.to, options: ['hunter_rich', 'mage_laugh', 'archer_clap'] };
      else if (isBot(ev.from)) pick = { by: ev.from, options: ['hunter_pay', 'knight_angry', 'mage_shock'] };
    } else if (ev.t === 'bankrupt') {
      const others = Array.from({ length: MAX_PLAYERS }, (_, i) => i).filter((id) => id !== ev.player && isBot(id));
      if (others.length) pick = { by: others[roll(others.length)]!, options: ['knight_gg', 'mage_shock'] };
    }
    if (!pick) continue;
    if (roll(100) >= BOT_EMOTE_ODDS) return null;
    return { by: pick.by, e: pick.options[roll(pick.options.length)]! };
  }
  return null;
}
