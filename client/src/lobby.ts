import { AVATAR_COUNT, CODE_LENGTH, MAX_PLAYERS, MIN_PLAYERS, NAME_MAX } from '../../shared/constants.ts';
import type { ClientMsg, PlayerInfo, ServerMsg } from '../../shared/protocol.ts';
import { h, toast } from './dom.ts';
import { seatStyle } from './game/layout.ts';
import { icon } from './game/icons.ts';
import { LANGS, getLang, setLang, t } from './i18n.ts';

type RoomMsg = Extract<ServerMsg, { t: 'room' }>;

const AVATAR_COLORS = ['#f2c14e', '#e5534b', '#4aa3df', '#2fbf71', '#b07cf0', '#f08a4b', '#5fd0c4', '#e87fb4'];

function portrait(p: PlayerInfo): HTMLElement {
  const st = seatStyle(p.id);
  return h('span', { class: 'seat-portrait', style: `--c:${st.css}` },
    h('img', { src: `assets/realm/${st.character}.webp`, alt: '', draggable: 'false' }), avatarDot(p.avatar));
}

const NAME_KEY = 'monopoly.name';
const AVATAR_KEY = 'monopoly.avatar';

function store(get: boolean, key: string, value = ''): string {
  try {
    if (get) return localStorage.getItem(key) ?? '';
    localStorage.setItem(key, value);
  } catch {
    // localStorage อาจถูกบล็อก: ใช้งานต่อได้โดยไม่จำค่า
  }
  return value;
}

export function avatarDot(index: number, label?: string): HTMLElement {
  const i = ((index % AVATAR_COUNT) + AVATAR_COUNT) % AVATAR_COUNT;
  return h('span', { class: 'avatar', style: `background:${AVATAR_COLORS[i]}`, 'aria-hidden': 'true' }, label ?? String(i + 1));
}

/** ตัวเลือกภาษา (เมนูและห้องรอ) */
export function langPicker(): HTMLElement {
  const sel = h('select', { class: 'lang-select', 'aria-label': t('hud.language') });
  for (const l of LANGS) sel.append(h('option', { value: l.code, selected: l.code === getLang() }, l.label));
  sel.addEventListener('change', () => setLang(sel.value as (typeof LANGS)[number]['code']));
  return h('div', { class: 'lang-corner' }, icon('globe'), sel);
}

