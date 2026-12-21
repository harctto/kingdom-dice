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

// Renders of the actual game meshes (scripts/kingdom/portraits.mjs).
export const diceImage = (id: DiceId): string => `assets/realm/die-${id}.webp`;
