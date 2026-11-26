import type { DiceId } from '../../../shared/types.ts';

/** อีโมจิประจำลูกเต๋าแต่ละแบบ (หน้าเลือกเต๋า / ป้ายบนแบนเนอร์ผู้เล่น / ข้อความประกาศ) */
export const DICE_EMOJI: Record<DiceId, string> = {
  golden: '⭐',
  insurance: '☂️',
  merchant: '🛒',
  builder: '🔨',
  key: '🗝️',
  tycoon: '🎩',
  oracle: '🔮',
  twin: '♊',
  loaded: '🎯',
  shield: '🛡️',
  thief: '🗡️',
  frost: '❄️',
  swap: '🔄',
  blockade: '🚧',
  trap: '🪤',
};

/** รูปเรนเดอร์ของลูกเต๋าแต่ละแบบ (Cycles จาก art/dice/dice.blend + แสงเรือง) ใช้ในหน้าเลือกลูกเต๋าและแผงลูกเต๋า */
export const diceImage = (id: DiceId): string => `assets/dice/${id}.png`;
