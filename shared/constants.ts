// ตัวเลขปรับเกมทั้งหมดอยู่ที่นี่ที่เดียว

export const MIN_PLAYERS = 4;
export const MAX_PLAYERS = 4; // เล่นได้เมื่อครบ 4 คนเท่านั้น
export const DEFAULT_SEATS = 4;
export const BOT_DELAY_MS = 900; // หน่วงบอทให้ client ทันเล่นแอนิเมชัน
export const TURN_SEC = 30; // เวลาต่อหนึ่งการตัดสินใจ: หมดแล้วบอทเล่นแทนจนจบตา
export const PICK_SEC = 30; // เวลาเลือกลูกเต๋าหลังกดเริ่มเกม: หมดแล้วคนที่ยังไม่เลือกถูกสุ่มให้ (เปลี่ยนใจได้จนกว่าจะล็อก)
export const PICK_ALL_SEC = 5; // คนจริงเลือกครบแล้ว: เหลือเวลาไม่เกินนี้ให้เปลี่ยนใจก่อนล็อก
export const PICK_REVEAL_MS = 2500; // โชว์ลูกเต๋าที่ทุกคนได้ก่อนเข้าเกม
export const AFK_STRIKES_MAX = 3; // หมดเวลาติดกันครบนี้ (ไม่มี action เลยระหว่างนั้น) → บอทรับที่นั่งถาวร

export const NAME_MAX = 14;
export const AVATAR_COUNT = 8;
export const CODE_LENGTH = 4;
export const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ'; // ไม่มี I / O

export const MAX_PAYLOAD = 4096;
export const MSG_PER_SEC = 30;
export const ROOMS_PER_IP = 3;
export const PING_MS = 2000;

export const LOBBY_MAX_WAIT_SEC = 180; // lobby ค้างเกินนี้ → ปิด
export const RECONNECT_GRACE_SEC = 30; // ที่นั่งรอคนหลุดกลับ
export const ENDED_MAX_WAIT_SEC = 120; // หน้าสรุปผลค้างเกินนี้ → ปิด
export const TICK_MS = 100; // game loop 10/s (timer, บอท)
export const MATCH_WAIT_SEC = 30; // โหมดแพลตฟอร์ม: รอผู้เล่นใน roster ครบไม่เกินนี้ แล้วเริ่มเลย (คนที่ไม่มาให้บอทเล่นแทน)
