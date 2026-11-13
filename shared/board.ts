import type { Group, Square } from './types.ts';

// บอร์ดคลาสสิก 40 ช่อง. ชื่อ/ราคา/ค่าเช่าแก้ได้ที่ไฟล์นี้ไฟล์เดียว (rules ไม่ผูกกับชื่อ)

/** ค่าเช่าถนนทุกช่องคูณเลขนี้ (ปรับให้เกมจบเร็วขึ้นกว่ากติกาคลาสสิก); ปัดเป็นจำนวนเต็ม ถ้า ≥ 20 ปัดทีละ 5 */
export const RENT_BOOST = 1.5;
const boost = (r: number): number => (r * RENT_BOOST < 20 ? Math.round(r * RENT_BOOST) : Math.round((r * RENT_BOOST) / 5) * 5);

const prop = (name: string, group: Group, price: number, houseCost: number, rent: readonly number[]): Square => ({
  name,
  kind: 'property',
  group,
  price,
  mortgage: price / 2,
  houseCost,
  rent: rent.map(boost),
});
const rail = (name: string): Square => ({ name, kind: 'railroad', group: 'railroad', price: 200, mortgage: 100 });
const util = (name: string): Square => ({ name, kind: 'utility', group: 'utility', price: 150, mortgage: 75 });
const plain = (name: string, kind: Square['kind'], extra: Partial<Square> = {}): Square => ({ name, kind, ...extra });

export const SQUARES: readonly Square[] = [
  plain('Go', 'go'),
  prop('Mediterranean Avenue', 'brown', 60, 50, [2, 10, 30, 90, 160, 250]),
  plain('Community Chest', 'chest'),
  prop('Baltic Avenue', 'brown', 60, 50, [4, 20, 60, 180, 320, 450]),
  plain('Income Tax', 'tax', { amount: 200 }),
  rail('Reading Railroad'),
  prop('Oriental Avenue', 'lightblue', 100, 50, [6, 30, 90, 270, 400, 550]),
  plain('Chance', 'chance'),
  prop('Vermont Avenue', 'lightblue', 100, 50, [6, 30, 90, 270, 400, 550]),
  prop('Connecticut Avenue', 'lightblue', 120, 50, [8, 40, 100, 300, 450, 600]),
  plain('Jail / Just Visiting', 'jail'),
  prop('St. Charles Place', 'pink', 140, 100, [10, 50, 150, 450, 625, 750]),
  util('Electric Company'),
  prop('States Avenue', 'pink', 140, 100, [10, 50, 150, 450, 625, 750]),
  prop('Virginia Avenue', 'pink', 160, 100, [12, 60, 180, 500, 700, 900]),
  rail('Pennsylvania Railroad'),
  prop('St. James Place', 'orange', 180, 100, [14, 70, 200, 550, 750, 950]),
  plain('Community Chest', 'chest'),
  prop('Tennessee Avenue', 'orange', 180, 100, [14, 70, 200, 550, 750, 950]),
  prop('New York Avenue', 'orange', 200, 100, [16, 80, 220, 600, 800, 1000]),
  plain('Free Parking', 'parking'),
  prop('Kentucky Avenue', 'red', 220, 150, [18, 90, 250, 700, 875, 1050]),
  plain('Chance', 'chance'),
  prop('Indiana Avenue', 'red', 220, 150, [18, 90, 250, 700, 875, 1050]),
  prop('Illinois Avenue', 'red', 240, 150, [20, 100, 300, 750, 925, 1100]),
  rail('B&O Railroad'),
  prop('Atlantic Avenue', 'yellow', 260, 150, [22, 110, 330, 800, 975, 1150]),
  prop('Ventnor Avenue', 'yellow', 260, 150, [22, 110, 330, 800, 975, 1150]),
  util('Water Works'),
  prop('Marvin Gardens', 'yellow', 280, 150, [24, 120, 360, 850, 1025, 1200]),
  plain('Go To Jail', 'gotojail'),
  prop('Pacific Avenue', 'green', 300, 200, [26, 130, 390, 900, 1100, 1275]),
  prop('North Carolina Avenue', 'green', 300, 200, [26, 130, 390, 900, 1100, 1275]),
  plain('Community Chest', 'chest'),
  prop('Pennsylvania Avenue', 'green', 320, 200, [28, 150, 450, 1000, 1200, 1400]),
  rail('Short Line'),
  plain('Chance', 'chance'),
  prop('Park Place', 'darkblue', 350, 200, [35, 175, 500, 1100, 1300, 1500]),
  plain('Luxury Tax', 'tax', { amount: 100 }),
  prop('Boardwalk', 'darkblue', 400, 200, [50, 200, 600, 1400, 1700, 2000]),
];

export const BOARD_SIZE = SQUARES.length;
export const JAIL_POS = 10;
export const GO_TO_JAIL_POS = 30;
export const RAILROADS = [5, 15, 25, 35] as const;
export const UTILITIES = [12, 28] as const;

export const square = (i: number): Square => {
  const s = SQUARES[i];
  if (!s) throw new RangeError(`no square ${i}`);
  return s;
};

export const isOwnable = (i: number): boolean => {
  const k = SQUARES[i]?.kind;
  return k === 'property' || k === 'railroad' || k === 'utility';
};

/** ช่องทั้งหมดในกลุ่มสีเดียวกัน */
export const groupSquares = (g: Group): number[] => SQUARES.flatMap((s, i) => (s.group === g ? [i] : []));
