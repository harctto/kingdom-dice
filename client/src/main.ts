import '@fontsource/cinzel/600.css';
import '@fontsource/cinzel/700.css';
import '@fontsource/sarabun/400.css';
import '@fontsource/sarabun/700.css';
import '@fontsource/kanit/400.css';
import '@fontsource/kanit/500.css';
import '@fontsource/kanit/600.css';
import '@fontsource/kanit/700.css';
import '@fontsource/kanit/800.css';
import './medieval.css';
import './hud.css';
import './hud-img.css';
import './banner.css';
import './pick.css';
import './kingdom.css';
import type { PlayerInfo, ServerMsg } from '../../shared/protocol.ts';
import type { GameEvent, GameState } from '../../shared/types.ts';
import { mount, toast } from './dom.ts';
import { renderLobby, renderMatchLobby, renderMenu, type RoomView } from './lobby.ts';
import { Net } from './net.ts';
import { renderPick } from './pick.ts';
import { h } from './dom.ts';
import { sfx } from './audio.ts';
import { onLang, t, tr } from './i18n.ts';
import type { GameView } from './game/view.ts';
import { embedded, takeLaunchToken, toPlatform } from './naka-platform.client.ts';

type RoomMsg = Extract<ServerMsg, { t: 'room' }>;

const SESSION_KEY = 'monopoly.session'; // sessionStorage: { code, token } สำหรับ resume หลัง reload/หลุด

interface Session {
  code: string;
  token: string;
  naka?: boolean;
}

const readSession = (): Session | null => {
  try {
    const raw = sessionStorage.getItem(SESSION_KEY);
    return raw ? (JSON.parse(raw) as Session) : null;
  } catch {
    return null;
  }
};
const writeSession = (s: Session | null) => {
  try {
    if (s) sessionStorage.setItem(SESSION_KEY, JSON.stringify(s));
    else sessionStorage.removeItem(SESSION_KEY);
  } catch {
    // ไม่มี sessionStorage: reconnect อัตโนมัติยังใช้ได้แค่ในแท็บเดิม ไม่ resume หลัง reload
  }
};

// ?room=ABCD → ลิงก์เชิญ
const invite = (() => {
  const c = new URLSearchParams(location.search).get('room');
  return c && /^[A-Za-z]{4}$/.test(c) ? c.toUpperCase() : null;
})();

// ---------- โหมดแพลตฟอร์ม (NAKALITE): เปิดใน iframe ด้วย #token, ไม่มีเมนู/รหัสห้อง/rematch ----------
const launchToken = takeLaunchToken(); // อ่านแล้วลบออกจาก address bar ทันที
const net = new Net();
let session: Session | null = readSession();
let naka = launchToken !== null || session?.naka === true;
let welcomed = false;
let nakaNote: string | null = null; // ข้อความบนการ์ดโหมดแพลตฟอร์ม (error / ออกแล้ว); null = กำลังเชื่อมต่อ
let readySent = false;
let endedSent = false;
const platformReady = () => {
  if (readySent) return;
  readySent = true;
  toPlatform({ type: 'ready' });
};
let me = -1;
let room: RoomMsg | null = null;
let resuming = false;
let left = false; // กดออกใน iframe ของ platform แล้ว: คงจอเดิมไว้จน platform พากลับ lobby

// ---------- หน้าเกม 3D (โหลดแบบ lazy: เมนู/ห้องรอไม่ต้องรอ three.js) ----------
let gv: GameView | null = null;
let gvLoading = false;
let pendingGames: { state: GameState; events: GameEvent[]; turnMs?: number }[] = [];
let clockStart: number | null = null; // เวลาเครื่องนี้ตอนที่เกมเริ่ม (จาก elapsedMs ที่ server ส่งมากับ room)

async function ensureGameView(first: GameState, firstTurnMs?: number): Promise<void> {
  if (gv || gvLoading) return;
  gvLoading = true;
  try {
    const { GameView } = await import('./game/view.ts');
    if (!room || room.state === 'lobby') return; // ออกจากเกมระหว่างโหลด
    const view = new GameView({ me, ...(room.match ? { match: true } : {}), send: (a) => net.send({ t: 'act', a }), emote: (e) => net.send({ t: 'emote', e }), rematch: () => net.send({ t: 'rematch' }), leave, getPing: () => net.latency, ...(import.meta.env.DEV ? { devEnd: () => net.send({ t: 'dev', a: 'end' }) } : {}) });
    gv = view;
    if (import.meta.env.DEV) (window as unknown as { __view?: GameView }).__view = view; // ตัวช่วยดีบัก (dev เท่านั้น)
    document.getElementById('app')?.classList.add('game-mode');
    mount(view.el);
    view.setRoom(room.players as PlayerInfo[], room.state, room.host);
    view.setClock(clockStart);
    await view.start(first);
    platformReady();
    view.setTurnTimer(first, firstTurnMs);
    const rest = pendingGames;
    pendingGames = [];
    for (const g of rest) view.onGame(g.state, g.events, g.turnMs);
  } catch (e) {
    console.error(e);
    toast(t('toast.loadFail'));
  } finally {
    gvLoading = false;
  }
}

