// helper สร้าง DOM แบบปลอดภัย (ใช้ textContent เสมอ ไม่มี innerHTML กับข้อมูลผู้เล่น)

type Child = Node | string | null | false | undefined;
type Attrs = Record<string, string | number | boolean | ((e: Event) => void) | undefined>;

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Attrs = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === false) continue;
    if (typeof v === 'function') el.addEventListener(k.replace(/^on/, '').toLowerCase(), v);
    else if (k === 'class') el.className = String(v);
    else if (v === true) el.setAttribute(k, '');
    else el.setAttribute(k, String(v));
  }
  for (const c of children) {
    if (c === null || c === false || c === undefined) continue;
    el.append(typeof c === 'string' ? document.createTextNode(c) : c);
  }
  return el;
}

const toastEl = () => document.getElementById('toast') as HTMLElement;
let toastTimer = 0;

export function toast(msg: string, kind: 'error' | 'info' = 'error'): void {
  const el = toastEl();
  el.textContent = msg;
  el.className = `show ${kind === 'info' ? 'info' : ''}`;
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => (el.className = ''), 3500);
}

export function mount(node: Node): void {
  const app = document.getElementById('app') as HTMLElement;
  app.replaceChildren(node);
}
