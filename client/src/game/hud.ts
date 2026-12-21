import { SQUARES, groupSquares, square } from '../../../shared/board.ts';
import type { GameActionMsg, PlayerInfo, RoomState } from '../../../shared/protocol.ts';
import { DICE } from '../../../shared/dice.ts';
import { FATE_REWARD, FATE_SURVIVE_MIN, buildBlocker, buildCost, buyPrice, buyoutPrice, jailFine, netWorth, railTargets, sellValue, skillBlocker, skillTargets, standings, unmortgageCost, whoActs } from '../../../shared/rules.ts';
import type { EmoteId } from '../../../shared/emotes.ts';
import type { DiceId, EventId, GameState, TradeSide } from '../../../shared/types.ts';
import { h, toast } from '../dom.ts';
import { sfx } from '../audio.ts';
import { LANGS, cardText, getLang, onLang, setLang, sqName, t } from '../i18n.ts';
import { camFollow } from './camSetting.ts';
import { DICE_EMOJI, diceImage } from './diceUi.ts';
import { EmotePicker } from './emotes.ts';
import { EMBLEM, icon, type IconName } from './icons.ts';
import { GROUP_COLORS, seatStyle } from './layout.ts';

type Panel = { t: 'none' } | { t: 'props'; who: number } | { t: 'trade' } | { t: 'info'; square: number } | { t: 'menu' } | { t: 'lang' };

export interface HudOptions {
  me: number;
  send: (a: GameActionMsg) => void;
  rematch: () => void;
  leave: () => void;
  /** เฉพาะโหมด dev: จบเกมทันที */
  devEnd?: () => void;
  resetCamera?: () => void;
  /** เข้า/ออกโหมดแตะเลือกช่องให้ลูกเต๋า (view วาดไฮไลต์ช่องที่เลือกได้ใหม่จาก squareChoices()) */
  onSquarePick?: () => void;
  getPing?: () => number;
  /** match จากแพลตฟอร์ม: ไม่มี rematch */
  match?: boolean;
  /** ส่งอีโมจิตอบโต้ (ไม่มี = ไม่แสดงปุ่ม) */
  emote?: (e: EmoteId) => void;
}

const money = (n: number) => `$${n}`;

const HIDE_DOCK = new Set(['ride', 'skipRail', 'rollFate', 'pickCard', 'roll', 'payJail', 'useJailCard', 'buy', 'decline', 'auction', 'bid', 'pass', 'payRent', 'payDebt', 'endTurn', 'bankrupt', 'acceptTrade', 'rejectTrade', 'cancelTrade', 'useSkill']);

/** ไอคอนสกิล (ปุ่มในแผงล่าง) และอีโมจิประจำอีเวนต์/สกิล (ป้ายบนแบนเนอร์ / ชิปอีเวนต์) */
const DICE_ICON: Partial<Record<DiceId, IconName>> = { twin: 'dice', loaded: 'dice', shield: 'shield', thief: 'bag', frost: 'chain', swap: 'swap', blockade: 'castle', trap: 'sword' };
export const EVENT_EMOJI: Record<EventId, string> = { festival: '🎉', boom: '📈', drought: '🌵', bandits: '🏴‍☠️' };

const AUTO_KEY = 'kingdom.autoRoll';
function readAuto(): boolean {
  try {
    return localStorage.getItem(AUTO_KEY) === '1';
  } catch {
    return false;
  }
}
function writeAuto(v: boolean): void {
  try {
    localStorage.setItem(AUTO_KEY, v ? '1' : '0');
  } catch {
    /* ไม่มี storage ก็ใช้ได้ แค่จำค่าไม่ได้ */
  }
}

/** ปุ่มและหน้าต่างทั้งหมดของเกม (DOM ซ้อนทับ canvas) สไตล์ป้ายไม้/ธง/ม้วนกระดาษยุคกลาง */
export class Hud {
  readonly el: HTMLElement;
  private banners = h('div', { class: 'pbs' });
  private dock = h('div', { class: 'dock' });
  private modal = h('div', { class: 'modal-wrap' });
  private logBody = h('div', { class: 'chron-body', 'aria-live': 'polite' });
  private chronTitle = h('span', {});
  private turnBanner = h('div', { class: 'turn-banner' });
  private cardPop = h('div', { class: 'card-pop' });
  private dicePop = h('div', { class: 'dice-pop' });
  private placePop = h('div', { class: 'place-pop' });
  private ping = h('div', { class: 'ping' });
  private timerEl = h('div', { class: 'turn-timer' });
  private clockEl = h('div', { class: 'game-clock' });
  private chipEl = h('div', { class: 'round-chip' });
  /** แผงลูกเต๋าของทุกคน (ด้านขวาใต้ Chronicles): รูปโมเดลลูกเต๋า + เลขเทิร์นที่เหลือทับรูป + ชี้ดูความสามารถ */
  private diceRack = h('div', { class: 'dice-rack' });
  /** กำลังเลือกตัวเลือกของลูกเต๋าที่กดใช้ (แผงล่างแสดงรายชื่อผู้เล่น / ปุ่มแต้ม 1-6 / ให้แตะช่องบนกระดาน) */
  private skillPick: 'player' | 'value' | 'square' | null = null;
  private clockStart: number | null = null;
  private autoRoll = readAuto();
  private autoKey = '';
  private autoTimer = 0;
  private timer: { endsAt: number; who: number } | null = null;
  private tip = h('div', { class: 'tile-tip' });
  private state: GameState | null = null;
  private players: PlayerInfo[] = [];
  private roomState: RoomState = 'playing';
  private hostId = -1;
  private panel: Panel = { t: 'none' };
  private draft = { to: -1, giveCash: 0, getCash: 0, give: new Set<number>(), get: new Set<number>() };
  private bidText = '';
  private bidKey = '';
  private offLang: () => void;
  private offSound: () => void;
  private pingTimer = 0;
  private syncAutoBtn: () => void = () => {};
  private emotes: EmotePicker | null = null;

