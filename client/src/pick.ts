// หน้าเลือกลูกเต๋า: แสดงหลังกดเริ่มเกม (state = playing แต่ server ยังไม่มีเกม). เลือกก่อนได้ก่อน เลือกซ้ำกันไม่ได้ เปลี่ยนใจได้จนกว่าจะล็อก
// หน้านี้ถูกวาดใหม่ทุกครั้งที่ server ส่ง room (มีรายการที่เลือกแล้วล่าสุด) ส่วนที่คลิกเลือกไว้ (ยังไม่ยืนยัน) จำไว้ในตัวแปรโมดูล
// หน้าตาอิงรูปอ้างอิง: ชิ้น UI ตัดไว้ที่ public/assets/ui/pick/ (scripts/dice/cut_pick_ui.py), รูปลูกเต๋าเรนเดอร์จาก Blender (diceImage)

import { DICE, DICE_IDS } from '../../shared/dice.ts';
import type { DiceId } from '../../shared/types.ts';
import { h } from './dom.ts';
import { DICE_EMOJI, diceImage } from './game/diceUi.ts';
import { seatStyle } from './game/layout.ts';
import { t } from './i18n.ts';
import type { RoomView } from './lobby.ts';

let selected: DiceId | null = null;
/** เลือกไปแล้วแต่ server ยังไม่ส่งรายการที่อัปเดตกลับมา (กันกดซ้ำ) */
let sent: DiceId | null = null;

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
  if (sent && takenBy.has(sent) && takenBy.get(sent) !== v.me) sent = null; // มีคนได้ไปก่อน
  if (!pick || (sent && picks[v.me] === sent)) sent = null; // server ยืนยันแล้ว
  const mine = sent ?? (picks[v.me] as DiceId | undefined) ?? undefined;
  const nameOf = (seat: number) => v.room.players.find((p) => p.id === seat)?.name ?? t('hud.player', { n: seat + 1 });
  if (selected && takenBy.has(selected) && takenBy.get(selected) !== v.me) selected = null; // มีคนชิงตัดหน้า: ต้องเลือกใหม่
  if (selected === mine) selected = null;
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
  // เลือกไว้แล้วและคลิกลูกอื่น = ปุ่มเปลี่ยน; ยังไม่คลิกอะไร = ป้ายรอ (ยังเปลี่ยนได้)
  const changing = () => selected !== null && selected !== mine && !locked;
  const chooseLabel = () =>
    locked ? (mine ? t('pick.starting') : t('pick.title'))
    : changing() ? t(mine ? 'pick.change' : 'pick.choose', { dice: t(`dice.${selected}.name`) })
    : mine ? t('pick.waiting') : t('pick.title');
  const choose = h('button', { class: 'pick-btn choose', type: 'button', disabled: !changing() || sent !== null }, h('span', {}, chooseLabel())) as HTMLButtonElement;
  const syncChoose = () => {
    choose.classList.toggle('done', mine !== undefined && !changing());
    choose.disabled = !changing() || sent !== null;
    choose.firstElementChild!.textContent = chooseLabel();
  };
  syncChoose();
  choose.addEventListener('click', () => {
    if (!selected) return;
    sent = selected;
    v.send({ t: 'pickDice', dice: selected });
    choose.disabled = true;
  });
  const leave = h('button', { type: 'button', class: 'pick-btn leave', onclick: v.leave }, h('span', {}, t('over.leave')));

  // ---------- รายละเอียดลูกเต๋าที่เลือก (โหมดกะทัดรัดที่การ์ดไม่แสดงคำอธิบาย) ----------
  const detail = h('div', { class: 'pick-detail', 'aria-live': 'polite' });
  const showDetail = (id: DiceId | null) => {
    if (!id) return void detail.replaceChildren(t('pick.sub'));
    const info = DICE[id];
    const kind = info.kind === 'passive' ? t('pick.passive') : `${t('pick.activeBadge')} · ${t('pick.cooldown', { n: info.cooldown })}`;
    detail.replaceChildren(h('b', {}, t(`dice.${id}.name`)), `(${kind}) ${t(`dice.${id}.desc`)}`);
  };
  showDetail(selected ?? mine ?? null);

  // ---------- การ์ดลูกเต๋า ----------
  const cards = DICE_IDS.map((id) => {
    const info = DICE[id];
    const owner = takenBy.get(id);
    const isMine = mine === id;
    const open = (owner === undefined || isMine) && !locked && sent === null;
    const card = h(
      'button',
      {
        type: 'button',
        class: `dice-card ${info.kind}${isMine ? ' mine' : ''}${owner !== undefined && !isMine ? ' taken' : ''}${selected === id ? ' sel' : ''}`,
        disabled: !open,
        style: owner !== undefined ? `--c:${seatStyle(owner).css}` : '',
        'aria-pressed': String(selected === id || isMine),
      },
      diceIcon(id),
      h('b', { class: 'dice-name' }, t(`dice.${id}.name`)),
      h(
        'span',
        { class: 'dice-tags' },
        h('span', { class: `dice-kind ${info.kind}` }, info.kind === 'passive' ? t('pick.passive') : t('pick.activeBadge')),
        info.kind === 'active' ? h('small', { class: 'dice-cd' }, t('pick.cooldown', { n: info.cooldown })) : null,
      ),
      h('span', { class: 'dice-desc' }, t(`dice.${id}.desc`)),
      owner !== undefined ? h('span', { class: 'dice-owner' }, isMine ? t('pick.mine') : t('pick.taken', { name: nameOf(owner) })) : null,
    );
    card.addEventListener('click', () => {
      selected = id === mine ? null : id;
      for (const c of grid.children) c.classList.toggle('sel', c === card && selected !== null);
      syncChoose();
      showDetail(id);
    });
    return card;
  });
  const grid = h('div', { class: 'dice-grid' }, ...cards);

  return h(
    'main',
    { class: 'pick-screen' },
    h(
      'div',
      { class: 'pick-frame' },
      h('header', { class: 'pick-head' }, h('h2', { class: 'pick-title' }, t('pick.title')), h('p', { class: 'pick-sub' }, t('pick.sub'))),
      timer,
      grid,
      detail,
      h('div', { class: 'pick-foot' }, choose, leave),
    ),
  );
}
