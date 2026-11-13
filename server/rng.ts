import { randomInt } from 'node:crypto';
import type { Rng } from '../shared/types.ts';

/** แหล่งสุ่มของ server: ทุกอย่างสุ่มที่นี่ด้วย crypto (client ห้ามสุ่มเอง) */
export const cryptoRng: Rng = {
  die: () => randomInt(1, 7),
  int: (n) => randomInt(n),
};