// ---------- เมนูหลัก ----------
export function renderMenu(send: (m: ClientMsg) => void, inviteCode: string | null, connected: boolean): HTMLElement {
  let avatar = Number(store(true, AVATAR_KEY)) || 0;
  const nameInput = h('input', { type: 'text', maxlength: NAME_MAX, placeholder: 'Guest', autocomplete: 'nickname', id: 'name' });
  nameInput.value = store(true, NAME_KEY);

  const picker = h('div', { class: 'avatars', role: 'group', 'aria-label': t('menu.avatar') });
  const drawPicker = () => {
    picker.replaceChildren(
      ...Array.from({ length: AVATAR_COUNT }, (_, i) => {
        const b = h('button', { class: 'avatar', type: 'button', 'aria-pressed': String(i === avatar), 'aria-label': `${t('menu.avatar')} ${i + 1}`, style: `background:${AVATAR_COLORS[i]}` }, String(i + 1));
        b.addEventListener('click', () => {
          avatar = i;
          drawPicker();
        });
        return b;
      }),
    );
  };
  drawPicker();

  const identity = () => {
    const name = nameInput.value.replace(/[<>]/g, '').trim().slice(0, NAME_MAX);
    store(false, NAME_KEY, name);
    store(false, AVATAR_KEY, String(avatar));
    return { name, avatar };
  };

  const publicBox = h('input', { type: 'checkbox', id: 'public' });
  const codeInput = h('input', { type: 'text', class: 'code', maxlength: CODE_LENGTH, placeholder: t('menu.code'), autocomplete: 'off', 'aria-label': t('menu.code') });
  if (inviteCode) codeInput.value = inviteCode;

  const quick = h('button', { class: inviteCode ? '' : 'primary', type: 'button', disabled: !connected }, icon('dice'), t('menu.quick'));
  quick.addEventListener('click', () => send({ t: 'join', mode: 'quick', ...identity() }));

  const create = h('button', { type: 'button', disabled: !connected }, icon('castle'), t('menu.create'));
  create.addEventListener('click', () => send({ t: 'join', mode: 'create', ...identity(), opts: { seats: MAX_PLAYERS, isPublic: publicBox.checked } }));

  const joinCode = () => {
    const code = codeInput.value.trim().toUpperCase();
    if (code.length !== CODE_LENGTH) return toast(t('menu.codeErr', { n: CODE_LENGTH }));
    send({ t: 'join', mode: 'code', ...identity(), code });
  };
  const join = h('button', { class: inviteCode ? 'primary' : '', type: 'button', disabled: !connected }, inviteCode ? t('menu.joinRoom', { code: inviteCode }) : t('menu.join'));
  join.addEventListener('click', joinCode);
  codeInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') joinCode();
  });

  return h(
    'main',
    { class: 'card menu' },
    langPicker(),
    h('header', {}, h('div', { class: 'crest' }, icon('crown')), h('h1', {}, 'Kingdom Dice'), h('p', { class: 'sub' }, connected ? t('menu.sub') : t('menu.connecting'))),
    h('label', { class: 'field', for: 'name' }, t('menu.name'), nameInput),
    h('div', { class: 'field' }, t('menu.avatar'), picker),
    inviteCode ? join : quick,
    h('hr', { class: 'divider' }),
    h('div', { class: 'stack' }, create, h('label', { class: 'row', for: 'public' }, publicBox, t('menu.public'))),
    h('hr', { class: 'divider' }),
    inviteCode ? quick : h('div', { class: 'row' }, h('div', { class: 'grow' }, codeInput), join),
  );
}

// ---------- ห้องรอของ match จากแพลตฟอร์ม: ไม่มีรหัส/ready/host ----------
export function renderMatchLobby(v: RoomView): HTMLElement {
  const { room, me } = v;
  const seats = h('ul', { class: 'seats' });
  for (const p of room.players) {
    seats.append(
      h(
        'li',
        { class: `seat${p.connected ? '' : ' offline'}` },
        portrait(p),
        h('span', { class: 'name' }, p.name, p.id === me ? h('span', { class: 'you' }, ` ${t('lobby.you')}`) : null),
        p.bot ? h('span', { class: 'tag' }, t('lobby.bot')) : null,
        !p.connected && !p.bot ? h('span', { class: 'tag' }, t('lobby.waiting')) : null,
      ),
    );
  }
  return h('main', { class: 'card' }, langPicker(), h('h2', {}, t('naka.waitTitle')), seats, h('p', { class: 'sub' }, t('naka.waitSub')), h('div', { class: 'row wrap' }, h('button', { type: 'button', onclick: v.leave }, t('lobby.leave'))));
}

// ---------- ห้องรอ ----------
export interface RoomView {
  room: RoomMsg;
  me: number;
  send: (m: ClientMsg) => void;
  leave: () => void;
}

