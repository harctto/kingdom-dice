import type { DiceId } from '../../../shared/types.ts';

/** อีโมจิประจำลูกเต๋าแต่ละแบบ (หน้าเลือกเต๋า / ป้ายบนแบนเนอร์ผู้เล่น / ข้อความประกาศ) */
export const DICE_EMOJI: Record<DiceId, string> = {
  golden: '⭐',
  luckySeven: '🍀',
  merchant: '🛒',
  builder: '🔨',
  key: '🗝️',
  tycoon: '🎩',
  twin: '♊',
  loaded: '🎯',
  shield: '🛡️',
  thief: '🗡️',
  frost: '❄️',
  swap: '🔄',
};