  constructor(private o: HudOptions) {
    const tool = (cls: string, label: () => string, fn: () => void, inner?: Node) => {
      const b = h('button', { class: `tool ${cls}`, type: 'button' }, inner ?? null);
      b.addEventListener('click', fn);
      b.setAttribute('aria-label', label());
      b.title = label();
      return b;
    };
    const soundBtn = tool('t-sound', () => t('hud.sound'), () => sfx.toggle());
    const musicBtn = tool('t-music', () => t('hud.music'), () => sfx.toggleMusic(), icon('note'));
    const vol = h('input', { class: 'vol', type: 'range', min: '0', max: '100', step: '1' }) as HTMLInputElement;
    vol.addEventListener('input', () => sfx.setMusicVol(Number(vol.value) / 100));
    vol.addEventListener('pointerdown', () => sfx.unlock());
    const volWrap = h('div', { class: 'volwrap' }, vol);
    const autoBtn = tool('t-auto', () => (this.autoRoll ? t('hud.autoRollOn') : t('hud.autoRollOff')), () => {
      this.autoRoll = !this.autoRoll;
      writeAuto(this.autoRoll);
      syncAuto();
      this.render();
    }, icon('dice'));
    const syncAuto = () => {
      const label = this.autoRoll ? t('hud.autoRollOn') : t('hud.autoRollOff');
      autoBtn.classList.toggle('on', this.autoRoll);
      autoBtn.classList.toggle('off', !this.autoRoll);
      autoBtn.setAttribute('aria-label', label);
      autoBtn.setAttribute('aria-pressed', String(this.autoRoll));
      autoBtn.title = label;
    };
    syncAuto();
    this.syncAutoBtn = syncAuto;
    const syncSound = () => {
      vol.value = String(Math.round((sfx.musicMuted ? 0 : sfx.musicVol) * 100));
      vol.setAttribute('aria-label', t('hud.musicVol'));
      volWrap.title = t('hud.musicVol');
      soundBtn.classList.toggle('off', sfx.muted);
      musicBtn.classList.toggle('off', sfx.musicMuted || sfx.muted);
    };
    syncSound();
    this.offSound = sfx.onChange(syncSound);
    const tools = h(
      'div',
      { class: 'tools' },
      tool('t-lang', () => t('hud.language'), () => this.open({ t: 'lang' }), icon('globe')),
      autoBtn,
      soundBtn,
      musicBtn,
      volWrap,
      tool('t-cam', () => t('hud.camera'), () => this.o.resetCamera?.()),
      tool('t-gear', () => t('modal.menu'), () => this.open({ t: 'menu' })),
    );
    const chron = h('div', { class: 'chron' }, h('div', { class: 'chron-sign' }, this.chronTitle), h('div', { class: 'chron-scroll' }, this.logBody), this.diceRack);
    const matchInfo = h('div', { class: 'match-info' }, this.clockEl, this.chipEl);
    const actions = h('div', { class: 'action-area' }, this.timerEl, this.dock);
    this.el = h('div', { class: 'hud' }, this.banners, tools, chron, this.turnBanner, this.placePop, this.dicePop, this.cardPop, actions, matchInfo, this.ping, this.tip, this.modal);
    if (o.emote) {
      this.emotes = new EmotePicker(o.emote);
      this.el.append(this.emotes.el);
    }
    this.offLang = onLang(() => {
      this.syncAutoBtn();
      this.emotes?.relabel();
      this.render();
    });
    this.pingTimer = window.setInterval(() => {
      this.updatePing();
      this.updateTimer();
    }, 500);
    this.updatePing();
  }

  dispose(): void {
    this.offLang();
    this.offSound();
    clearInterval(this.pingTimer);
    clearTimeout(this.autoTimer);
    this.emotes?.dispose();
  }

  // ---------- อีโมจิ: สติกเกอร์เด้งออกข้างแบนเนอร์ชื่อของคนที่ส่ง ----------
  private emoteEls = new Map<number, HTMLElement>();
  showEmote(from: number, url: string, ms: number): void {
    const pb = this.banners.querySelector<HTMLElement>(`.pb[data-pid="${from}"]`);
    if (!pb) return;
    this.emoteEls.get(from)?.remove();
    const host = this.el.getBoundingClientRect();
    const r = pb.getBoundingClientRect();
    // แบนเนอร์เรียงตั้ง (จอใหญ่) → วางทางขวาของชื่อ; เรียงเป็นแถบบน (จอเล็ก) → วางใต้ชื่อ
    const side = r.right + 90 < host.width * 0.6;
    const img = h('img', { class: `emote-pop${side ? '' : ' below'}`, src: url, alt: '', draggable: 'false' });
    img.style.left = `${(side ? r.right + 6 : r.left + r.width / 2 - 36) - host.left}px`;
    img.style.top = `${(side ? r.top + r.height / 2 - 36 : r.bottom + 4) - host.top}px`;
    img.style.animationDuration = `${ms}ms`;
    this.el.append(img);
    this.emoteEls.set(from, img);
    window.setTimeout(() => {
      img.remove();
      if (this.emoteEls.get(from) === img) this.emoteEls.delete(from);
    }, ms);
  }

  // ---------- inputs from the view ----------
  setPlayers(players: PlayerInfo[]): void {
    this.players = players;
    if (this.state) this.render();
  }

  setRoom(state: RoomState, hostId: number): void {
    this.roomState = state;
    this.hostId = hostId;
    if (this.state) this.render();
  }

  update(state: GameState): void {
    this.state = state;
    this.dock.classList.remove('wait');
    this.render();
  }

  log(text: string, tone: 'normal' | 'good' | 'bad' = 'normal'): void {
    this.logBody.append(h('div', { class: `log-line ${tone}` }, text));
    while (this.logBody.children.length > 60) this.logBody.firstElementChild?.remove();
    this.logBody.scrollTop = this.logBody.scrollHeight;
  }

  showTurn(text: string, color: string, event?: EventId): void {
    const crests: Record<EventId, IconName> = { festival: 'crown', boom: 'bag', drought: 'castle', bandits: 'swords' };
    this.turnBanner.classList.toggle('round-announcement', !!event);
    this.turnBanner.replaceChildren(icon(event ? crests[event] : 'shield'), h('span', {}, text));
    this.turnBanner.style.setProperty('--c', color);
    this.restart(this.turnBanner);
  }

  showCard(deck: 'chance' | 'chest', text: string): void {
    this.cardPop.replaceChildren(h('div', { class: `card-face ${deck}` }, icon(deck === 'chance' ? 'scroll' : 'bag'), h('strong', {}, deck === 'chance' ? t('card.chance') : t('card.chest')), h('p', {}, text)));
    this.cardPop.classList.add('show');
    setTimeout(() => this.cardPop.classList.remove('show'), 2400);
  }

  /** ผลทอยเต๋าเด้งกลางจอ */
  showDice(a: number, b: number): void {
    const dbl = a === b;
    const sparks = dbl
      ? Array.from({ length: 22 }, (_, i) => {
          const ang = (i / 22) * Math.PI * 2;
          const d = 120 + (i % 3) * 50;
          return h('i', { class: 'spark', style: `--dx:${Math.round(Math.cos(ang) * d)}px;--dy:${Math.round(Math.sin(ang) * d)}px;--h:${(i * 37) % 60 + 20}` });
        })
      : [];
    this.dicePop.classList.toggle('double', dbl);
    this.dicePop.replaceChildren(h('span', { class: 'die' }, String(a)), h('span', { class: 'op' }, '+'), h('span', { class: 'die' }, String(b)), h('span', { class: 'op' }, '='), h('b', { class: 'sum' }, String(a + b)), ...(dbl ? [h('span', { class: 'dbl-label' }, t('hud.doubles'))] : []), ...sparks);
    this.restart(this.dicePop);
  }

  /** ชื่อพื้นที่ที่ตัวละครหยุด เด้งกลางจอสักพัก */
  showPlace(text: string, color: string, jail = false): void {
    this.placePop.classList.toggle('prison', jail);
    this.placePop.replaceChildren(jail ? icon('chain') : '', h('div', { class: 'place-band', style: `background:${color}` }), h('span', { class: 'place-name' }, text));
    this.restart(this.placePop);
  }

