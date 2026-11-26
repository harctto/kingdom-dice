// type ของ rules engine (ทั้งหมดเป็นข้อมูลล้วน serialize เป็น JSON ได้)

export type Group =
  | 'brown'
  | 'lightblue'
  | 'pink'
  | 'orange'
  | 'red'
  | 'yellow'
  | 'green'
  | 'darkblue'
  | 'railroad'
  | 'utility';

export type SquareKind = 'go' | 'property' | 'railroad' | 'utility' | 'tax' | 'chance' | 'chest' | 'jail' | 'parking' | 'gotojail';

export interface Square {
  name: string;
  kind: SquareKind;
  group?: Group;
  price?: number;
  mortgage?: number;
  houseCost?: number;
  /** property: [ว่าง, 1 บ้าน, 2, 3, 4, โรงแรม] */
  rent?: readonly number[];
  /** tax: จำนวนที่จ่าย */
  amount?: number;
}

export type DeckName = 'chance' | 'chest';

/** ลูกเต๋า 15 แบบที่ผู้เล่นเลือกก่อนเริ่มเกม (ความสามารถอยู่ใน dice.ts): ติดตัว = golden/insurance/merchant/builder/key/tycoon/oracle, กดใช้ = twin/loaded/shield/thief/frost/swap/blockade/trap */
export type DiceId = 'golden' | 'insurance' | 'merchant' | 'builder' | 'key' | 'tycoon' | 'oracle' | 'twin' | 'loaded' | 'shield' | 'thief' | 'frost' | 'swap' | 'blockade' | 'trap';

/** ช่องที่ลูกเต๋าวางผลไว้ (blockade = ปิดด่าน, trap = กับดัก) ของเจ้าของ owner */
export interface SquareMark {
  square: number;
  owner: number;
}

/** อีเวนต์ประจำรอบ (ทุก ๆ EVENT_EVERY รอบ): festival = เงินเดือน Go ×2, boom = ค่าเช่า +50%, drought = ชุดสีที่สุ่มได้ไม่เก็บค่าเช่า, bandits = โจรปล้นคนที่มีเงินสดมากสุด */
export type EventId = 'festival' | 'boom' | 'drought' | 'bandits';

export interface RoundEvent {
  id: EventId;
  /** มีผลถึงรอบนี้ (รวมรอบนี้) */
  until: number;
  /** drought: ชุดสีที่ไม่เก็บค่าเช่า */
  group?: Group;
}

export interface PlayerState {
  /** id ที่นั่งจาก server (ไม่จำเป็นต้องต่อเนื่อง) */
  id: number;
  cash: number;
  pos: number;
  inJail: boolean;
  jailTurns: number;
  /** ใบ Get Out of Jail Free ที่ถืออยู่ (จำว่ามาจากสำรับไหนเพื่อคืนถูกกอง) */
  jailCards: DeckName[];
  bankrupt: boolean;
  /** ลูกเต๋าที่เลือก (null = ไม่มีความสามารถ: ใช้ในเทสต์) */
  dice: DiceId | null;
  /** ลูกเต๋าแบบกดใช้: จำนวนตาของตัวเองที่ต้องรอก่อนใช้ได้อีก (0 = ใช้ได้) */
  cooldown: number;
  /** ถูก frost: ข้ามตาถัดไปของตัวเอง */
  frozen: boolean;
}

export interface PropState {
  owner: number | null;
  mortgaged: boolean;
  /** 0-4 = บ้าน, 5 = โรงแรม */
  houses: number;
}

/** สิ่งที่ทำต่อเมื่อจ่ายหนี้ครบ */
export type Resume = { t: 'after' } | { t: 'jailMove'; steps: number };

export type Phase =
  | { t: 'roll' } // รอทอยเต๋า (ในคุกเลือกจ่าย/ใช้บัตรได้ก่อน)
  | { t: 'buy'; square: number } // ถึงที่ว่าง: ซื้อ หรือปฏิเสธ → ประมูล
  | { t: 'rent'; square: number; owner: number; amount: number } // ลงช่องของคนอื่น: จ่ายค่าเช่า หรือเสนอซื้อช่องนั้น
  | { t: 'auction'; square: number; bid: number; bidder: number | null; order: number[]; active: number[]; turn: number }
  | { t: 'rail'; square: number } // ลงทางรถไฟของตัวเองและมีทางรถไฟอื่นของตัวเองอีก: เลือกนั่งไปอีกที่ (ride) หรือไม่ไป (skipRail)
  | { t: 'oracle'; deck: DeckName; cards: [number, number] } // ลูกเต๋า oracle หยิบไพ่: เห็น 2 ใบบนสุดของกอง เลือกใช้ 1 ใบ (pickCard) อีกใบไปท้ายกอง
  | { t: 'fate'; deck: DeckName } // จับได้การ์ดล้มละลาย: ผู้เล่นต้องกด rollFate ทอยเต๋า 2 ลูก (≥7 รอด +$200, ≤6 ล้มละลาย)
  | { t: 'debt'; creditor: number | null; amount: number; each?: number; resume: Resume } // ต้องหาเงิน (จำนอง/ขายบ้าน) หรือล้มละลาย
  | { t: 'end' } // จัดการทรัพย์สิน/เทรด/จบตา
  | { t: 'over' };

