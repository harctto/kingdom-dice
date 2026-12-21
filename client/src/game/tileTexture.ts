import * as THREE from 'three';
import { SQUARES } from '../../../shared/board.ts';
import { canvasFontSans, getLang, sqName, t } from '../i18n.ts';
import { GROUP_COLORS, tilePlace } from './layout.ts';

const PARCHMENT = '#efe2c0';
const INK = '#24160a';
const PX_PER_UNIT = 240;
const WEIGHT = 800; // ตัวหนาทุกข้อความบนกระดาน
const PAD = 12;

/** วาดข้อความตัวหนาพิเศษ: เติมสี + ขีดขอบสีเดียวกัน (ให้หนาจริงในทุกฟอนต์/ภาษา) */
function bold(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, size: number, color: string): void {
  ctx.fillStyle = color;
  ctx.strokeStyle = color;
  ctx.lineJoin = 'round';
  ctx.lineWidth = Math.max(getLang() === 'th' ? 0.8 : 2, size * (getLang() === 'th' ? 0.018 : 0.07)); // ไทย (Kanit หนาอยู่แล้ว) ขีดบางกว่า
  ctx.strokeText(text, x, y);
  ctx.fillText(text, x, y);
}

/** ฟอนต์เดียวกันทั้งกระดาน (ตามภาษา: ไทย=Kanit, อังกฤษ=Sarabun, CJK=ฟอนต์ระบบ) */
const font = () => canvasFontSans(WEIGHT);

/** แบ่งบรรทัด (ภาษาที่มีเว้นวรรคแบ่งตามคำ, ไทย/จีน/ญี่ปุ่นใช้ Intl.Segmenter) */
const SPACED = new Set(['en', 'ko']); // ภาษาที่เว้นวรรคระหว่างคำ

function wrapText(ctx: CanvasRenderingContext2D, text: string, maxW: number, hyphen = false): string[] {
  const spaced = text.includes(' ') || SPACED.has(getLang());
  let units: string[];
  if (spaced) units = text.split(' ');
  else {
    try {
      const seg = new Intl.Segmenter(getLang(), { granularity: 'word' });
      units = Array.from(seg.segment(text), (s) => s.segment);
    } catch {
      units = Array.from(text);
    }
  }
  const lines: string[] = [];
  let line = '';
  for (const u of units) {
    const trial = line ? (spaced ? `${line} ${u}` : line + u) : u;
    if (ctx.measureText(trial).width > maxW && line) {
      lines.push(line);
      line = u;
    } else line = trial;
  }
  if (line) lines.push(line);
  if (spaced) {
    if (!hyphen) return lines; // ห้ามตัดกลางคำ (ใช้กับคำบนช่องมุม: ขนาดจะถูกจำกัดด้วยคำนั้นแทน)
    // ชื่อช่อง: คำเดี่ยวที่ยาวเกินกรอบแบ่งด้วยขีดกลางแบบเรียงพิมพ์ (Mediter-ranean)
    const hy: string[] = [];
    for (const l of lines) {
      if (ctx.measureText(l).width <= maxW || l.includes(' ')) {
        hy.push(l);
        continue;
      }
      // แบ่งเป็นท่อนยาวเท่า ๆ กัน (Mediter-/ranean) ไม่ให้เหลือตัวอักษรโดดท้ายคำ
      const chars = Array.from(l);
      const parts = Math.max(2, Math.ceil(ctx.measureText(l + '-').width / maxW));
      const per = Math.ceil(chars.length / parts);
      for (let k = 0; k < chars.length; k += per) {
        const piece = chars.slice(k, k + per).join('');
        hy.push(k + per < chars.length ? piece + '-' : piece);
      }
    }
    return hy;
  }
  // ภาษาไม่เว้นวรรค (ไทย/จีน/ญี่ปุ่น): คำบนช่องมุมห้ามตัด; ชื่อช่องที่ยาวเกินกรอบแบ่งท่อนเท่า ๆ กันตามกลุ่มอักขระ (ไม่ผ่าสระ/วรรณยุกต์)
  if (!hyphen) return lines;
  const out: string[] = [];
  for (const l of lines) {
    const w = ctx.measureText(l).width;
    if (w <= maxW) {
      out.push(l);
      continue;
    }
    let g: string[];
    try {
      g = Array.from(new Intl.Segmenter(getLang(), { granularity: 'grapheme' }).segment(l), (x) => x.segment);
    } catch {
      g = Array.from(l);
    }
    const parts = Math.ceil((w / maxW) * 1.03);
    const per = Math.ceil(g.length / parts);
    for (let k = 0; k < g.length; k += per) out.push(g.slice(k, k + per).join(''));
  }
  return out;
}

