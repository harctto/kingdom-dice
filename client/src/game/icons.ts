// ไอคอน SVG ที่วาดเอง (สไตล์ยุคกลางตามรูป reference) เป็นค่าคงที่ ไม่มีข้อมูลผู้เล่นปนเข้ามา จึงใช้ innerHTML ได้อย่างปลอดภัย

const GOLD = '#e8b73e';
const GOLD_D = '#9a6a14';
const GOLD_L = '#fff0a8';
const STEEL = '#b9c3cc';
const STEEL_D = '#6a7682';
const INK = '#2b1d10';

const wrap = (body: string, vb = '0 0 32 32') => `<svg viewBox="${vb}" width="100%" height="100%" aria-hidden="true" focusable="false">${body}</svg>`;

export type IconName =
  | 'coin'
  | 'bag'
  | 'sword'
  | 'shield'
  | 'swords'
  | 'checker'
  | 'scroll'
  | 'swap'
  | 'gear'
  | 'globe'
  | 'camera'
  | 'close'
  | 'dice'
  | 'seal'
  | 'crown'
  | 'gavel'
  | 'castle'
  | 'next'
  | 'note'
  | 'chain';

const ICONS: Record<IconName, string> = {
  coin: wrap(
    `<circle cx="16" cy="16" r="13" fill="${GOLD_D}"/><circle cx="16" cy="15" r="12" fill="${GOLD}"/><circle cx="16" cy="15" r="8.5" fill="none" stroke="${GOLD_D}" stroke-width="1.6"/><path d="M12 9.5c2-1.6 6-1.6 8 0" fill="none" stroke="${GOLD_L}" stroke-width="1.8" stroke-linecap="round"/><text x="16" y="19.4" font-size="11" font-weight="800" text-anchor="middle" fill="${GOLD_D}" font-family="Georgia,serif">$</text>`,
  ),
  bag: wrap(
    `<path d="M11 6c1.6 1.8 8.4 1.8 10 0l-1.2 4.6c5 2.4 7.6 7.8 6 12.2-1.2 3.2-4.6 4.6-9.8 4.6s-8.6-1.4-9.8-4.6c-1.6-4.4 1-9.8 6-12.2z" fill="#c8963c" stroke="${GOLD_D}" stroke-width="1.4"/><path d="M12.4 10.4c2.2 1.4 4.8 1.4 7.2 0" fill="none" stroke="${INK}" stroke-width="1.6" stroke-linecap="round"/><text x="16" y="23" font-size="10" font-weight="800" text-anchor="middle" fill="${INK}" font-family="Georgia,serif">$</text>`,
  ),
  sword: wrap(
    `<path d="M16 2l3 3v13h-6V5z" fill="${STEEL}" stroke="${STEEL_D}" stroke-width="1"/><path d="M16 3v15" stroke="#eef3f7" stroke-width="1.4"/><rect x="9" y="18" width="14" height="3.2" rx="1.2" fill="${GOLD}" stroke="${GOLD_D}"/><rect x="14.4" y="21" width="3.2" height="6" fill="#7a4a24"/><circle cx="16" cy="28.4" r="2" fill="${GOLD}" stroke="${GOLD_D}"/>`,
  ),
  shield: wrap(
    `<path d="M16 2l11 4v9c0 7-5 12-11 15C10 27 5 22 5 15V6z" fill="${STEEL}" stroke="${STEEL_D}" stroke-width="1.6"/><path d="M16 5.4l8 2.9v6.6c0 5.2-3.6 8.8-8 11.2-4.4-2.4-8-6-8-11.2V8.3z" fill="${GOLD}" stroke="${GOLD_D}" stroke-width="1"/><path d="M16 5.4v20.7" stroke="${GOLD_D}" stroke-width="1"/>`,
  ),
  swords: wrap(
    `<path d="M5 5l3-2 10 14-3 3z" fill="${STEEL}" stroke="${STEEL_D}"/><path d="M27 5l-3-2-10 14 3 3z" fill="${STEEL}" stroke="${STEEL_D}"/><rect x="4" y="19" width="9" height="2.6" rx="1" transform="rotate(-40 8.5 20.3)" fill="${GOLD}" stroke="${GOLD_D}"/><rect x="19" y="19" width="9" height="2.6" rx="1" transform="rotate(40 23.5 20.3)" fill="${GOLD}" stroke="${GOLD_D}"/><path d="M9 24l-3 4M23 24l3 4" stroke="#7a4a24" stroke-width="2.4" stroke-linecap="round"/>`,
  ),
  checker: wrap(
    `<path d="M16 2l11 4v9c0 7-5 12-11 15C10 27 5 22 5 15V6z" fill="${STEEL}" stroke="${STEEL_D}" stroke-width="1.6"/><path d="M16 5.4l8 2.9v6.6c0 5.2-3.6 8.8-8 11.2-4.4-2.4-8-6-8-11.2V8.3z" fill="${GOLD}"/><path d="M16 5.4h8v9.4h-8zM8 14.8h8v11.3c-4.4-2.4-8-6-8-11.3z" fill="${INK}"/>`,
  ),
  scroll: wrap(
    `<path d="M8 6h16c2 0 3 1 3 3v14c0 2-1 3-3 3H8c-2 0-3-1-3-3V9c0-2 1-3 3-3z" fill="#f0e2bc" stroke="${GOLD_D}" stroke-width="1.4"/><ellipse cx="8" cy="6" rx="3" ry="2.6" fill="#d8c18a" stroke="${GOLD_D}"/><ellipse cx="24" cy="26" rx="3" ry="2.6" fill="#d8c18a" stroke="${GOLD_D}"/><path d="M11 12h10M11 16h10M11 20h7" stroke="${INK}" stroke-width="1.6" stroke-linecap="round"/>`,
  ),
  swap: wrap(
    `<path d="M5 11h16V6l7 7-7 7v-5H5z" fill="${GOLD}" stroke="${GOLD_D}" stroke-width="1.4" stroke-linejoin="round" transform="translate(0,-2)"/><path d="M27 21H11v5l-7-7 7-7v5h16z" fill="#f4d98a" stroke="${GOLD_D}" stroke-width="1.4" stroke-linejoin="round" transform="translate(0,1)"/>`,
  ),
  gear: wrap(
    `<path d="M14 2h4l.8 3.4 2.4 1 3-1.8 2.8 2.8-1.8 3 1 2.4L30 14v4l-3.4.8-1 2.4 1.8 3-2.8 2.8-3-1.8-2.4 1L18 30h-4l-.8-3.4-2.4-1-3 1.8-2.8-2.8 1.8-3-1-2.4L2 18v-4l3.4-.8 1-2.4-1.8-3L7.4 5.0l3 1.8 2.4-1z" fill="${GOLD}" stroke="${GOLD_D}" stroke-width="1.4" stroke-linejoin="round"/><circle cx="16" cy="16" r="5" fill="#5a3b22" stroke="${GOLD_D}" stroke-width="1.4"/>`,
  ),
  globe: wrap(
    `<circle cx="16" cy="16" r="12" fill="#3f7fb0" stroke="${GOLD_D}" stroke-width="1.6"/><path d="M4 16h24M16 4c-5 4-5 20 0 24M16 4c5 4 5 20 0 24" fill="none" stroke="#bfe0f0" stroke-width="1.4"/><path d="M6 10c4 1 8 0 10-3M18 24c3-1 6-4 8-8" fill="none" stroke="#7ec27a" stroke-width="2.2" stroke-linecap="round"/>`,
  ),
  camera: wrap(
    `<path d="M16 5a11 11 0 1 0 10.5 14.4" fill="none" stroke="${GOLD}" stroke-width="3.4" stroke-linecap="round"/><path d="M22 3l5.4 5.4L19 11z" fill="${GOLD}" stroke="${GOLD_D}" stroke-linejoin="round"/><circle cx="16" cy="16" r="3.2" fill="${GOLD_L}"/>`,
  ),
  close: wrap(`<path d="M8 8l16 16M24 8L8 24" stroke="${GOLD}" stroke-width="4.4" stroke-linecap="round"/><path d="M8 8l16 16M24 8L8 24" stroke="${GOLD_D}" stroke-width="1" stroke-linecap="round"/>`),
  dice: wrap(
    `<rect x="4" y="4" width="24" height="24" rx="5" fill="#f4ead2" stroke="${GOLD_D}" stroke-width="1.6"/><circle cx="11" cy="11" r="2.4" fill="${INK}"/><circle cx="21" cy="11" r="2.4" fill="${INK}"/><circle cx="16" cy="16" r="2.4" fill="${INK}"/><circle cx="11" cy="21" r="2.4" fill="${INK}"/><circle cx="21" cy="21" r="2.4" fill="${INK}"/>`,
  ),
  seal: wrap(
    `<path d="M16 1l3.4 2.6 4.2-.4 1.6 3.9 3.8 1.9-.6 4.2 2.4 3.5-2.4 3.5.6 4.2-3.8 1.9-1.6 3.9-4.2-.4L16 31l-3.4-2.6-4.2.4-1.6-3.9-3.8-1.9.6-4.2L1.2 16l2.4-3.5-.6-4.2 3.8-1.9 1.6-3.9 4.2.4z" fill="#b3261e" stroke="#6e130e" stroke-width="1.4"/><circle cx="16" cy="16" r="9" fill="none" stroke="#e0584a" stroke-width="1.6"/><circle cx="14" cy="13" r="4" fill="#d9483c" opacity=".7"/>`,
  ),
  crown: wrap(`<path d="M4 24l-1-14 7 6 6-10 6 10 7-6-1 14z" fill="${GOLD}" stroke="${GOLD_D}" stroke-width="1.6" stroke-linejoin="round"/><rect x="4" y="24" width="24" height="4" rx="1" fill="${GOLD_D}"/>`),
  gavel: wrap(`<rect x="12" y="3" width="14" height="8" rx="2" transform="rotate(35 19 7)" fill="#7a4a24" stroke="${INK}"/><rect x="5" y="16" width="5" height="14" rx="2" transform="rotate(-50 8 24)" fill="#a8743a" stroke="${INK}"/><rect x="4" y="26" width="14" height="3" rx="1.4" fill="${GOLD_D}"/>`),
  castle: wrap(
    `<path d="M4 28V12h4v-3h3v3h2V8h6v4h2V9h3v3h4v16z" fill="#b8b2a4" stroke="#5f594e" stroke-width="1.4"/><path d="M13 28v-8a3 3 0 0 1 6 0v8z" fill="#3b2716"/><rect x="7" y="15" width="3" height="4" fill="#3b2716"/><rect x="22" y="15" width="3" height="4" fill="#3b2716"/>`,
  ),
  next: wrap(`<path d="M5 6l11 10L5 26zM16 6l11 10-11 10z" fill="${GOLD}" stroke="${GOLD_D}" stroke-width="1.6" stroke-linejoin="round"/>`),
  note: wrap(`<path d="M12 24V7l14-3v16" fill="none" stroke="${GOLD}" stroke-width="3" stroke-linejoin="round"/><ellipse cx="9" cy="24.5" rx="4.4" ry="3.4" fill="${GOLD}" stroke="${GOLD_D}" stroke-width="1.4"/><ellipse cx="23" cy="21" rx="4.4" ry="3.4" fill="${GOLD}" stroke="${GOLD_D}" stroke-width="1.4"/>`),
  chain: wrap(`<g fill="none" stroke="#8a929a" stroke-width="2.6"><rect x="3" y="12" width="12" height="8" rx="4"/><rect x="11" y="12" width="12" height="8" rx="4"/><rect x="19" y="12" width="12" height="8" rx="4"/></g>`),
};

export function icon(name: IconName, cls = ''): HTMLElement {
  const el = document.createElement('span');
  el.className = `ic ic-${name} ${cls}`.trim();
  el.innerHTML = ICONS[name]; // ค่าคงที่ในไฟล์นี้เท่านั้น
  return el;
}

/** ตราประจำที่นั่ง 0-3 (ตามรูป reference: ดาบ / โล่ / ดาบไขว้ / โล่ลายหมากรุก) */
export const EMBLEM: IconName[] = ['shield', 'sword', 'swords', 'checker'];
