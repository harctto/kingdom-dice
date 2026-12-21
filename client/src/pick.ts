// หน้าเลือกลูกเต๋า: แสดงหลังกดเริ่มเกม (state = playing แต่ server ยังไม่มีเกม). เลือกก่อนได้ก่อน เลือกซ้ำกันไม่ได้ เปลี่ยนใจได้จนกว่าจะล็อก
// หน้านี้ถูกวาดใหม่ทุกครั้งที่ server ส่ง room (มีรายการที่เลือกแล้วล่าสุด) คลิกการ์ด = จองทันที: หน้านี้ไม่เก็บสถานะการเลือกเอง แสดงตามที่ server ส่งเท่านั้น (ทุกคนเห็นตรงกัน ไฮไลต์ซ้ำกันไม่ได้)

import { DICE, DICE_IDS } from '../../shared/dice.ts';
import type { DiceId } from '../../shared/types.ts';
import { h } from './dom.ts';
import { DICE_EMOJI, diceImage } from './game/diceUi.ts';
import { seatStyle } from './game/layout.ts';
import { t } from './i18n.ts';
import type { RoomView } from './lobby.ts';

/** เวลาที่เหลือไม่เกินนี้ (วินาที) นาฬิกาเป็นสีแดงกะพริบ */
const LOW_SEC = 5;

function diceIcon(id: DiceId): HTMLElement {
  const img = h('img', { class: 'dice-img', src: diceImage(id), alt: '', width: 96, height: 96, draggable: 'false' });
  // ไม่มีรูป (โหลดไม่ได้) → ใช้อีโมจิแทน
  img.addEventListener('error', () => img.replaceWith(h('span', { class: 'dice-img dice-emoji', 'aria-hidden': 'true' }, DICE_EMOJI[id])), { once: true });
  return img;
}

export function renderPick(v: RoomView): HTMLElement {
  const pick = v.room.pick;
  const picks = pick?.picks ?? {};
  const takenBy = new Map<DiceId, number>(Object.entries(picks).map(([seat, d]) => [d as DiceId, Number(seat)]));
  const mine = picks[v.me] as DiceId | undefined;
  const nameOf = (seat: number) => v.room.players.find((p) => p.id === seat)?.name ?? t('hud.player', { n: seat + 1 });
  const locked = pick?.locked === true;

  // ---------- นาฬิกา ----------
  const endsAt = Date.now() + (pick?.endsInMs ?? 0);
  const num = h('span', { class: 'pt-num' });
  const timer = h('div', { class: 'pick-timer', role: 'timer', 'aria-live': 'off' }, num);
  const sync = () => {
    const left = Math.max(0, Math.ceil((endsAt - Date.now()) / 1000));
    num.textContent = locked ? '✓' : t('pick.timer', { s: left });
    timer.classList.toggle('low', !locked && left <= LOW_SEC);
  };
  sync();
  const tick = window.setInterval(() => {
    if (!timer.isConnected) return clearInterval(tick);
    sync();
  }, 250);

  // ---------- ปุ่มล่าง ----------
  // ป้ายสถานะ (กดไม่ได้): การเลือกเกิดตอนคลิกการ์ดแล้ว
  const status = h(
    'div',
    { class: `pick-status${mine ? ' done' : ''}`, role: 'status' },
    mine ? diceIcon(mine) : null,
    h('span', {}, locked ? (mine ? t('pick.starting') : t('pick.title')) : mine ? t('pick.waiting') : t('pick.title')),
  );
  const leave = h('button', { type: 'button', class: 'pick-btn leave', onclick: v.leave }, h('span', {}, t('over.leave')));

  // ---------- การ์ดลูกเต๋า ----------
  const cards = DICE_IDS.map((id) => {
    const info = DICE[id];
    const owner = takenBy.get(id);
    const isMine = mine === id;
    const open = (owner === undefined || isMine) && !locked;
    const card = h(
      'button',
      {
        type: 'button',
        class: `dice-card ${info.kind}${isMine ? ' mine' : ''}${owner !== undefined && !isMine ? ' taken' : ''}`,
        disabled: !open,
        style: owner !== undefined ? `--c:${seatStyle(owner).css}` : '',
        'aria-pressed': String(isMine),
      },
      h('span', { class: 'dice-art' }, diceIcon(id)),
      h('b', { class: 'dice-name' }, t(`dice.${id}.name`)),
      h(
        'span',
        { class: 'dice-tags' },
        h('span', { class: `dice-kind ${info.kind}` }, info.kind === 'passive' ? t('pick.passive') : t('pick.activeBadge')),
        info.kind === 'active' ? h('small', { class: 'dice-cd' }, t('pick.cooldown', { n: info.cooldown })) : null,
      ),
      h('span', { class: 'dice-desc' }, t(`dice.${id}.desc`)),
      owner !== undefined ? h('span', { class: 'dice-owner' }, isMine ? `✓ ${t('pick.mine')}` : t('pick.taken', { name: nameOf(owner) })) : null,
    );
    card.addEventListener('click', () => {
      if (!isMine) v.send({ t: 'pickDice', dice: id }); // ถ้ามีคนได้ไปก่อน server ตอบ error และ room ที่ส่งมาจะแสดงว่าถูกจองแล้ว
    });
    return card;
  });
  // หน้านี้ถูกวาดใหม่ทุกครั้งที่มีคนเลือก: คงตำแหน่งเลื่อนของตารางไว้ (มือถือ)
  const scrolled = document.querySelector('.dice-grid')?.scrollTop ?? 0;
  const grid = h('div', { class: 'dice-grid' }, ...cards);
  if (scrolled) queueMicrotask(() => (grid.scrollTop = scrolled));

  return h(
    'main',
    { class: 'pick-screen' },
    h(
      'div',
      { class: 'pick-frame' },
      h('header', { class: 'pick-head' }, h('h2', { class: 'pick-title' }, t('pick.title')), h('p', { class: 'pick-sub' }, t('pick.sub'))),
      timer,
      grid,
      h('div', { class: 'pick-foot' }, status, leave),
    ),
  );
}