  /** ป้ายชื่อช่องที่เมาส์ชี้ (ชื่อ + ราคา + เจ้าของ) */
  showTip(i: number | null, x: number, y: number): void {
    if (i === null || !this.state) {
      this.tip.classList.remove('show');
      return;
    }
    const sq = square(i);
    const pr = this.state.props[i]!;
    const parts = [sqName(i), sq.price ? money(sq.price) : '', pr.owner !== null ? this.name(pr.owner) : ''].filter(Boolean);
    this.tip.replaceChildren(...[h('b', {}, parts[0]!), parts.length > 1 ? h('span', {}, parts.slice(1).join(' · ')) : null].filter((x): x is HTMLElement => x !== null));
    this.tip.style.setProperty('--c', sq.group ? GROUP_COLORS[sq.group] ?? '#c9922e' : '#c9922e');
    const r = this.el.getBoundingClientRect();
    this.tip.style.left = `${Math.min(Math.max(x - r.left, 70), r.width - 70)}px`;
    this.tip.style.top = `${y - r.top - 14}px`;
    this.tip.classList.add('show');
  }

  showSquare(i: number): void {
    this.open({ t: 'info', square: i });
  }

  private restart(el: HTMLElement): void {
    el.classList.remove('show');
    void el.offsetWidth;
    el.classList.add('show');
  }

  /** นับถอยหลังเวลาตัดสินใจของคนที่ต้อง action (null = ไม่แสดง: บอทเล่นอยู่/เกมจบ) */
  setTurnTimer(v: { endsAt: number; who: number } | null): void {
    this.timer = v;
    this.updateTimer();
  }

  /** เวลาที่เกมเริ่ม (ms ตามนาฬิกาเครื่องนี้) สำหรับนาฬิกาเวลาเกม */
  setClock(startMs: number | null): void {
    this.clockStart = startMs;
    this.updateTimer();
  }

  /** ป้ายบอกว่าตาใคร (+ นับถอยหลังถ้าเป็นคนจริง) และนาฬิกาเวลาเกม */
  private updateTimer(): void {
    const s = this.state;
    const live = s !== null && s.phase.t !== 'over' && this.roomState !== 'ended';
    if (this.clockStart !== null && this.roomState !== 'ended') {
      const sec = Math.max(0, Math.floor((Date.now() - this.clockStart) / 1000));
      const mm = Math.floor(sec / 60);
      this.clockEl.textContent = `⏱ ${String(mm).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`;
      this.clockEl.title = t('hud.clock');
      this.clockEl.classList.add('show');
    } else this.clockEl.classList.remove('show');
    if (!live || !s) {
      this.timerEl.classList.remove('show');
      return;
    }
    const acting = whoActs(s)[0] ?? s.current;
    const mine = acting === this.o.me;
    const name = this.name(acting);
    const label = acting === s.current ? (mine ? t('banner.yourTurn') : t('banner.turn', { name })) : mine ? t('hud.respondMine') : t('hud.respond', { name });
    const left = this.timer ? Math.max(0, Math.ceil((this.timer.endsAt - Date.now()) / 1000)) : null;
    this.timerEl.style.setProperty('--c', seatStyle(acting).css);
    this.timerEl.replaceChildren(this.dot(acting), h('b', {}, label), left === null ? h('span', { class: 'tt' }, '🤖') : h('span', { class: 'tt' }, t('hud.secs', { s: left })));
    this.timerEl.className = `turn-timer show${mine ? ' mine' : ''}${left !== null && left <= 10 ? ' low' : ''}`;
  }

  private updatePing(): void {
    const ms = this.o.getPing?.() ?? 0;
    if (!ms) {
      this.ping.textContent = '';
      return;
    }
    this.ping.className = `ping ${ms < 120 ? 'ok' : ms < 250 ? 'mid' : 'bad'}`;
    this.ping.textContent = `${ms} ms`;
  }

  // ---------- helpers ----------
  private name(id: number | null): string {
    if (id === null) return t('hud.bank');
    return this.players.find((p) => p.id === id)?.name ?? t('hud.player', { n: id + 1 });
  }
  private open(p: Panel): void {
    this.panel = p;
    this.render();
  }
  private close = () => this.open({ t: 'none' });
  private act(a: GameActionMsg): void {
    // action ที่เปลี่ยนจังหวะเกม: ซ่อนแผงปุ่มทันที (กันกดซ้ำระหว่างรอแอนิเมชัน) จนกว่าจะได้ state ใหม่
    if (HIDE_DOCK.has(a.t)) this.dock.classList.add('wait');
    this.o.send(a);
  }

  /** server ปฏิเสธ action: เอาแผงปุ่มกลับมา */
  unlockDock(): void {
    this.dock.classList.remove('wait');
  }
  private btn(label: string, onClick: () => void, cls = '', disabled = false): HTMLButtonElement {
    const b = h('button', { type: 'button', class: cls, disabled }, label);
    b.addEventListener('click', onClick);
    return b;
  }
  /** ป้ายปุ่มจากรูป UI: seal = ตราประทับแดง (ปุ่มหลัก), scroll = ม้วนกระดาษ, shield = โล่, swords = ดาบไขว้, iron = ป้ายไม้ขอบเหล็ก */
  private plank(label: string, onClick: () => void, o: { icon?: IconName; seal?: boolean; variant?: 'seal' | 'scroll' | 'shield' | 'swords' | 'iron'; big?: boolean; disabled?: boolean; danger?: boolean } = {}): HTMLButtonElement {
    const v = o.seal ? 'seal' : (o.variant ?? 'iron');
    const b = h('button', { type: 'button', class: `plank v-${v}${o.big ? ' big' : ''}${o.danger ? ' danger' : ''}`, disabled: o.disabled });
    if (v === 'seal') b.append(h('span', { class: 'seal' }, icon('seal', 'seal-bg'), h('span', { class: 'seal-ic' }, icon(o.icon ?? 'dice'))));
    else if (v === 'iron' && o.icon) {
      b.classList.add('has-ic');
      b.append(h('span', { class: 'plank-ic' }, icon(o.icon)));
    }
    b.append(h('span', { class: 'plank-label' }, label));
    b.addEventListener('click', onClick);
    return b;
  }
  private dot(id: number): HTMLElement {
    return h('span', { class: 'pdot', style: `background:${seatStyle(id).css}` });
  }

  // ---------- render ----------
  private render(): void {
    const s = this.state;
    this.chronTitle.textContent = t('hud.chronicles');
    this.updatePing();
    if (!s) return;
    this.renderChip(s);
    this.renderBanners(s);
    this.renderRack(s);
    this.renderDock(s);
    this.renderModal(s);
  }

  /** ชิปบอกรอบที่เท่าไร + อีเวนต์ที่กำลังมีผล (วาดจาก state เสมอ เพื่อให้ reload กลางเกมแล้วยังเห็น) */
  private renderChip(s: GameState): void {
    if (s.phase.t === 'over') {
      this.chipEl.classList.remove('show');
      return;
    }
    const ev = s.event;
    const kids: (Node | string)[] = [h('span', { class: 'rc-round' }, t('hud.round', { n: s.round }))];
    if (ev) {
      const name = t(`event.${ev.id}.name`);
      const desc = t(`event.${ev.id}.desc`, { group: ev.group ? t(`group.${ev.group}`) : '' });
      // การ์ดคำอธิบาย: โชว์เมื่อชี้ (hover) / โฟกัส / แตะบนมือถือ — ไม่ใช้ title เพราะช้าและมือถือไม่เห็น
      const tip = h('div', { class: 'rc-tip', role: 'tooltip' }, h('b', {}, `${EVENT_EMOJI[ev.id]} ${name}`), h('span', {}, desc));
      kids.push(h('span', { class: `rc-event e-${ev.id}`, tabindex: '0' }, `${EVENT_EMOJI[ev.id]} ${t('event.chip', { name, n: Math.max(1, ev.until - s.round + 1) })}`, tip));
    }
    this.chipEl.replaceChildren(...kids);
    this.chipEl.classList.add('show');
  }