interface Box {
  w: number;
  h: number;
  lines: number;
}

/** ขนาดใหญ่ที่สุดที่ข้อความพอดีกรอบ (ใช้หา "ขนาดกลาง" ที่ทุกช่องใช้ร่วมกัน) */
function fitSize(ctx: CanvasRenderingContext2D, text: string, box: Box, start: number, hyphen = true): number {
  for (let s = start; s >= 14; s -= 1) {
    ctx.font = font()(s);
    const lines = wrapText(ctx, text, box.w, hyphen);
    const widest = Math.max(...lines.map((l) => ctx.measureText(l).width));
    if (lines.length <= box.lines && lines.length * s * 1.1 <= box.h && widest <= box.w) return s;
  }
  return 14;
}

const dims = (i: number) => {
  const p = tilePlace(i);
  return { W: Math.round(p.w * PX_PER_UNIT), H: Math.round(p.d * PX_PER_UNIT) };
};

interface Sizes {
  key: string;
  /** ชื่อช่อง / หัวช่อง / ภาษีบนช่องปกติ (ขนาดเดียวกันทั้งกระดาน) */
  name: number;
  /** คำใหญ่บนช่องมุม (ขนาดเดียวกันทุกมุม) */
  corner: number;
  /** ราคา */
  price: number;
}
let cached: Sizes | null = null;

/** ล้างขนาดที่จำไว้ (เรียกเมื่อเปลี่ยนภาษา/ฟอนต์โหลดเสร็จ) */
export function resetTileSizes(): void {
  cached = null;
}

function boxes(i: number): { text: string; box: Box }[] {
  const sq = SQUARES[i]!;
  const { W, H } = dims(i);
  const nameBox: Box = { w: W - 2 * PAD - 8, h: H * 0.4, lines: 3 };
  switch (sq.kind) {
    case 'property':
      return [{ text: sqName(i), box: { w: W - 2 * PAD - 12, h: H - H * 0.2 - 2 * PAD - 100, lines: 3 } }];
    case 'railroad':
      return [{ text: sqName(i), box: nameBox }, { text: t('tile.railroad'), box: { w: W - 24, h: H * 0.12, lines: 1 } }];
    case 'utility':
      return [{ text: sqName(i), box: nameBox }, { text: t('tile.utility'), box: { w: W - 24, h: H * 0.12, lines: 1 } }];
    case 'tax':
      return [{ text: sqName(i), box: { w: W - 24, h: H * 0.4, lines: 3 } }];
    case 'chance':
    case 'chest':
      return [{ text: sqName(i), box: { w: W - 24, h: H * 0.28, lines: 3 } }];
    default:
      return [];
  }
}

