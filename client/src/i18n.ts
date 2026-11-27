import { en } from './locales/en.ts';
import { ja } from './locales/ja.ts';
import { ko } from './locales/ko.ts';
import { th } from './locales/th.ts';
import { zh } from './locales/zh.ts';

export type Lang = 'en' | 'zh' | 'ja' | 'ko' | 'th';

export interface Locale {
  ui: Record<string, string>;
  /** ชื่อ 40 ช่อง เรียงตาม index บอร์ด */
  squares: string[];
  /** ข้อความไพ่ ตาม id ในสำรับ */
  chance: string[];
  chest: string[];
}

export const LANGS: { code: Lang; label: string }[] = [
  { code: 'en', label: 'English' },
  { code: 'zh', label: '中文' },
  { code: 'ja', label: '日本語' },
  { code: 'ko', label: '한국어' },
  { code: 'th', label: 'ไทย' },
];

const dict: Record<Lang, Locale> = { en, zh, ja, ko, th };
const KEY = 'monopoly.lang';

function detect(): Lang {
  try {
    const saved = localStorage.getItem(KEY) as Lang | null;
    if (saved && saved in dict) return saved;
  } catch {
    // ไม่มี localStorage: ใช้ภาษาของเบราว์เซอร์
  }
  const n = (navigator.language || 'en').toLowerCase();
  if (n.startsWith('zh')) return 'zh';
  if (n.startsWith('ja')) return 'ja';
  if (n.startsWith('ko')) return 'ko';
  if (n.startsWith('th')) return 'th';
  return 'en';
}

let current: Lang = detect();
const listeners = new Set<() => void>();

export const getLang = (): Lang => current;

export function setLang(l: Lang): void {
  if (l === current) return;
  current = l;
  try {
    localStorage.setItem(KEY, l);
  } catch {
    // ไม่จำค่าก็ใช้งานต่อได้
  }
  document.documentElement.lang = l;
  for (const cb of [...listeners]) cb();
}

/** ลงทะเบียนให้วาดหน้าใหม่เมื่อเปลี่ยนภาษา. คืนฟังก์ชันยกเลิก */
export function onLang(cb: () => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

document.documentElement.lang = current;

/** แปลข้อความ UI พร้อมแทนค่า {param}. ไม่มี key → ใช้ภาษาอังกฤษ → ใช้ key เอง */
export function t(key: string, params?: Record<string, string | number>): string {
  const s = dict[current].ui[key] ?? en.ui[key] ?? key;
  return params ? s.replace(/\{(\w+)\}/g, (_, k: string) => String(params[k] ?? `{${k}}`)) : s;
}

export const sqName = (i: number): string => dict[current].squares[i] ?? en.squares[i] ?? `#${i}`;
export const cardText = (deck: 'chance' | 'chest', id: number): string => dict[current][deck][id] ?? en[deck][id] ?? '';

/** ข้อความ error จาก server (อังกฤษ) → ภาษาปัจจุบัน ถ้ามีคำแปล */
export function tr(msg: string): string {
  if (msg.startsWith('Need exactly')) return t('err.Need exactly');
  if (msg.startsWith('Bots are disabled')) return t('err.Bots are disabled');
  if (msg.startsWith('Land on a property first')) return t('props.why.land');
  if (msg.startsWith('Land on this property (or on Start)')) return t('props.why.set');
  if (msg.startsWith('You can upgrade a landed-on square only once')) return t('props.why.once');
  const k = `err.${msg}`;
  const v = dict[current].ui[k] ?? en.ui[k];
  return v ?? msg;
}

/** ฟอนต์ตัวหนาแบบ sans (Sarabun) สำหรับชื่อช่องบนกระดาน: แคบและอ่านง่ายกว่า Cinzel ที่ขนาดเล็ก */
export function canvasFontSans(weight = 800): (size: number) => string {
  const cjk: Record<Lang, string> = {
    en: '',
    th: 'Kanit',
    zh: '"Microsoft YaHei", "PingFang SC", "Noto Sans CJK SC"',
    ja: '"Yu Gothic", "Hiragino Sans", "Noto Sans CJK JP", Meiryo',
    ko: '"Malgun Gothic", "Apple SD Gothic Neo", "Noto Sans CJK KR"',
  };
  const stack = [cjk[current], 'Sarabun', 'Cinzel', 'Arial', 'sans-serif'].filter(Boolean).join(', ');
  return (size: number) => `${weight} ${size}px ${stack}`;
}

/** ชุดฟอนต์สำหรับวาดบน canvas (ชื่อบนกระดาน) ตามภาษา: ตัวอักษรละติน/ไทยใช้ฟอนต์ที่ฝังมา, CJK ใช้ฟอนต์ของระบบ */
export function canvasFont(weight = 700): (size: number) => string {
  const cjk: Record<Lang, string> = {
    en: '',
    th: 'Kanit',
    zh: '"Microsoft YaHei", "PingFang SC", "Noto Sans CJK SC", "Source Han Sans SC"',
    ja: '"Yu Gothic", "Hiragino Sans", "Noto Sans CJK JP", Meiryo',
    ko: '"Malgun Gothic", "Apple SD Gothic Neo", "Noto Sans CJK KR"',
  };
  const stack = [cjk[current], 'Cinzel', 'Sarabun', 'Georgia', 'serif'].filter(Boolean).join(', ');
  // CJK: ใส่ฟอนต์ระบบก่อน Cinzel เพื่อให้ได้ glyph ที่ถูกภาษา (Cinzel ไม่มี CJK)
  return (size: number) => `${weight} ${size}px ${stack}`;
}