  private renderRack(s: GameState): void {
    const list = s.players.filter((p) => p.dice);
    this.diceRack.classList.toggle('show', list.length > 0);
    if (!list.length) return void this.diceRack.replaceChildren();
    const items = list.map((p) => {
      const id = p.dice!;
      const info = DICE[id];
      const st = seatStyle(p.id);
      const name = t(`dice.${id}.name`);
      const who = this.name(p.id);
      // cooldown < 0 = server ซ่อนค่าจริง (กับดักของคนอื่น)
      const status = info.kind === 'passive' ? t('rack.passive') : p.cooldown < 0 ? t('rack.hidden') : p.cooldown > 0 ? t('rack.cooldown', { n: p.cooldown }) : t('rack.ready');
      const ready = info.kind === 'active' && p.cooldown === 0 && !p.bankrupt;
      return h(
        'div',
        { class: `dr-item${p.bankrupt ? ' out' : ''}${p.id === s.current ? ' turn' : ''}${ready ? ' ready' : ''}`, tabindex: '0', style: `--c:${st.css}` },
        h('img', { src: diceImage(id), alt: name, draggable: 'false' }),
        p.cooldown > 0 && !p.bankrupt ? h('b', { class: 'dr-cd' }, String(p.cooldown)) : null,
        h('span', { class: 'dr-who' }, who),
        h('div', { class: 'dr-tip', role: 'tooltip' }, h('b', {}, `${DICE_EMOJI[id]} ${name}`), h('span', {}, t(`dice.${id}.desc`)), h('small', {}, `${who} · ${status}`)),
      );
    });
    this.diceRack.replaceChildren(h('div', { class: 'dr-title' }, t('rack.title')), h('div', { class: 'dr-grid' }, ...items));
  }

  private renderBanners(s: GameState): void {
    const acting = whoActs(s);
    // อันดับสดตามมูลค่าสุทธิ (เงิน + ทรัพย์สิน + สิ่งปลูกสร้าง); คนล้มละลายเรียงท้ายตามลำดับตกรอบ
    const rankOf = new Map(standings(s).map((r) => [r.playerId, r.rank]));
    this.banners.replaceChildren(
      ...s.players.map((p) => {
        const info = this.players.find((x) => x.id === p.id);
        const props = s.props.filter((x) => x.owner === p.id).length;
        const st = seatStyle(p.id);
        const rank = rankOf.get(p.id) ?? 4;
        const rankTip = `${t('hud.rank', { n: rank })} · ${t('hud.worth', { amt: money(netWorth(s, p.id)) })}`;
        const nm = info?.name ?? t('hud.player', { n: p.id + 1 });
        const role = p.id === this.o.me ? t('hud.you') : info?.bot ? t('lobby.bot') : '';
        const tags = p.bankrupt ? t('hud.bankrupt') : [role, p.inJail ? t('hud.jail') : '', p.frozen ? t('hud.frozen') : '', info && !info.connected ? t('hud.offline') : ''].filter(Boolean).join(' · ');
        const diceName = p.dice ? t(`dice.${p.dice}.name`) : '';
        const diceTip = p.dice ? `${DICE[p.dice].kind === 'active' && p.cooldown >= 0 ? (p.cooldown > 0 ? t('hud.diceCd', { dice: diceName, n: p.cooldown }) : t('hud.diceReady', { dice: diceName })) : diceName}: ${t(`dice.${p.dice}.desc`)}` : '';
        const skill = !p.bankrupt && p.dice ? h(
          'i', { class: `pb-skill${p.cooldown > 0 ? ' used' : ''}`, title: diceTip },
          h('img', { src: diceImage(p.dice), alt: diceName }),
          p.cooldown > 0 ? h('b', { class: 'pb-cd' }, String(p.cooldown)) : null,
        ) : null;
        const b = h(
          'button',
          { type: 'button', title: rankTip, 'data-pid': String(p.id), class: `pb c-${st.color}${p.id === s.current ? ' turn' : ''}${acting.includes(p.id) ? ' acts' : ''}${p.bankrupt ? ' out' : ''}`, style: `--c:${st.css}` },
          h('span', { class: 'pb-cap' }, h('img', { src: `assets/realm/${st.character}.webp`, alt: '', draggable: 'false' })),
          h(
            'span',
            { class: 'pb-box' },
            h('span', { class: 'pb-name' }, h('span', {}, skill, nm), tags ? h('small', { title: tags }, tags) : null),
            h('span', { class: `pb-rank r${rank}` }, p.bankrupt ? '✕' : String(rank)),
            h(
              'span',
              { class: 'pb-stats' },
              h('span', { class: 'pb-stat cash' }, icon('coin'), p.bankrupt ? '—' : money(p.cash)),
              h('span', { class: 'pb-stat' }, icon('castle'), p.bankrupt ? '—' : String(props)),
            ),
          ),
          p.id === s.current ? h('span', { class: 'pb-arrow' }, '▶') : null,
        );
        b.addEventListener('click', () => this.open({ t: 'props', who: p.id }));
        return b;
      }),
    );
  }