export interface TradeSide {
  cash: number;
  props: number[];
  jailCards: number;
}

export interface Trade {
  from: number;
  to: number;
  /** from ให้ to */
  give: TradeSide;
  /** from ได้จาก to */
  get: TradeSide;
}

export interface GameState {
  /** เรียงตามลำดับตา */
  players: PlayerState[];
  /** 40 ช่อง (เฉพาะช่องที่ซื้อได้มีความหมาย) */
  props: PropState[];
  current: number;
  phase: Phase;
  lastRoll: [number, number] | null;
  /** จำนวน doubles ติดกันในตานี้ */
  doubles: number;
  /** ตานี้ทอยได้ doubles → ทอยอีกหลังจัดการช่องนี้เสร็จ */
  rollAgain: boolean;
  upgradeUsed: boolean; // อัพเกรดช่องที่ยืนอยู่ (ไม่ครบสี) ได้ครั้งเดียวต่อการลงช่อง
  /** เดินลงช่องแล้วในตานี้ (ต้น turn = false: ยังอัพเกรดช่องที่ยืนอยู่แบบไม่ครบสีไม่ได้) */
  moved: boolean;
  /** ลำดับไพ่ในสำรับ (id ที่ index 0 = ใบบนสุด). ห้ามส่งให้ client (ใช้ publicState) */
  chance: number[];
  chest: number[];
  houseSupply: number;
  hotelSupply: number;
  trade: Trade | null;
  /** ลำดับล้มละลาย (คนแรกที่ตกรอบอยู่หน้า) */
  eliminated: number[];
  turn: number;
  /** รอบที่ (เริ่ม 1): เพิ่มทุกครั้งที่ลำดับตาวนกลับไปต้นโต๊ะ */
  round: number;
  /** อีเวนต์ที่กำลังมีผล (null = ไม่มี) */
  event: RoundEvent | null;
  /** การ์ดล้มละลายออกไปแล้ว (ออกได้ครั้งเดียวต่อเกม ทั้งสองกอง) */
  doomDrawn: boolean;
  /** ช่องที่ถูกปิดด่าน (เก็บค่าเช่าไม่ได้): left = จำนวนตาของ owner ที่ต้องเริ่มอีกก่อนเปิด (ลดในต้นตา owner) */
  blockade: (SquareMark & { left: number }) | null;
  /** กับดักลับ: ห้ามส่งให้ใครนอกจาก owner (ใช้ publicState(s, viewer)) */
  trap: SquareMark | null;
  winner: number | null;
}

// ---------- actions (by = player id ที่ทำ) ----------
export type Action =
  | { t: 'roll'; by: number }
  | { t: 'payJail'; by: number }
  | { t: 'useJailCard'; by: number }
  | { t: 'buy'; by: number }
  | { t: 'decline'; by: number } // ไม่ซื้อ (ช่องยังว่าง ไม่ประมูล)
  | { t: 'auction'; by: number } // ไม่ซื้อเอง เปิดประมูลช่องนี้
  | { t: 'bid'; by: number; amount: number }
  | { t: 'pass'; by: number }
  | { t: 'build'; by: number; square: number }
  | { t: 'sellHouse'; by: number; square: number }
  | { t: 'mortgage'; by: number; square: number }
  | { t: 'unmortgage'; by: number; square: number }
  | { t: 'payDebt'; by: number }
  | { t: 'payRent'; by: number }
  | { t: 'bankrupt'; by: number }
  | { t: 'endTurn'; by: number }
  | { t: 'propose'; by: number; to: number; give: TradeSide; get: TradeSide }
  | { t: 'acceptTrade'; by: number }
  | { t: 'rejectTrade'; by: number }
  | { t: 'cancelTrade'; by: number }
  | { t: 'forfeit'; by: number }
  | { t: 'ride'; by: number; to: number } // phase rail: นั่งรถไฟไปทางรถไฟอีกที่ของตัวเอง (ฟรี ไม่ได้เงินเดือน Go)
  | { t: 'skipRail'; by: number } // phase rail: ไม่ไป
  | { t: 'rollFate'; by: number } // phase fate: ทอยเต๋าตัดสินการ์ดล้มละลาย
  | { t: 'pickCard'; by: number; index: number } // phase oracle: เลือกไพ่ใบที่ index (0/1) ของ phase.cards
  /** กดใช้ความสามารถของลูกเต๋า: thief/frost/swap ต้องระบุ target = id ผู้เล่น, loaded = แต้ม 1-6, blockade/trap = ช่อง 0-39 */
  | { t: 'useSkill'; by: number; target?: number };