function disposeGameView(): void {
  gv?.dispose();
  gv = null;
  gvLoading = false;
  pendingGames = [];
  clockStart = null;
  document.getElementById('app')?.classList.remove('game-mode');
}

const view = (): RoomView | null => (room ? { room, me, send: (m) => net.send(m), leave } : null);

function leave(): void {
  net.send({ t: 'leave' });
  if (naka) toPlatform({ type: 'leave' });
  if (naka && embedded) {
    // ไม่วาดหน้ารองรับ (กันกระพริบก่อน platform เปลี่ยนหน้า) และไม่รับข้อความจาก server อีก
    left = true;
    writeSession(null);
    session = null;
    return;
  }
  reset(naka ? t('naka.left') : undefined);
}

function reset(notice?: string): void {
  writeSession(null);
  session = null;
  room = null;
  me = -1;
  resuming = false;
  disposeGameView();
  if (naka) nakaNote = notice ?? t('naka.left');
  else if (notice) toast(notice);
  render();
}

/** การ์ดโหมดแพลตฟอร์ม: กำลังเชื่อมต่อ / ข้อผิดพลาด (มีปุ่มกลับไปหน้า platform) */
function nakaCard(): HTMLElement {
  return h(
    'main',
    { class: 'card' },
    h('h2', {}, nakaNote === null ? t('naka.connecting') : nakaNote),
    nakaNote === null ? h('p', { class: 'sub' }, t('lobby.loadingSub')) : h('button', { class: 'primary', type: 'button', onclick: () => toPlatform({ type: 'leave' }) }, t('naka.back')),
  );
}

function render(): void {
  const v = view();
  if (!v && naka) {
    mount(nakaCard());
    return;
  }
  if (!v) {
    mount(renderMenu((m) => net.send(m), invite, net.status === 'open' && !resuming));
    return;
  }
  if (v.room.state === 'lobby') {
    disposeGameView();
    mount(v.room.match ? renderMatchLobby(v) : renderLobby(v));
    platformReady();
    return;
  }
  // หน้าเลือกลูกเต๋า (หลังกดเริ่ม ก่อนมีเกม)
  if (!gv && v.room.pick) {
    mount(renderPick(v));
    platformReady();
    return;
  }
  // playing / ended: หน้าเกมเป็นตัวจัดการเอง (ไม่ mount ซ้ำ)
  if (!gv) mount(h('main', { class: 'card' }, h('h2', {}, t('lobby.loadingTitle')), h('p', { class: 'sub' }, t('lobby.loadingSub'))));
}

net.onStatus = (status) => {
  if (status === 'open') {
    if (launchToken !== null && !welcomed) {
      net.send({ t: 'join', mode: 'naka', name: '', avatar: 0, token: launchToken });
    } else if (session) {
      resuming = true;
      net.send({ t: 'resume', code: session.code, token: session.token });
    }
  }
  if (!room) render(); // อัปเดตสถานะปุ่มในเมนู
};

net.onMessage = (msg) => {
  if (left) return;
  switch (msg.t) {
    case 'welcome':
      me = msg.you;
      session = { code: msg.code, token: msg.token, ...(naka ? { naka: true } : {}) };
      writeSession(session);
      resuming = false;
      welcomed = true;
      nakaNote = null;
      return;
    case 'room':
      room = msg;
      if (msg.elapsedMs !== undefined) clockStart = Date.now() - msg.elapsedMs;
      if (msg.match) naka = true;
      if (msg.state === 'ended' && !endedSent) {
        endedSent = true;
        toPlatform({ type: 'ended' });
      }
      if (gv) {
        gv.setRoom(msg.players, msg.state, msg.host);
        gv.setClock(clockStart);
      }
      return render();
    case 'game':
      if (gv) gv.onGame(msg.state, msg.events, msg.turnMs);
      else {
        pendingGames.push({ state: msg.state, events: msg.events, ...(msg.turnMs === undefined ? {} : { turnMs: msg.turnMs }) });
        if (!gvLoading) {
          const first = pendingGames.shift()!;
          void ensureGameView(first.state, first.turnMs);
        }
      }
      return;
    case 'emote':
      gv?.onEmote(msg.from, msg.e);
      return;
    case 'kicked':
      return reset(t('toast.removed'));
    case 'closed':
      return reset(t('toast.closed', { reason: msg.reason }));
    case 'error':
      if (naka && !room) {
        nakaNote = tr(msg.msg);
        resuming = false;
        return render();
      }
      if (resuming) return reset(); // ห้อง/ที่นั่งเดิมไม่อยู่แล้ว → กลับเมนูเงียบ ๆ
      gv?.unlockDock();
      toast(tr(msg.msg));
      return;
  }
};

// เปลี่ยนภาษา → วาดเมนู/ห้องรอใหม่ (หน้าเกม 3D จัดการเองผ่าน onLang ใน GameView)
onLang(() => {
  if (!gv) render();
});

// เสียง: ปลดล็อกหลังกดครั้งแรก (นโยบาย autoplay) + เสียงคลิกทุกปุ่ม
document.addEventListener('pointerdown', (e) => {
  sfx.unlock();
  sfx.startMusic();
  if ((e.target as HTMLElement | null)?.closest('button')) sfx.click();
});
document.addEventListener('keydown', () => sfx.unlock());

render();
net.connect();