  private renderDock(s: GameState): void {
    const me = this.o.me;
    const mine = s.players.find((p) => p.id === me);
    const acting = whoActs(s);
    const myTurn = acting.includes(me) && !mine?.bankrupt;
    const kids: (Node | null)[] = [];
    const put = () => this.dock.replaceChildren(...(kids.filter(Boolean) as Node[]));

    if (s.phase.t === 'over') return void this.dock.replaceChildren();
    if (mine?.bankrupt) {
      // ล้มละลายแล้ว: อันดับของเราแน่นอนแล้ว (คนตกรอบทีหลังอยู่เหนือกว่า) ออกจากเกมได้ทันที
      const rank = standings(s).find((r) => r.playerId === me)?.rank;
      kids.push(h('div', { class: 'dock-note' }, t('hud.out')));
      if (rank) kids.push(h('div', { class: 'dock-note out-rank' }, t('hud.outRank', { n: rank })));
      kids.push(this.plank(t('hud.leaveNow'), () => this.o.leave(), { seal: true, big: true, icon: 'next' }));
      return put();
    }

    if (s.trade) {
      const tr = s.trade;
      if (tr.to === me) kids.push(this.tradeSummary(tr.from, tr.give, tr.get), this.plank(t('hud.accept'), () => this.act({ t: 'acceptTrade' }), { seal: true, icon: 'swap' }), this.plank(t('hud.reject'), () => this.act({ t: 'rejectTrade' }), { icon: 'close' }));
      else if (tr.from === me) kids.push(h('div', { class: 'dock-note' }, t('hud.tradeWait', { name: this.name(tr.to) })), this.plank(t('hud.cancelOffer'), () => this.act({ t: 'cancelTrade' }), { icon: 'close' }));
      else kids.push(h('div', { class: 'dock-note' }, t('hud.tradeOther', { a: this.name(tr.from), b: this.name(tr.to) })));
      return put();
    }

    const ph = s.phase;
    const cur = s.players.find((p) => p.id === s.current)!;
    if (!myTurn) {
      const who = acting[0] ?? s.current;
      kids.push(h('div', { class: 'dock-note' }, ph.t === 'auction' ? t('hud.bidding', { name: this.name(who), place: sqName(ph.square) }) : t('hud.playing', { name: this.name(who) })));
      kids.push(this.plank(t('hud.properties'), () => this.open({ t: 'props', who: me }), { variant: 'scroll' }));
      return put();
    }

    if (this.skillPick && mine?.dice) {
      const usable = skillBlocker(s, me) === null;
      const dname = t(`dice.${mine.dice}.name`);
      const done = (target: number) => {
        this.skillPick = null;
        this.act({ t: 'useSkill', target });
      };
      if (usable && this.skillPick === 'value') {
        kids.push(h('div', { class: 'dock-note' }, t('hud.valuePick')));
        for (let v = 1; v <= 6; v++) kids.push(this.btn(String(v), () => done(v), 'chipbtn die-pick'));
        kids.push(this.plank(t('modal.close'), () => ((this.skillPick = null), this.render()), { icon: 'close' }));
        return put();
      }
      if (usable && this.skillPick === 'square') {
        // เลือกช่อง: แตะช่องบนกระดาน (view ส่งต่อมาที่ pickSquare)
        kids.push(h('div', { class: 'dock-note' }, t('hud.squarePick', { skill: dname })));
        kids.push(this.plank(t('modal.close'), () => this.cancelSquarePick(), { icon: 'close' }));
        return put();
      }
      const targets = usable && this.skillPick === 'player' ? skillTargets(s, me) : [];
      if (targets.length) {
        kids.push(h('div', { class: 'dock-note' }, t('hud.skillPick', { skill: dname })));
        for (const id of targets) kids.push(this.plank(this.name(id), () => done(id), { variant: 'iron' }));
        kids.push(this.plank(t('modal.close'), () => ((this.skillPick = null), this.render()), { icon: 'close' }));
        return put();
      }
      this.skillPick = null;
    }

    switch (ph.t) {
      case 'rent': {
        kids.push(this.propertyCard(ph.square));
        kids.push(h('div', { class: 'dock-note bad' }, t('hud.rentDue', { amt: money(ph.amount), name: this.name(ph.owner) })));
        kids.push(this.plank(t('hud.payRent', { amt: money(ph.amount) }), () => this.act({ t: 'payRent' }), { seal: true, big: true, icon: 'coin' }));
        kids.push(this.skillBtn(s));
        const offer = this.offerRow(s, ph.square);
        if (offer) kids.push(offer);
        break;
      }
      case 'fate':
        // การ์ดล้มละลาย: ต้องกดทอยเต๋าเอง (ไม่มีทางเลือกอื่น)
        kids.push(h('div', { class: 'dock-note bad' }, t('hud.fateAsk', { min: FATE_SURVIVE_MIN, reward: money(FATE_REWARD) })));
        kids.push(this.plank(t('hud.fateRoll'), () => this.act({ t: 'rollFate' }), { seal: true, big: true, icon: 'dice' }));
        break;
      case 'oracle': {
        // เต๋านักพยากรณ์: เห็นไพ่ 2 ใบ กดเลือกใบที่จะใช้
        const deck = ph.deck;
        kids.push(h('div', { class: 'dock-note' }, t('hud.oracleAsk')));
        ph.cards.forEach((id, index) => {
          const b = h('button', { type: 'button', class: `oracle-card card-face ${deck}` }, h('strong', {}, deck === 'chance' ? t('card.chance') : t('card.chest')), h('p', {}, cardText(deck, id)));
          b.addEventListener('click', () => this.act({ t: 'pickCard', index }));
          kids.push(b);
        });
        break;
      }
      case 'rail': {
        // ลงทางรถไฟของตัวเองและมีทางรถไฟอื่นของเรา: เลือกนั่งไปอีกที่ หรืออยู่ที่เดิม
        kids.push(h('div', { class: 'dock-note' }, t('hud.railAsk')));
        railTargets(s, cur.id, ph.square).forEach((to, k) => kids.push(this.plank(t('hud.rideTo', { place: sqName(to) }), () => this.act({ t: 'ride', to }), { seal: k === 0, big: k === 0, variant: k === 0 ? undefined : 'iron', icon: 'next' })));
        kids.push(this.plank(t('hud.railStay'), () => this.act({ t: 'skipRail' }), { icon: 'close' }));
        break;
      }
      case 'roll':
        if (cur.inJail) {
          kids.push(h('div', { class: 'dock-note' }, t('hud.inJail', { n: cur.jailTurns + 1 })));
          kids.push(this.plank(t('hud.payFine', { amt: money(jailFine(s, cur.id)) }), () => this.act({ t: 'payJail' }), { icon: 'coin', disabled: cur.cash < jailFine(s, cur.id) }));
          if (cur.jailCards.length) kids.push(this.plank(t('hud.useCard'), () => this.act({ t: 'useJailCard' }), { variant: 'scroll' }));
        }
        kids.push(this.plank(t('hud.roll'), () => this.act({ t: 'roll' }), { seal: true, big: true, icon: 'dice' }));
        // ทอยได้ดับเบิลแล้วลงช่องที่อัพเกรดได้: ไม่ทอยอัตโนมัติ รอให้ผู้เล่นเลือกอัพเกรดหรือกดทอยเอง (เหมือนตาปกติ)
        if (this.autoRoll && !cur.inJail && !this.canUpgradeNow(s, cur)) this.scheduleAutoRoll(s);
        kids.push(this.upgradeBtn(s, cur));
        kids.push(this.skillBtn(s));
        kids.push(this.plank(t('hud.properties'), () => this.open({ t: 'props', who: me }), { variant: 'scroll' }), this.plank(t('hud.trade'), () => this.open({ t: 'trade' }), { variant: 'iron', icon: 'swap' }));
        break;
      case 'buy': {
        const sq = square(ph.square);
        const price = buyPrice(s, me, ph.square);
        const afford = cur.cash >= price;
        kids.push(this.propertyCard(ph.square));
        if (!afford) kids.push(h('div', { class: 'dock-note bad' }, t('hud.cantAfford', { place: sqName(ph.square), amt: money(price) })));
        kids.push(this.plank(t('hud.buy', { amt: money(price) }), () => this.act({ t: 'buy' }), { seal: true, big: true, icon: 'coin', disabled: !afford }));
        kids.push(this.plank(t('hud.auction'), () => this.act({ t: 'auction' }), { variant: 'iron', icon: 'gavel' }));
        kids.push(this.plank(t('hud.skipBuy'), () => this.act({ t: 'decline' }), { variant: 'iron', icon: 'close' }));
        break;
      }
      case 'auction': {
        kids.push(this.propertyCard(ph.square));
        kids.push(h('div', { class: 'dock-note' }, ph.bidder === null ? t('hud.noBids') : t('hud.highest', { amt: money(ph.bid), name: this.name(ph.bidder) })));
        const quick = [10, 50, 100].map((inc) => this.btn(money(ph.bid + inc), () => this.act({ t: 'bid', amount: ph.bid + inc }), 'chipbtn', ph.bid + inc > (mine?.cash ?? 0)));
        // ช่องกรอกขึ้นราคาล่าสุด + 10 ให้เลย (รีเซ็ตทุกครั้งที่ราคาประมูลเปลี่ยน)
        const key = `${ph.square}:${ph.bid}`;
        if (this.bidKey !== key) {
          this.bidKey = key;
          this.bidText = String(ph.bid + 10);
        }
        const input = h('input', { type: 'text', inputmode: 'numeric', pattern: '[0-9]*', autocomplete: 'off', class: 'bid-input', placeholder: t('hud.bidPh'), value: this.bidText, 'aria-label': t('hud.bid') }) as HTMLInputElement;
        // ตัวเลขจำนวนเต็มเท่านั้น (ไม่มีทศนิยม/ตัวอักษร/เครื่องหมาย)
        input.addEventListener('beforeinput', (e) => {
          const ie = e as InputEvent;
          if (ie.data && /\D/.test(ie.data)) e.preventDefault();
        });
        input.addEventListener('input', () => {
          const clean = input.value.replace(/\D/g, '').replace(/^0+(?=\d)/, '');
          if (clean !== input.value) input.value = clean;
          this.bidText = clean;
        });
        kids.push(h('div', { class: 'row wrap center' }, ...quick, input, this.plank(t('hud.bid'), () => this.act({ t: 'bid', amount: Number(this.bidText) }), { seal: true, icon: 'gavel' }), this.plank(t('hud.pass'), () => this.act({ t: 'pass' }), { icon: 'close' })));
        break;
      }
      case 'debt': {
        const to = ph.each !== undefined ? t('hud.everyone') : this.name(ph.creditor);
        kids.push(h('div', { class: 'dock-note bad' }, t('hud.debt', { amt: money(ph.amount), to, cash: money(cur.cash) })));
        kids.push(this.plank(t('hud.pay', { amt: money(ph.amount) }), () => this.act({ t: 'payDebt' }), { seal: true, icon: 'coin', disabled: cur.cash < ph.amount }));
        kids.push(this.plank(t('hud.sellMortgage'), () => this.open({ t: 'props', who: me }), { variant: 'scroll' }));
        kids.push(this.plank(t('hud.declareBankrupt'), () => this.act({ t: 'bankrupt' }), { icon: 'close', danger: true }));
        break;
      }
      case 'end':
        kids.push(this.plank(t('hud.endTurn'), () => this.act({ t: 'endTurn' }), { seal: true, big: true, icon: 'next' }));
        kids.push(this.upgradeBtn(s, cur));
        kids.push(this.skillBtn(s));
        kids.push(this.plank(t('hud.properties'), () => this.open({ t: 'props', who: me }), { variant: 'scroll' }), this.plank(t('hud.trade'), () => this.open({ t: 'trade' }), { variant: 'iron', icon: 'swap' }));
        break;
    }
    put();
  }

