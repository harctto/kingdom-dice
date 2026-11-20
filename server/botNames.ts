// ชื่อที่ให้ที่นั่งบอท: ชุดชื่อหน้าตาเหมือนชื่อผู้เล่นจริง (ชื่อเล่น/ชื่อไทยโรมัน/ชื่อสากล/แนวเกมเมอร์ ผสมเลขท้าย)
// ทุกชื่อต้องยาวไม่เกิน NAME_MAX, ห้ามมีคำว่า bot, ห้ามซ้ำกัน (ไม่สนตัวพิมพ์เล็กใหญ่) — เทสต์ botNames.test.ts คุมให้
import { randomInt } from 'node:crypto';
import { NAME_MAX } from '../shared/constants.ts';

export const BOT_NAME_POOL: readonly string[] = [
  'Kai', 'Mintz', 'NightOwl92', 'lunar.fox', 'PixelPete', 'Nong_Fah', 'ToonToon', 'KhunBank',
  'Aom', 'BigBen77', 'SakuraM', 'Hikaru', 'Minjun_K', 'WeiWei', 'DragonFly', 'Pim_Pim',
  'JaneDoe88', 'CaptainJack', 'Noodle', 'Beam_TH', 'Tangmo', 'FrostByte', 'LuckyLuke', 'Yuki_chan',
  'MaxPower', 'Ploy', 'RedFalcon', 'SunnyDay', 'Arthit', 'Cheese99', 'Jiwoo', 'Kenji',
  'Ice_Latte', 'Nattapong', 'Mook', 'ZenMaster', 'Olivia_R', 'TigerLily', 'Ton_Ton', 'BoBoBear',
  'Alex_2k', 'StarDust', 'Palm', 'MarcoPolo', 'Tae_Tae', 'Kritsada', 'AmyLee', 'Hana',
  'ShadowFox', 'BlueMoon', 'Mild_Mild', 'Chompoo', 'Dan_the_Man', 'JoJo', 'Ryu_K', 'Sophia',
  'Max_TH', 'KaoPad', 'Nine9', 'SamSam', 'Leo_Lion', 'PandaPop', 'Fern', 'Tiger_Z',
];

const key = (name: string): string => name.trim().toLowerCase();

/**
 * สุ่มชื่อบอทที่ไม่ซ้ำกับ `taken` (ชื่อที่นั่งอื่นในห้อง ทั้งคนและบอท เทียบแบบไม่สนตัวพิมพ์).
 * pick = ตัวสุ่มจำนวนเต็ม [0, n) (ค่าเริ่มต้นใช้ crypto; เทสต์ส่งตัวที่กำหนดผลได้)
 */
export function pickBotName(taken: Iterable<string>, pick: (n: number) => number = randomInt): string {
  const used = new Set([...taken].map(key));
  const free = BOT_NAME_POOL.filter((n) => !used.has(key(n)));
  if (free.length > 0) return free[pick(free.length)] as string;
  // ชุดชื่อหมด (ปกติไม่เกิดขึ้น: ห้องมี 4 ที่นั่ง): ต่อเลขท้ายจนไม่ซ้ำ โดยไม่เกิน NAME_MAX
  for (let i = 0; i < 1000; i++) {
    const suffix = String(10 + pick(90));
    const base = (BOT_NAME_POOL[pick(BOT_NAME_POOL.length)] as string).slice(0, NAME_MAX - suffix.length);
    if (!used.has(key(base + suffix))) return base + suffix;
  }
  return `Player${pick(9000) + 1000}`;
}