export type PayReason = 'rent' | 'tax' | 'card' | 'fine' | 'debt' | 'fee' | 'event' | 'skill' | 'trap';

export type GameEvent =
  | { t: 'roll'; player: number; dice: [number, number] }
  | { t: 'move'; player: number; from: number; to: number }
  | { t: 'passGo'; player: number; amount: number }
  | { t: 'buy'; player: number; square: number; price: number }
  | { t: 'pay'; from: number; to: number | null; amount: number; reason: PayReason }
  | { t: 'card'; player: number; deck: DeckName; id: number; text: string }
  | { t: 'jail'; player: number; landed?: boolean } // landed = ทอย/สลับมาลงช่องคุกเอง (ไม่มี move ไปคุกนำหน้า)
  | { t: 'jailOut'; player: number; how: 'doubles' | 'fine' | 'card' }
  | { t: 'build'; player: number; square: number; level: number }
  | { t: 'sellHouse'; player: number; square: number; level: number; amount: number }
  | { t: 'mortgage'; player: number; square: number; amount: number }
  | { t: 'unmortgage'; player: number; square: number; amount: number }
  | { t: 'auctionStart'; square: number }
  | { t: 'bid'; player: number; amount: number }
  | { t: 'pass'; player: number }
  | { t: 'auctionEnd'; square: number; winner: number | null; price: number }
  | { t: 'debt'; player: number; creditor: number | null; amount: number }
  | { t: 'tradeProposed'; from: number; to: number }
  | { t: 'tradeDone'; from: number; to: number }
  | { t: 'tradeEnded'; from: number; to: number; why: 'rejected' | 'cancelled' | 'void' }
  | { t: 'bankrupt'; player: number; to: number | null }
  | { t: 'turn'; player: number }
  | { t: 'round'; n: number }
  | { t: 'roundEvent'; id: EventId; until: number; group?: Group }
  | { t: 'roundEventEnd'; id: EventId }
  /** กดใช้ความสามารถ (target = id ผู้เล่นเป้าหมาย, แต้มที่เลือกถ้าเป็น loaded, ช่องถ้าเป็น blockade/trap). trap = ลับ: ส่งเฉพาะเจ้าของ (eventsFor) */
  | { t: 'skill'; player: number; dice: DiceId; target?: number }
  /** player ลงช่องที่มีกับดักของ owner: จ่าย amount (มี pay ตามมาถ้า amount > 0) */
  | { t: 'trap'; player: number; owner: number; square: number; amount: number }
  /** ลูกเต๋าติดตัวทำงาน: insurance = ลดค่าเช่าที่ต้องจ่ายไป amount */
  | { t: 'perk'; player: number; dice: DiceId; amount: number }
  /** swap: a ย้ายไป posA, b ย้ายไป posB */
  | { t: 'swap'; a: number; b: number; posA: number; posB: number }
  | { t: 'skip'; player: number }
  /** นั่งรถไฟจากทางรถไฟ from ไป to (ไม่มี event move ตามมา) */
  | { t: 'rail'; player: number; from: number; to: number }
  /** ผลทอยการ์ดล้มละลาย: survived = รอด (amount = เงินรางวัล) ไม่รอดจะมี event bankrupt ตามมา */
  | { t: 'fate'; player: number; dice: [number, number]; survived: boolean; amount: number }
  | { t: 'gameOver'; winner: number | null };

export type ApplyResult = { ok: true; state: GameState; events: GameEvent[] } | { ok: false; error: string };

/** แหล่งสุ่ม (server ใช้ crypto.randomInt, test ใช้ตัวที่กำหนดค่าได้) */
export interface Rng {
  /** 1-6 */
  die(): number;
  /** จำนวนเต็ม [0, n) */
  int(n: number): number;
}