  /** ช่องที่แตะเลือกได้ตอนนี้ (ว่าง = ไม่ได้อยู่ในโหมดเลือกช่อง) ใช้ไฮไลต์บนกระดาน */
  squareChoices(): number[] {
    const s = this.state;
    if (!s || this.skillPick !== 'square' || skillBlocker(s, this.o.me) !== null) return [];
    return skillTargets(s, this.o.me);
  }

  /** แตะช่องบนกระดาน: ถ้ากำลังเลือกช่องให้ลูกเต๋าและช่องนั้นใช้ได้ = ส่ง useSkill แล้วคืน true */
  pickSquare(i: number): boolean {
    if (this.skillPick !== 'square') return false;
    if (!this.squareChoices().includes(i)) return true; // อยู่ในโหมดเลือก: แตะช่องที่ใช้ไม่ได้ = ไม่ทำอะไร
    this.skillPick = null;
    this.o.onSquarePick?.();
    this.act({ t: 'useSkill', target: i });
    return true;
  }

  private cancelSquarePick(): void {
    this.skillPick = null;
    this.o.onSquarePick?.();
    this.render();
  }

  /** ปุ่มสกิลฮีโร่ของเรา (null = ใช้ไม่ได้ตอนนี้ / ใช้ไปแล้ว). สกิลที่ต้องมีเป้าหมายจะเปิดรายชื่อผู้เล่นให้เลือกก่อน */
  private skillBtn(s: GameState): HTMLElement | null {
    const mine = s.players.find((p) => p.id === this.o.me);
    if (!mine?.dice || skillBlocker(s, mine.id) !== null) return null;
    const arg = DICE[mine.dice].arg;
    const b = this.plank(t(`dice.${mine.dice}.name`), () => {
      if (arg === 'none') this.act({ t: 'useSkill' });
      else {
        this.skillPick = arg;
        if (arg === 'square') this.o.onSquarePick?.();
        this.render();
      }
    }, { variant: 'iron', ...(DICE_ICON[mine.dice] ? { icon: DICE_ICON[mine.dice] as IconName } : {}) });
    b.title = t(`dice.${mine.dice}.desc`);
    b.classList.add('skill-btn');
    return b;
  }

  private propertyCard(i: number): HTMLElement {
    const sq = square(i);
    const rent = sq.rent;
    return h(
      'div',
      { class: 'pcard' },
      h('div', { class: 'pcard-band', style: `background:${GROUP_COLORS[sq.group ?? ''] ?? '#777'}` }, sqName(i)),
      h('div', { class: 'pcard-body' }, t('card.price', { amt: money(sq.price as number) }), rent ? h('small', {}, t('card.rent', { a: money(rent[0] as number), b: money(rent[5] as number) })) : h('small', {}, sq.kind === 'railroad' ? t('card.rentRail') : t('card.rentUtil'))),
    );
  }

  // ---------- modals ----------
  private renderModal(s: GameState): void {
    const me = this.o.me;
    let body: HTMLElement | null = null;

    if (s.phase.t === 'over' || this.roomState === 'ended') body = this.gameOver(s);
    else if (this.panel.t === 'props') body = this.propsPanel(s, this.panel.who);
    else if (this.panel.t === 'trade') body = this.tradePanel(s);
    else if (this.panel.t === 'info') body = h('div', { class: 'modal' }, this.squareInfo(s, this.panel.square), h('div', { class: 'row' }, this.btn(t('modal.close'), this.close)));
    else if (this.panel.t === 'lang') {
      body = h(
        'div',
        { class: 'modal' },
        h('h2', {}, icon('globe', 'ic-inline'), t('hud.language')),
        ...LANGS.map((l) =>
          this.btn(
            l.label,
            () => {
              setLang(l.code);
              this.close();
            },
            l.code === getLang() ? 'primary' : '',
          ),
        ),
        this.btn(t('modal.close'), this.close),
      );
    } else if (this.panel.t === 'menu') {
      const alive = s.players.find((p) => p.id === me && !p.bankrupt);
      body = h(
        'div',
        { class: 'modal' },
        h('h2', {}, t('modal.menu')),
        h('p', { class: 'sub' }, t('modal.help')),
        // ซูมกล้องตามอัตโนมัติ (เต๋า / ตัวหมากที่เดิน / ช่องที่ประมูล): สลับเปิด-ปิด จำค่าไว้
        this.btn(
          camFollow.get() ? t('hud.camFollowOn') : t('hud.camFollowOff'),
          () => {
            camFollow.set(!camFollow.get());
            this.render();
          },
          camFollow.get() ? 'primary' : '',
        ),
        alive ? this.btn(t('modal.forfeit'), () => (this.act({ t: 'forfeit' }), this.close()), 'danger') : null,
        this.o.devEnd ? this.btn(t('modal.endDev'), () => (this.o.devEnd?.(), this.close())) : null,
        this.btn(t('modal.leave'), () => this.o.leave()),
        this.btn(t('modal.close'), this.close),
      );
    }
    this.modal.replaceChildren(...(body ? [h('div', { class: 'modal-backdrop' }, body)] : []));
    this.modal.classList.toggle('open', body !== null);
    if (body && this.panel.t !== 'none' && s.phase.t !== 'over') {
      this.modal.firstElementChild?.addEventListener('click', (e) => {
        if (e.target === e.currentTarget) this.close();
      });
    }
  }