function computeSizes(): Sizes {
  const key = getLang();
  if (cached && cached.key === key) return cached;
  const c = document.createElement('canvas').getContext('2d')!;
  let name = 999;
  for (let i = 0; i < SQUARES.length; i++) for (const { text, box } of boxes(i)) name = Math.min(name, fitSize(c, text, box, 170));
  const { W, H } = dims(0);
  const cornerTexts = [sqName(0), t('tile.jailWord'), t('tile.free'), t('tile.parking'), t('tile.goTo')];
  let corner = 999;
  for (const text of cornerTexts) corner = Math.min(corner, fitSize(c, text, { w: W - 40, h: H * 0.34, lines: text === sqName(0) ? 1 : 2 }, 230, false));
  cached = { key, name, corner, price: Math.round(dims(1).H * 0.15) };
  return cached;
}

/** วาดข้อความกึ่งกลางกรอบ ด้วยขนาดคงที่ (ตัดบรรทัดตามความกว้าง) */
function drawText(ctx: CanvasRenderingContext2D, text: string, cx: number, top: number, maxW: number, maxH: number, size: number, color = INK, hyphen = true): void {
  ctx.font = font()(size);
  const lines = wrapText(ctx, text, maxW, hyphen);
  const lh = size * 1.1;
  let y = top + (maxH - lines.length * lh) / 2 + size * 0.84;
  ctx.textAlign = 'center';
  for (const l of lines) {
    bold(ctx, l, cx, y, size, color);
    y += lh;
  }
}

