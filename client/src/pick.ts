// หน้าเลือกลูกเต๋า: แสดงหลังกดเริ่มเกม (state = playing แต่ server ยังไม่มีเกม). เลือกก่อนได้ก่อน เลือกซ้ำกันไม่ได้
// หน้านี้ถูกวาดใหม่ทุกครั้งที่ server ส่ง room (มีรายการที่เลือกแล้วล่าสุด) ส่วนที่คลิกเลือกไว้ (ยังไม่ยืนยัน) จำไว้ในตัวแปรโมดูล

import { DICE, DICE_IDS } from '../../shared/dice.ts';
import type { DiceId } from '../../shared/types.ts';
import { h } from './dom.ts';
import { DICE_EMOJI } from './game/diceUi.ts';
import { seatStyle } from './game/layout.ts';
import { t } from './i18n.ts';
import type { RoomView } from './lobby.ts';

/** รูปย่อ 3D ของลูกเต๋าแต่ละแบบ (เรนเดอร์ครั้งเดียวด้วย three.js ที่โหลดแบบ lazy; ระหว่างรอใช้อีโมจิ) */
const thumbCache = new Map<DiceId, string>();
let thumbsLoading = false;
function applyThumb(el: HTMLElement): void {
  const url = thumbCache.get(el.dataset.dice as DiceId);
  if (!url) return;
  el.replaceChildren(h('img', { src: url, alt: '', width: 72, height: 72 }));
  el.classList.add('thumb');
}
function loadThumbs(): void {
  if (thumbsLoading) return;
  thumbsLoading = true;
  import('./game/diceModels.ts')
    .then((m) => m.renderDiceThumbs())
    .then((map) => {
      map.forEach((url, id) => thumbCache.set(id, url));
      document.querySelectorAll<HTMLElement>('.dice-ic[data-dice]').forEach(applyThumb);
    })
    .catch(() => {
      thumbsLoading = false; // ลองใหม่ตอนวาดหน้าครั้งถัดไป
    });
}

let selected: DiceId | null = null;
/** เลือกไปแล้วแต่ server ยังไม่ส่งรายการที่อัปเดตกลับมา (กันกดซ้ำ) */
let sent: DiceId | null = null;

export function renderPick(v: RoomView): HTMLElement {
  loadThumbs();
  const pick = v.room.pick;
  const picks = pick?.picks ?? {};
  const takenBy = new Map<DiceId, number>(Object.entries(picks).map(([seat, d]) => [d as DiceId, Number(seat)]));
  if (sent && takenBy.has(sent) && takenBy.get(sent) !== v.me) sent = null; // มีคนได้ไปก่อน
  if (!pick) sent = null;
  const mine = (picks[v.me] as DiceId | undefined) ?? sent ?? undefined;
  const nameOf = (seat: number) => v.room.players.find((p) => p.id === seat)?.name ?? t('hud.player', { n: seat + 1 });
  if (selected && takenBy.has(selected)) selected = null; // มีคนชิงตัดหน้า: ต้องเลือกใหม่
  if (mine) selected = null;

  const endsAt = Date.now() + (pick?.endsInMs ?? 0);
  const timer = h('div', { class: 'pick-timer' });
  const sync = () => {
    if (pick?.locked) timer.textContent = t('pick.starting');
    else timer.textContent = t('pick.timer', { s: Math.max(0, Math.ceil((endsAt - Date.now()) / 1000)) });
  };
  sync();
  const tick = window.setInterval(() => {
    if (!timer.isConnected) return clearInterval(tick);
    sync();
  }, 250);

  const footer = h('div', { class: 'pick-foot' });
  const choose = h('button', { class: 'primary', type: 'button', disabled: selected === null || mine !== undefined || pick?.locked === true }, selected ? t('pick.choose', { dice: t(`dice.${selected}.name`) }) : t('pick.title')) as HTMLButtonElement;
  choose.addEventListener('click', () => {
    if (!selected) return;
    sent = selected;
    v.send({ t: 'pickDice', dice: selected });
    choose.disabled = true;
  });

  const cards = DICE_IDS.map((id) => {
    const info = DICE[id];
    const owner = takenBy.get(id);
    const isMine = mine === id;
    const open = owner === undefined && mine === undefined && !pick?.locked;
    const kind = info.kind === 'passive' ? t('pick.passive') : t('pick.active', { n: info.cooldown });
    const ic = h('span', { class: 'dice-ic', 'aria-hidden': 'true', 'data-dice': id }, DICE_EMOJI[id]);
    applyThumb(ic);
    const card = h(
      'button',
      {
        type: 'button',
        class: `dice-card ${info.kind}${isMine ? ' mine' : ''}${owner !== undefined && !isMine ? ' taken' : ''}${selected === id ? ' sel' : ''}`,
        disabled: !open,
        style: owner !== undefined ? `--c:${seatStyle(owner).css}` : '',
        'aria-pressed': String(selected === id),
      },
      ic,
      h('b', { class: 'dice-name' }, t(`dice.${id}.name`)),
      h('span', { class: `dice-kind ${info.kind}` }, kind),
      h('span', { class: 'dice-desc' }, t(`dice.${id}.desc`)),
      owner !== undefined ? h('span', { class: 'dice-owner' }, isMine ? t('pick.mine') : t('pick.taken', { name: nameOf(owner) })) : null,
    );
    card.addEventListener('click', () => {
      selected = id;
      for (const c of grid.children) c.classList.toggle('sel', c === card);
      choose.disabled = false;
      choose.textContent = t('pick.choose', { dice: t(`dice.${id}.name`) });
    });
    return card;
  });
  const grid = h('div', { class: 'dice-grid' }, ...cards);

  footer.append(mine ? h('div', { class: 'pick-wait' }, pick?.locked ? t('pick.starting') : t('pick.waiting')) : choose, h('button', { type: 'button', class: 'ghost', onclick: v.leave }, t('over.leave')));

  return h('main', { class: 'card pick' }, h('h2', {}, t('pick.title')), h('p', { class: 'sub' }, t('pick.sub')), timer, grid, footer);
}