  private gameOver(s: GameState): HTMLElement {
    const rank = standings(s).sort((a, b) => a.rank - b.rank);
    const winner = s.winner ?? rank[0]?.playerId ?? null;
    const canRematch = this.roomState === 'ended' && !this.o.match && (this.hostId < 0 || this.hostId === this.o.me);
    return h(
      'div',
      { class: 'modal over' },
      icon('crown', 'ic-big'),
      h('h2', {}, winner === this.o.me ? t('over.won') : t('over.wins', { name: this.name(winner) })),
      h('ol', { class: 'standings' }, ...rank.map((r) => h('li', {}, this.dot(r.playerId), `${r.rank}. ${this.name(r.playerId)}${r.playerId === this.o.me ? ` ${t('hud.you')}` : ''}`))),
      h('div', { class: 'row wrap center' }, canRematch ? this.btn(t('over.back'), this.o.rematch, 'primary') : h('span', { class: 'sub' }, this.roomState === 'ended' && !this.o.match ? t('over.waitHost') : ''), this.btn(t('over.leave'), this.o.leave)),
    );
  }

  private squareInfo(s: GameState, i: number): HTMLElement {
    const sq = square(i);
    const pr = s.props[i]!;
    const rows: HTMLElement[] = [];
    if (sq.kind === 'property' && sq.rent) {
      const names = [t('info.rent'), t('info.h1'), t('info.h2'), t('info.h3'), t('info.h4'), t('info.hotel')];
      sq.rent.forEach((r, k) => rows.push(h('div', { class: 'row between' }, h('span', {}, names[k]!), h('b', {}, money(r)))));
      rows.push(h('div', { class: 'row between sub' }, h('span', {}, t('info.houseCost')), h('span', {}, money(sq.houseCost as number))));
    }
    if (sq.price) rows.push(h('div', { class: 'row between sub' }, h('span', {}, t('info.mortgageValue')), h('span', {}, money(sq.mortgage as number))));
    const owner = pr.owner !== null ? `${t('info.owner', { name: this.name(pr.owner) })}${pr.mortgaged ? ` (${t('info.mortgaged')})` : ''}${pr.houses ? ` · ${pr.houses === 5 ? t('info.hotelWord') : t('info.houses', { n: pr.houses })}` : ''}` : sq.price ? t('info.unowned') : '';
    return h('div', { class: 'stack' }, h('h2', {}, sqName(i)), sq.group ? h('div', { class: 'pcard-band', style: `background:${GROUP_COLORS[sq.group]}` }, '') : null, ...rows, owner ? h('p', {}, owner) : null, this.quickOffer(s, i));
  }

  /** ปุ่มอัพเกรด: ช่องที่เพิ่งเดินลง (ต้นตาไม่มี) หรือถ้าลงจุดเริ่มต้นพอดีเลือกอัพเกรดช่องไหนก็ได้ผ่านหน้าทรัพย์สิน */
  private upgradeBtn(s: GameState, cur: GameState['players'][number]): HTMLElement | null {
    if (!s.moved) return null;
    const i = cur.pos;
    if (s.props[i]!.owner === cur.id) {
      const why = buildBlocker(s, cur.id, i);
      if (why === null) return this.plank(t('hud.upgrade', { amt: money(buildCost(s, cur.id, i)) }), () => this.act({ t: 'build', square: i }), { variant: 'shield', icon: 'coin' });
      // ช่องของเราแต่ติดเงื่อนไข (จำนอง/เงินไม่พอ/โรงแรม/บ้านหมด): โชว์ปุ่มกดไม่ได้พร้อมเหตุผล ไม่ให้ปุ่มหายเงียบ ๆ
      // (once = เพิ่งอัพเกรดไปแล้ว, set/land/color = ไม่เข้าข่าย → ไม่โชว์)
      if (why === 'mortgaged' || why === 'cash' || why === 'hotel') {
        return h('div', { class: 'upg-blocked' }, this.plank(t('hud.upgrade', { amt: money(buildCost(s, cur.id, i)) }), () => {}, { variant: 'shield', icon: 'coin', disabled: true }), h('div', { class: 'dock-note bad' }, t(`props.why.${why}`)));
      }
    }
    const anywhere = i === 0 && s.props.some((pr, k) => pr.owner === cur.id && buildBlocker(s, cur.id, k) === null);
    return anywhere ? this.plank(t('hud.upgradeAny'), () => this.open({ t: 'props', who: cur.id }), { variant: 'shield', icon: 'coin' }) : null;
  }

  /** อัพเกรดได้จริงตอนนี้ไหม (ช่องที่เพิ่งเดินลง หรือลง Go พอดีแล้วมีช่องของเราที่อัพเกรดได้) — ใช้กันทอยอัตโนมัติข้ามจังหวะอัพเกรด */
  private canUpgradeNow(s: GameState, cur: GameState['players'][number]): boolean {
    if (!s.moved) return false;
    const i = cur.pos;
    if (s.props[i]!.owner === cur.id) return buildBlocker(s, cur.id, i) === null;
    return i === 0 && s.props.some((pr, k) => pr.owner === cur.id && buildBlocker(s, cur.id, k) === null);
  }

  /** ทอยอัตโนมัติ (ผู้เล่นเปิดไว้): รอแอนิเมชันจบ + หน่วงสั้น ๆ แล้วทอยครั้งเดียวต่อรอบทอย */
  private scheduleAutoRoll(s: GameState): void {
    const key = `${s.turn}:${s.doubles}`;
    if (this.autoKey === key) return;
    this.autoKey = key;
    clearTimeout(this.autoTimer);
    this.autoTimer = window.setTimeout(() => {
      const cur = this.state;
      if (!this.autoRoll || !cur || cur.phase.t !== 'roll' || cur.trade || `${cur.turn}:${cur.doubles}` !== key) return;
      if (this.panel.t !== 'none') return;
      const p = cur.players.find((x) => x.id === cur.current);
      if (p && this.canUpgradeNow(cur, p)) return;
      this.act({ t: 'roll' });
    }, 900);
  }

  /** แถวปุ่มเสนอซื้อช่อง i จากเจ้าของ (ราคา = ราคาฐาน × 1 / 1.5 / 2) ผ่านระบบเทรดเดิม. null = เสนอไม่ได้ตอนนี้ */
  private offerRow(s: GameState, i: number, closeAfter = false): HTMLElement | null {
    const me = this.o.me;
    const seller = s.props[i]!.owner;
    if (seller === null || seller === me || s.trade) return null;
    if (s.players.find((x) => x.id === seller)?.bankrupt) return null;
    const base = buyoutPrice(s, i);
    if (base <= 0) return null;
    const cash = s.players.find((x) => x.id === me)?.cash ?? 0;
    const btns = [1, 1.5, 2].map((m) => {
      const amt = Math.round((base * m) / 10) * 10;
      return this.btn(
        `×${m} · ${money(amt)}`,
        () => {
          this.act({ t: 'propose', to: seller, give: { cash: amt, props: [], jailCards: 0 }, get: { cash: 0, props: [i], jailCards: 0 } });
          if (closeAfter) this.close();
        },
        'small',
        cash < amt,
      );
    });
    return h('div', { class: 'stack' }, h('p', { class: 'sub' }, t('info.offerTitle', { name: this.name(seller) })), h('div', { class: 'row wrap' }, ...btns));
  }