export function renderLobby(v: RoomView): HTMLElement {
  const { room, me, send } = v;
  const auto = room.host < 0;
  const isHost = room.host === me;
  const byId = new Map<number, PlayerInfo>(room.players.map((p) => [p.id, p]));
  const mine = byId.get(me);

  const link = `${location.origin}${location.pathname}?room=${room.code}`;
  const copy = (text: string, what: string) => {
    navigator.clipboard?.writeText(text).then(
      () => toast(t('lobby.copied', { what }), 'info'),
      () => toast(t('lobby.copyFail', { text })),
    );
  };

  const seats = h('ul', { class: 'seats' });
  for (let i = 0; i < room.opts.seats; i++) {
    const p = byId.get(i);
    if (!p) {
      seats.append(h('li', { class: 'seat empty' }, t('lobby.empty')));
      continue;
    }
    seats.append(
      h(
        'li',
        { class: `seat${p.connected ? '' : ' offline'}` },
        portrait(p),
        h('span', { class: 'name' }, p.id === room.host ? icon('crown', 'ic-inline') : null, p.name, p.id === me ? h('span', { class: 'you' }, ` ${t('lobby.you')}`) : null),
        p.bot ? h('span', { class: 'tag' }, t('lobby.bot')) : null,
        !p.connected ? h('span', { class: 'tag' }, t('lobby.reconnecting')) : null,
        p.ready ? h('span', { class: 'badge ready' }, t('lobby.ready')) : h('span', { class: 'badge' }, t('lobby.waiting')),
        isHost && p.id !== me ? h('button', { class: 'small danger', type: 'button', 'aria-label': `${t('lobby.kick')} ${p.name}`, onclick: () => send({ t: 'host', a: 'kick', id: p.id }) }, t('lobby.kick')) : null,
      ),
    );
  }

  const ready = h('button', { class: mine?.ready ? '' : 'primary', type: 'button' }, mine?.ready ? t('lobby.unready') : t('lobby.ready'));
  ready.addEventListener('click', () => send({ t: 'ready', v: !mine?.ready }));
  const leave = h('button', { type: 'button' }, t('lobby.leave'));
  leave.addEventListener('click', v.leave);

  const startable = room.players.length === MIN_PLAYERS && room.players.every((p) => p.ready && p.connected);
  const hostBar = !isHost
    ? null
    : (() => {
        const start = h('button', { class: 'primary', type: 'button', disabled: !startable }, t('lobby.start'));
        start.addEventListener('click', () => send({ t: 'host', a: 'start' }));
        const add = h('button', { type: 'button', disabled: room.players.length >= room.opts.seats }, t('lobby.addBot'));
        add.addEventListener('click', () => send({ t: 'host', a: 'addBot' }));
        const rem = h('button', { type: 'button', disabled: !room.players.some((p) => p.bot) }, t('lobby.removeBot'));
        rem.addEventListener('click', () => send({ t: 'host', a: 'removeBot' }));
        const pub = h('input', { type: 'checkbox', checked: room.opts.isPublic });
        pub.addEventListener('change', () => send({ t: 'host', a: 'opts', opts: { isPublic: pub.checked } }));
        return h('div', { class: 'stack' }, h('div', { class: 'row wrap' }, import.meta.env.DEV ? add : null, import.meta.env.DEV ? rem : null, h('label', { class: 'row' }, pub, t('lobby.public'))), start);
      })();

  const cycle = h('button', { class: 'small', type: 'button' }, t('lobby.avatar'));
  cycle.addEventListener('click', () => send({ t: 'avatar', v: ((mine?.avatar ?? 0) + 1) % AVATAR_COUNT }));

  const status = room.players.length < MIN_PLAYERS ? t('lobby.needMore', { n: MIN_PLAYERS - room.players.length, max: MIN_PLAYERS }) : auto ? t('lobby.starting') : startable ? t('lobby.allReady') : t('lobby.waitReady');

  return h(
    'main',
    { class: 'card' },
    langPicker(),
    h('div', { class: 'codebox' }, h('span', { class: 'code', 'aria-label': 'Room code' }, room.code), h('div', { class: 'row' }, h('button', { class: 'small', type: 'button', onclick: () => copy(room.code, t('lobby.what.code')) }, t('lobby.copyCode')), h('button', { class: 'small', type: 'button', onclick: () => copy(link, t('lobby.what.link')) }, t('lobby.copyLink')))),
    h('h2', {}, t('lobby.players', { n: room.players.length, max: room.opts.seats })),
    seats,
    h('p', { class: 'sub' }, status),
    h('div', { class: 'row wrap' }, h('div', { class: 'grow' }, ready), cycle, leave),
    hostBar,
    !auto && !isHost ? h('p', { class: 'sub' }, t('lobby.waitHost')) : null,
  );
}