/** ไอคอนวาดด้วยเส้น (ไม่พึ่งฟอนต์) */
function drawLoco(ctx: CanvasRenderingContext2D, cx: number, cy: number, s: number): void {
  ctx.fillStyle = INK;
  ctx.fillRect(cx - s * 0.5, cy - s * 0.08, s * 0.78, s * 0.3);
  ctx.fillRect(cx + s * 0.1, cy - s * 0.34, s * 0.34, s * 0.56);
  ctx.fillRect(cx - s * 0.42, cy - s * 0.3, s * 0.12, s * 0.24);
  ctx.fillRect(cx - s * 0.48, cy - s * 0.34, s * 0.24, s * 0.06);
  ctx.fillStyle = PARCHMENT;
  ctx.fillRect(cx + s * 0.18, cy - s * 0.24, s * 0.18, s * 0.16);
  ctx.fillStyle = INK;
  for (const dx of [-0.3, 0, 0.3]) {
    ctx.beginPath();
    ctx.arc(cx + s * dx, cy + s * 0.24, s * 0.12, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillRect(cx - s * 0.6, cy + s * 0.37, s * 1.2, s * 0.04);
}

function drawBolt(ctx: CanvasRenderingContext2D, cx: number, cy: number, s: number): void {
  ctx.fillStyle = '#c98a10';
  ctx.strokeStyle = INK;
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(cx + s * 0.1, cy - s * 0.5);
  ctx.lineTo(cx - s * 0.32, cy + s * 0.08);
  ctx.lineTo(cx - s * 0.02, cy + s * 0.08);
  ctx.lineTo(cx - s * 0.14, cy + s * 0.5);
  ctx.lineTo(cx + s * 0.34, cy - s * 0.12);
  ctx.lineTo(cx + s * 0.04, cy - s * 0.12);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
}

function drawDrop(ctx: CanvasRenderingContext2D, cx: number, cy: number, s: number): void {
  ctx.fillStyle = '#3f86b8';
  ctx.strokeStyle = INK;
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(cx, cy - s * 0.5);
  ctx.bezierCurveTo(cx + s * 0.55, cy + s * 0.05, cx + s * 0.4, cy + s * 0.5, cx, cy + s * 0.5);
  ctx.bezierCurveTo(cx - s * 0.4, cy + s * 0.5, cx - s * 0.55, cy + s * 0.05, cx, cy - s * 0.5);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
}

function drawChest(ctx: CanvasRenderingContext2D, cx: number, cy: number, s: number): void {
  ctx.fillStyle = '#8a5a2b';
  ctx.strokeStyle = INK;
  ctx.lineWidth = 4;
  ctx.fillRect(cx - s * 0.5, cy - s * 0.05, s, s * 0.45);
  ctx.strokeRect(cx - s * 0.5, cy - s * 0.05, s, s * 0.45);
  ctx.beginPath();
  ctx.moveTo(cx - s * 0.5, cy - s * 0.05);
  ctx.quadraticCurveTo(cx, cy - s * 0.65, cx + s * 0.5, cy - s * 0.05);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#e8b73e';
  ctx.fillRect(cx - s * 0.06, cy - s * 0.12, s * 0.12, s * 0.22);
  ctx.strokeRect(cx - s * 0.06, cy - s * 0.12, s * 0.12, s * 0.22);
  ctx.fillRect(cx - s * 0.5, cy + s * 0.16, s, s * 0.05);
}

/** ลูกศรชี้ซ้าย (ทิศที่ตัวหมากเดินออกจาก Go ไปตามแถวล่าง) */
function drawArrowLeft(ctx: CanvasRenderingContext2D, cx: number, cy: number, len: number, color: string): void {
  const h = len * 0.34;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(cx - len / 2, cy);
  ctx.lineTo(cx - len / 2 + h * 1.5, cy - h);
  ctx.lineTo(cx - len / 2 + h * 1.5, cy - h * 0.38);
  ctx.lineTo(cx + len / 2, cy - h * 0.38);
  ctx.lineTo(cx + len / 2, cy + h * 0.38);
  ctx.lineTo(cx - len / 2 + h * 1.5, cy + h * 0.38);
  ctx.lineTo(cx - len / 2 + h * 1.5, cy + h);
  ctx.closePath();
  ctx.fill();
}

/** วาดหน้ากระเบื้องหนึ่งช่อง (ด้านบนของภาพ = ด้านที่ติดกลางบอร์ด) */
export function paintTile(i: number): THREE.CanvasTexture {
  const sq = SQUARES[i]!;
  const place = tilePlace(i);
  const W = Math.round(place.w * PX_PER_UNIT);
  const H = Math.round(place.d * PX_PER_UNIT);
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;
  const cx = W / 2;
  const S = computeSizes();

  // กระดาษ + ลายเส้นละเอียด + กรอบสองชั้น
  const paper = ctx.createRadialGradient(cx, H * 0.38, 0, cx, H * 0.45, H * 0.72);
  paper.addColorStop(0, '#fff3d4');
  paper.addColorStop(0.62, PARCHMENT);
  paper.addColorStop(1, '#c49c60');
  ctx.fillStyle = paper;
  ctx.fillRect(0, 0, W, H);
  for (let k = 0; k < 220; k++) {
    ctx.fillStyle = `rgba(120,90,40,${Math.random() * 0.05})`;
    ctx.fillRect(Math.random() * W, Math.random() * H, 30 + Math.random() * 80, 2);
  }
  ctx.strokeStyle = INK;
  ctx.lineWidth = 8;
  ctx.strokeRect(4, 4, W - 8, H - 8);
  ctx.lineWidth = 2;
  ctx.strokeStyle = '#946330';
  ctx.strokeRect(14, 14, W - 28, H - 28);
  ctx.fillStyle = '#80512a';
  for (const a of [16, W - 16]) for (const b of [16, H - 16]) {
    ctx.beginPath();
    ctx.moveTo(a - 10, b);
    ctx.lineTo(a, b - 10);
    ctx.lineTo(a + 10, b);
    ctx.lineTo(a, b + 10);
    ctx.fill();
  }

  const price = (p: number) => {
    ctx.font = font()(S.price);
    ctx.textAlign = 'center';
    bold(ctx, `$${p}`, cx, H - 34, S.price, INK);
  };
  const name = (text: string, top: number, h: number, w = W - 2 * PAD - 12, color = INK) => drawText(ctx, text, cx, top, w, h, S.name, color);

  switch (sq.kind) {
    case 'property': {
      const band = Math.round(H * 0.2);
      ctx.fillStyle = GROUP_COLORS[sq.group!] ?? '#888';
      const badge = new Path2D(`M20 20 H${W - 20} V${band} L${cx} ${band + 24} L20 ${band}Z`);
      ctx.fill(badge);
      const silk = ctx.createLinearGradient(0, 20, 0, band + 24);
      silk.addColorStop(0, '#fff6c633');
      silk.addColorStop(0.55, '#ffffff00');
      silk.addColorStop(1, '#25070055');
      ctx.fillStyle = silk;
      ctx.fill(badge);
      ctx.strokeStyle = INK;
      ctx.lineWidth = 4;
      ctx.stroke(badge);
      ctx.lineWidth = 5;
      ctx.strokeStyle = '#ffefabbb';
      ctx.stroke(new Path2D(`M31 32 H${W - 31} V${band - 10} L${cx} ${band + 12} L31 ${band - 10}Z`));
      name(sqName(i), PAD + band + 6, H - band - 2 * PAD - 100);
      price(sq.price!);
      break;
    }
    case 'railroad':
      name(t('tile.railroad'), PAD + 16, H * 0.12, W - 24);
      drawLoco(ctx, cx, H * 0.3, H * 0.24);
      name(sqName(i), H * 0.4, H * 0.4, W - 24);
      price(200);
      break;
    case 'utility':
      name(t('tile.utility'), PAD + 16, H * 0.12, W - 24);
      (i === 12 ? drawBolt : drawDrop)(ctx, cx, H * 0.3, H * 0.22);
      name(sqName(i), H * 0.4, H * 0.4, W - 24);
      price(150);
      break;
    case 'tax':
      name(sqName(i), PAD + 20, H * 0.4, W - 24);
      ctx.font = font()(Math.round(S.price * 1.4));
      ctx.textAlign = 'center';
      bold(ctx, `$${sq.amount}`, cx, H * 0.8, Math.round(S.price * 1.4), '#7a1f14');
      break;
    case 'chance':
    case 'chest':
      name(sqName(i), PAD + 14, H * 0.28, W - 24);
      if (sq.kind === 'chest') drawChest(ctx, cx, H * 0.7, H * 0.26);
      else {
        ctx.font = font()(Math.round(H * 0.36));
        ctx.textAlign = 'center';
        bold(ctx, '?', cx, H * 0.86, Math.round(H * 0.36), '#b8541a');
      }
      break;
    case 'go':
      drawText(ctx, sqName(0), cx, H * 0.1, W - 60, H * 0.34, S.corner, '#9b2d20', false);
      drawArrowLeft(ctx, cx, H * 0.56, W * 0.46, '#9b2d20');
      drawText(ctx, t('tile.collect'), cx, H * 0.68, W - 60, H * 0.2, S.name);
      break;
    case 'jail':
      ctx.fillStyle = '#b85a14';
      ctx.fillRect(W * 0.16, H * 0.12, W * 0.68, H * 0.5);
      ctx.fillStyle = INK;
      for (let b = 1; b < 6; b++) ctx.fillRect(W * 0.16 + (W * 0.68 * b) / 6 - 4, H * 0.12, 8, H * 0.5);
      drawText(ctx, t('tile.jailWord'), cx, H * 0.66, W - 60, H * 0.24, S.corner, INK, false);
      break;
    case 'parking':
      drawText(ctx, t('tile.free'), cx, H * 0.16, W - 50, H * 0.3, S.corner, INK, false);
      drawText(ctx, t('tile.parking'), cx, H * 0.5, W - 50, H * 0.3, S.corner, INK, false);
      break;
    case 'gotojail':
      drawText(ctx, t('tile.goTo'), cx, H * 0.14, W - 50, H * 0.3, S.corner, '#9b2d20', false);
      drawText(ctx, t('tile.jailWord'), cx, H * 0.48, W - 50, H * 0.34, S.corner, '#9b2d20', false);
      break;
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 16;
  return tex;
}