  private quickOffer(s: GameState, i: number): HTMLElement | null {
    const me = this.o.me;
    if (!whoActs(s).includes(me) || (s.phase.t !== 'roll' && s.phase.t !== 'end')) return null;
    return this.offerRow(s, i, true);
  }

  private propsPanel(s: GameState, who: number): HTMLElement {
    const me = this.o.me;
    const mine = who === me;
    const myTurn = mine && whoActs(s).includes(me) && s.phase.t !== 'over';
    const ph = s.phase.t;
    const canBuild = myTurn && (ph === 'roll' || ph === 'end');
    const canCash = myTurn && (ph === 'roll' || ph === 'end' || ph === 'debt');
    const p = s.players.find((x) => x.id === who)!;
    const owned = s.props.flatMap((pr, i) => (pr.owner === who ? [i] : []));
    const rows = owned.map((i) => {
      const sq = square(i);
      const pr = s.props[i]!;
      const acts: HTMLElement[] = [];
      let hint = '';
      if (mine) {
        if (sq.kind === 'property') {
          const why = buildBlocker(s, me, i);
          if (!myTurn) hint = 'props.why.turn';
          else if (!canBuild) hint = 'props.why.phase';
          else if (why && why !== 'color') hint = `props.why.${why}`;
          acts.push(this.btn(t('props.build'), () => this.act({ t: 'build', square: i }), 'small', !canBuild || buildBlocker(s, me, i) !== null));
          acts.push(this.btn(t('props.sell', { amt: money(sellValue(s, i)) }), () => this.act({ t: 'sellHouse', square: i }), 'small', !canCash || pr.houses === 0));
        }
        acts.push(pr.mortgaged ? this.btn(t('props.unmortgage', { amt: money(unmortgageCost(i)) }), () => this.act({ t: 'unmortgage', square: i }), 'small', !canBuild || p.cash < unmortgageCost(i)) : this.btn(t('props.mortgage', { amt: money(sq.mortgage as number) }), () => this.act({ t: 'mortgage', square: i }), 'small', !canCash || groupSquares(sq.group!).some((g) => s.props[g]!.houses > 0)));
      }
      return h(
        'li',
        { class: `prop-row${pr.mortgaged ? ' mort' : ''}` },
        h('span', { class: 'pcolor', style: `background:${GROUP_COLORS[sq.group ?? ''] ?? '#777'}` }),
        h('span', { class: 'pname' }, sqName(i), pr.houses ? h('small', {}, pr.houses === 5 ? ' 🏰' : ` 🏠×${pr.houses}`) : null, pr.mortgaged ? h('small', {}, ` (${t('info.mortgaged')})`) : null),
        h('span', { class: 'pacts' }, ...acts),
        hint ? h('small', { class: 'phint' }, `${t('props.build')}: ${t(hint)}`) : null,
      );
    });
    return h(
      'div',
      { class: 'modal' },
      h('h2', {}, this.dot(who), `${this.name(who)} · ${money(p.cash)}`),
      p.jailCards.length ? h('p', { class: 'sub' }, t('props.jailCards', { n: p.jailCards.length })) : null,
      rows.length ? h('ul', { class: 'prop-list' }, ...rows) : h('p', { class: 'sub' }, t('props.none')),
      h('div', { class: 'row' }, this.btn(t('modal.close'), this.close)),
    );
  }

  private tradeSummary(from: number, give: TradeSide, get: TradeSide): HTMLElement {
    const fmt = (x: TradeSide) => [x.cash ? money(x.cash) : '', ...x.props.map((i) => sqName(i)), x.jailCards ? t('trade.jailCards', { n: x.jailCards }) : ''].filter(Boolean).join(', ') || t('trade.nothing');
    return h('div', { class: 'dock-note' }, h('b', {}, `${t('trade.offers', { name: this.name(from) })} `), fmt(give), h('br'), h('b', {}, `${t('trade.forYour')} `), fmt(get));
  }

  private tradePanel(s: GameState): HTMLElement {
    const me = this.o.me;
    const others = s.players.filter((p) => p.id !== me && !p.bankrupt);
    const d = this.draft;
    if (!others.some((p) => p.id === d.to)) d.to = others[0]?.id ?? -1;
    const partner = s.players.find((p) => p.id === d.to);
    const tradable = (owner: number) => s.props.flatMap((pr, i) => (pr.owner === owner && !(SQUARES[i]!.kind === 'property' && groupSquares(SQUARES[i]!.group!).some((g) => s.props[g]!.houses > 0)) ? [i] : []));
    const picker = (owner: number, set: Set<number>) =>
      h(
        'div',
        { class: 'trade-list' },
        ...tradable(owner).map((i) => {
          const cb = h('input', { type: 'checkbox', checked: set.has(i) });
          cb.addEventListener('change', () => (cb.checked ? set.add(i) : set.delete(i)));
          return h('label', { class: 'trade-item' }, cb, h('span', { class: 'pcolor', style: `background:${GROUP_COLORS[SQUARES[i]!.group ?? ''] ?? '#777'}` }), sqName(i));
        }),
      );
    const num = (get: () => number, set: (n: number) => void, label: string) => {
      const input = h('input', { type: 'text', inputmode: 'numeric', value: String(get() || ''), placeholder: '$0', 'aria-label': label, class: 'bid-input' });
      input.addEventListener('input', () => set(Number(input.value.replace(/[^0-9]/g, '')) || 0));
      return input;
    };
    const send = () => {
      if (!partner) return toast(t('trade.pick'));
      this.act({ t: 'propose', to: partner.id, give: { cash: d.giveCash, props: [...d.give], jailCards: 0 }, get: { cash: d.getCash, props: [...d.get], jailCards: 0 } });
      d.give.clear();
      d.get.clear();
      d.giveCash = d.getCash = 0;
      this.close();
    };
    return h(
      'div',
      { class: 'modal wide' },
      h('h2', {}, icon('swap', 'ic-inline'), t('trade.title')),
      h(
        'div',
        { class: 'row wrap' },
        ...others.map((p) =>
          this.btn(
            this.name(p.id),
            () => {
              d.to = p.id;
              d.get.clear();
              this.open({ t: 'trade' });
            },
            d.to === p.id ? 'primary small' : 'small',
          ),
        ),
      ),
      h('div', { class: 'trade-cols' }, h('div', {}, h('h3', {}, t('trade.give')), num(() => d.giveCash, (n) => (d.giveCash = n), t('trade.give')), picker(me, d.give)), h('div', {}, h('h3', {}, t('trade.gives', { name: partner ? this.name(partner.id) : '…' })), num(() => d.getCash, (n) => (d.getCash = n), t('trade.gives', { name: '' })), partner ? picker(partner.id, d.get) : null)),
      h('div', { class: 'row' }, this.btn(t('trade.send'), send, 'primary'), this.btn(t('modal.close'), this.close)),
    );
  }
}
