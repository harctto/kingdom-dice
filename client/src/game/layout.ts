// ตำแหน่งช่องบนบอร์ด (หน่วย = เมตรในฉาก) และสีของผู้เล่น

export const CORNER = 3.0; // ช่องมุม CORNER x CORNER
export const SIDE_W = 2.0; // ความกว้างช่องด้านข้าง (ตามแนวแถว)
export const SIDE_D = 3.0; // ความลึกช่องด้านข้าง (ตั้งฉากกับแถว)
export const HALF = CORNER + (SIDE_W * 9) / 2; // ครึ่งหนึ่งของความยาวขอบบอร์ด
export const TILE_H = 0.24; // ความหนากระเบื้อง

/** ตัวคูณขนาดเทียบบอร์ดรุ่นแรก (HALF 9.15): โมเดล/ระยะกล้อง/ตำแหน่งทุกอย่างอิงค่านี้ ไม่ใช้ตัวเลขตายตัว */
export const SC = (CORNER + (SIDE_W * 9) / 2) / 9.15;

export interface TilePlace {
  x: number;
  z: number;
  /** หมุนรอบแกน Y ให้ตัวหนังสืออ่านได้จากด้านนอกบอร์ด */
  rot: number;
  w: number;
  d: number;
  corner: boolean;
}

export function tilePlace(i: number): TilePlace {
  const c = CORNER / 2;
  const near = HALF - SIDE_D / 2;
  if (i === 0) return { x: HALF - c, z: HALF - c, rot: 0, w: CORNER, d: CORNER, corner: true };
  if (i === 10) return { x: -(HALF - c), z: HALF - c, rot: -Math.PI / 2, w: CORNER, d: CORNER, corner: true };
  if (i === 20) return { x: -(HALF - c), z: -(HALF - c), rot: Math.PI, w: CORNER, d: CORNER, corner: true };
  if (i === 30) return { x: HALF - c, z: -(HALF - c), rot: Math.PI / 2, w: CORNER, d: CORNER, corner: true };
  const side = { w: SIDE_W, d: SIDE_D, corner: false };
  if (i < 10) return { x: HALF - CORNER - SIDE_W * (i - 0.5), z: near, rot: 0, ...side };
  if (i < 20) return { x: -near, z: HALF - CORNER - SIDE_W * (i - 10 - 0.5), rot: -Math.PI / 2, ...side };
  if (i < 30) return { x: -HALF + CORNER + SIDE_W * (i - 20 - 0.5), z: -near, rot: Math.PI, ...side };
  return { x: near, z: -HALF + CORNER + SIDE_W * (i - 30 - 0.5), rot: Math.PI / 2, ...side };
}

/** ตัวละคร + สีประจำที่นั่ง (id ที่นั่ง 0-3) */
export const SEAT_STYLE = [
  { color: 'blue', css: '#4c8df6', character: 'Knight' },
  { color: 'red', css: '#e5534b', character: 'Barbarian' },
  { color: 'green', css: '#3fb96b', character: 'Mage' },
  { color: 'yellow', css: '#e8c13a', character: 'Rogue' },
] as const;

export const seatStyle = (id: number) => SEAT_STYLE[((id % 4) + 4) % 4]!;

export const GROUP_COLORS: Record<string, string> = {
  brown: '#8b5a2b',
  lightblue: '#7cc4e6',
  pink: '#d868a4',
  orange: '#e8892c',
  red: '#cf3b3b',
  yellow: '#e8c93a',
  green: '#3f9a4a',
  darkblue: '#2d4fa8',
  railroad: '#2b2b2b',
  utility: '#9aa0a6',
};
