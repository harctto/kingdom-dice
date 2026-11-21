// ปุ่มอีโมจิตอบโต้ (ขวาล่าง) + แผงเลือก 8 แบบ. การแสดงสติกเกอร์ข้างแบนเนอร์ชื่ออยู่ที่ Hud.showEmote

import { EMOTES, EMOTE_COOLDOWN_MS, type EmoteId } from '../../../shared/emotes.ts';
import { h } from '../dom.ts';
import { sfx } from '../audio.ts';
import { t } from '../i18n.ts';

export const emoteUrl = (e: EmoteId): string => `assets/emotes/${e}.png`;

export class EmotePicker {
  readonly el: HTMLElement;
  private btn: HTMLButtonElement;
  private grid: HTMLElement;
  private items = new Map<EmoteId, HTMLButtonElement>();
  private coolUntil = 0;
  private coolTimer = 0;

  constructor(private send: (e: EmoteId) => void) {
    this.btn = h('button', { class: 'emote-btn', type: 'button', 'aria-expanded': 'false' }, h('img', { src: emoteUrl('mage_laugh'), alt: '', draggable: 'false' })) as HTMLButtonElement;
    this.btn.addEventListener('click', () => this.toggle());
    this.grid = h('div', { class: 'emote-grid', role: 'menu' });
    for (const e of EMOTES) {
      const b = h('button', { class: 'emote-item', type: 'button', role: 'menuitem' }, h('img', { src: emoteUrl(e), alt: '', draggable: 'false' })) as HTMLButtonElement;
      b.addEventListener('click', () => this.pick(e));
      this.items.set(e, b);
      this.grid.append(b);
    }
    this.el = h('div', { class: 'emote-wrap' }, this.grid, this.btn);
    document.addEventListener('pointerdown', this.onOutside, true);
    window.addEventListener('keydown', this.onKey);
    this.relabel();
  }

  relabel(): void {
    const label = t('hud.emotes');
    this.btn.title = label;
    this.btn.setAttribute('aria-label', label);
    for (const [e, b] of this.items) {
      b.title = t(`emote.${e}`);
      b.setAttribute('aria-label', t(`emote.${e}`));
    }
  }

  private get isOpen(): boolean {
    return this.el.classList.contains('open');
  }

  private toggle(force?: boolean): void {
    const open = force ?? !this.isOpen;
    this.el.classList.toggle('open', open);
    this.btn.setAttribute('aria-expanded', String(open));
    if (open) sfx.click();
  }

  private pick(e: EmoteId): void {
    if (performance.now() < this.coolUntil) return;
    this.send(e);
    this.toggle(false);
    // คูลดาวน์เดียวกับ server: ปุ่มหรี่ลงจนส่งได้อีก
    this.coolUntil = performance.now() + EMOTE_COOLDOWN_MS;
    this.el.classList.add('cool');
    clearTimeout(this.coolTimer);
    this.coolTimer = window.setTimeout(() => this.el.classList.remove('cool'), EMOTE_COOLDOWN_MS);
  }

  private onOutside = (ev: PointerEvent): void => {
    if (this.isOpen && !this.el.contains(ev.target as Node)) this.toggle(false);
  };

  /** Esc ปิดแผง */
  private onKey = (ev: KeyboardEvent): void => {
    if (ev.key === 'Escape' && this.isOpen) this.toggle(false);
  };

  dispose(): void {
    document.removeEventListener('pointerdown', this.onOutside, true);
    window.removeEventListener('keydown', this.onKey);
    clearTimeout(this.coolTimer);
  }
}
