// ลูกเต๋า 15 แบบ: ผู้เล่นเลือกก่อนเริ่มเกม (เลือกซ้ำกันไม่ได้) แต่ละแบบมีความสามารถต่างกัน
// ติดตัว (passive) = ทำงานเองตลอดเกม, กดใช้ (active) = ใช้ซ้ำได้พร้อมคูลดาวน์ (นับเป็นจำนวนตาของเจ้าของ)
// ตัวเลขทั้งหมดปรับได้ที่นี่ที่เดียว

import type { DiceId, Phase } from './types.ts';

export const DICE_IDS: readonly DiceId[] = ['golden', 'insurance', 'merchant', 'builder', 'key', 'tycoon', 'oracle', 'twin', 'loaded', 'shield', 'thief', 'frost', 'swap', 'blockade', 'trap'];

export const GOLDEN_BONUS = 100; // golden: เงินเดือนผ่าน Go เพิ่ม
export const INSURANCE_RENT = 0.75; // insurance: ค่าเช่าที่ต้องจ่าย (ลด 25%)
export const MERCHANT_DISCOUNT = 0.15; // merchant: ลดราคาซื้อช่องว่าง (ประมูลไม่ลด)
export const BUILDER_DISCOUNT = 0.25; // builder: ลดค่าสร้างบ้าน
export const TYCOON_RENT = 1.2; // tycoon: ค่าเช่าที่เก็บได้
export const THIEF_AMOUNT = 100; // thief: ขโมยเงินสดสูงสุด
export const BLOCKADE_ROUNDS = 2; // blockade: ปิดถึงต้นตาที่ 2 ถัดไปของคนใช้ (ต้องน้อยกว่าคูลดาวน์)
export const TRAP_AMOUNT = 150; // trap: คนที่ลงกับดักจ่ายให้เจ้าของ (เท่าที่มี)
export const TRAP_MOVE_COOLDOWN = 2; // trap: ย้ายกับดักที่วางอยู่ (ทำได้เมื่อคูลดาวน์หลักหมดแล้ว) แล้วรอคูลดาวน์สั้นนี้
export const TRAP_FORBIDDEN: readonly number[] = [0, 10, 20, 30]; // trap: วางที่ 4 ช่องมุม (Go / คุก / Free Parking / Go To Jail) ไม่ได้
/** คูลดาวน์ที่ส่งให้คนอื่นแทนค่าจริงของผู้ถือ trap (คนอื่นต้องไม่รู้ว่าเพิ่งวางกับดัก) */
export const HIDDEN_COOLDOWN = -1;

/** ตัวเลือกที่ต้องส่งไปพร้อม action: none = ไม่ต้อง, player = id เป้าหมาย, value = แต้มเต๋า 1-6, square = ช่อง 0-39 */
export type DiceArg = 'none' | 'player' | 'value' | 'square';

export interface DiceInfo {
  kind: 'passive' | 'active';
  /** active: จำนวนตาของเจ้าของที่ต้องรอหลังใช้ก่อนใช้ได้อีก (ใช้ตาไหน → ใช้ได้อีกตาที่ N ถัดไป) */
  cooldown: number;
  arg: DiceArg;
  /** active: phase ที่กดใช้ได้ (ตาของเจ้าของ) */
  phases: readonly Phase['t'][];
}

const passive: DiceInfo = { kind: 'passive', cooldown: 0, arg: 'none', phases: [] };

export const DICE: Record<DiceId, DiceInfo> = {
  golden: passive,
  insurance: passive,
  merchant: passive,
  builder: passive,
  key: passive,
  tycoon: passive,
  oracle: passive, // หยิบไพ่ Chance/Chest ได้ 2 ใบ เลือกใช้ 1 (phase oracle)
  twin: { kind: 'active', cooldown: 4, arg: 'none', phases: ['roll'] }, // ทอยแล้วออกแต้มเบิ้ลทันที (ได้ทอยซ้ำ)
  loaded: { kind: 'active', cooldown: 4, arg: 'value', phases: ['roll'] }, // เลือกแต้มให้ลูกหนึ่ง อีกลูกสุ่ม แล้วทอยทันที
  shield: { kind: 'active', cooldown: 5, arg: 'none', phases: ['rent'] }, // ยกเว้นค่าเช่าที่ต้องจ่ายอยู่
  thief: { kind: 'active', cooldown: 5, arg: 'player', phases: ['roll', 'end'] }, // ขโมยเงินสดคู่แข่ง
  frost: { kind: 'active', cooldown: 6, arg: 'player', phases: ['roll', 'end'] }, // คู่แข่งข้ามตาถัดไป
  swap: { kind: 'active', cooldown: 5, arg: 'player', phases: ['roll'] }, // สลับตำแหน่งกับคู่แข่งแทนการทอย
  blockade: { kind: 'active', cooldown: 6, arg: 'square', phases: ['roll', 'end'] }, // ช่องของคู่แข่งเก็บค่าเช่าไม่ได้จนถึงตาถัดไปของเรา
  trap: { kind: 'active', cooldown: 6, arg: 'square', phases: ['roll', 'end'] }, // วางกับดักลับ (ได้ทีละอัน) คู่แข่งที่ลงจ่ายให้เรา; วางอยู่แล้ว = ย้ายที่ (คูลดาวน์ TRAP_MOVE_COOLDOWN)
};

/** ปัดเป็นผลคูณของ 5 (ราคาทั้งหมดในเกมเป็นผลคูณของ 5 อยู่แล้ว) */
export const round5 = (n: number): number => Math.round(n / 5) * 5;
