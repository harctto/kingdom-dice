import { SQUARES, groupSquares, square } from '../../../shared/board.ts';
import type { GameActionMsg, PlayerInfo, RoomState } from '../../../shared/protocol.ts';
import { JAIL_FINE, buildBlocker, buyoutPrice, netWorth, standings, unmortgageCost, whoActs } from '../../../shared/rules.ts';
import type { GameState, TradeSide } from '../../../shared/types.ts';
import { h, toast } from '../dom.ts';
import { sfx } from '../audio.ts';
import { LANGS, getLang, onLang, setLang, sqName, t } from '../i18n.ts';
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
  getPing?: () => number;
  /** match จากแพลตฟอร์ม: ไม่มี rematch */
  match?: boolean;
}

const money = (n: number) => `$${n}`;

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
  private offLang: () => void;
  private offSound: () => void;
  private pingTimer = 0;
  private syncAutoBtn: () => void = () => {};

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
    const chron = h('div', { class: 'chron' }, h('div', { class: 'chron-sign' }, this.chronTitle), h('div', { class: 'chron-scroll' }, this.logBody));
    this.el = h('div', { class: 'hud' }, this.banners, tools, chron, this.turnBanner, this.placePop, this.dicePop, this.cardPop, this.dock, this.timerEl, this.clockEl, this.ping, this.tip, this.modal);
    this.offLang = onLang(() => {
      this.syncAutoBtn();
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
    this.render();
  }

  log(text: string, tone: 'normal' | 'good' | 'bad' = 'normal'): void {
    this.logBody.append(h('div', { class: `log-line ${tone}` }, text));
    while (this.logBody.children.length > 60) this.logBody.firstElementChild?.remove();
    this.logBody.scrollTop = this.logBody.scrollHeight;
  }

  showTurn(text: string, color: string): void {
    this.turnBanner.textContent = text;
    this.turnBanner.style.setProperty('--c', color);
    this.restart(this.turnBanner);
  }

  showCard(deck: 'chance' | 'chest', text: string): void {
    this.cardPop.replaceChildren(h('div', { class: `card-face ${deck}` }, h('strong', {}, deck === 'chance' ? t('card.chance') : t('card.chest')), h('p', {}, text)));
    this.cardPop.classList.add('show');
    setTimeout(() => this.cardPop.classList.remove('show'), 2400);
  }

  /** ผลทอยเต๋าเด้งกลางจอ */
  showDice(a: number, b: number): void {
    this.dicePop.replaceChildren(h('span', { class: 'die' }, String(a)), h('span', { class: 'op' }, '+'), h('span', { class: 'die' }, String(b)), h('span', { class: 'op' }, '='), h('b', { class: 'sum' }, String(a + b)));
    this.restart(this.dicePop);
  }

  /** ชื่อพื้นที่ที่ตัวละครหยุด เด้งกลางจอสักพัก */
  showPlace(text: string, color: string): void {
    this.placePop.replaceChildren(h('div', { class: 'place-band', style: `background:${color}` }), h('span', { class: 'place-name' }, text));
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
    this.o.send(a);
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
    this.renderBanners(s);
    this.renderDock(s);
    this.renderModal(s);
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
        const nm = `${info?.name ?? t('hud.player', { n: p.id + 1 })}${p.id === this.o.me ? ` ${t('hud.you')}` : ''}${info?.bot ? ' 🤖' : ''}`;
        const tags = p.bankrupt ? t('hud.bankrupt') : [p.inJail ? t('hud.jail') : '', info && !info.connected ? t('hud.offline') : ''].filter(Boolean).join(' · ');
        // ธงด้านซ้ายเป็นรูปจาก reference; กล่องด้านขวาสร้างด้วย CSS เอง (จัดกึ่งกลางด้วย flex ตรงทุกขนาด)
        const b = h(
          'button',
          { type: 'button', title: rankTip, class: `pb c-${st.color}${p.id === s.current ? ' turn' : ''}${acting.includes(p.id) ? ' acts' : ''}${p.bankrupt ? ' out' : ''}`, style: `--c:${st.css}` },
          h('span', { class: 'pb-cap' }),
          h(
            'span',
            { class: 'pb-box' },
            h('span', { class: 'pb-name' }, h('span', {}, nm), tags ? h('small', {}, tags) : null),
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

    switch (ph.t) {
      case 'rent': {
        kids.push(this.propertyCard(ph.square));
        kids.push(h('div', { class: 'dock-note bad' }, t('hud.rentDue', { amt: money(ph.amount), name: this.name(ph.owner) })));
        kids.push(this.plank(t('hud.payRent', { amt: money(ph.amount) }), () => this.act({ t: 'payRent' }), { seal: true, big: true, icon: 'coin' }));
        const offer = this.offerRow(s, ph.square);
        if (offer) kids.push(offer);
        break;
      }
      case 'roll':
        if (cur.inJail) {
          kids.push(h('div', { class: 'dock-note' }, t('hud.inJail', { n: cur.jailTurns + 1 })));
          kids.push(this.plank(t('hud.payFine', { amt: money(JAIL_FINE) }), () => this.act({ t: 'payJail' }), { icon: 'coin', disabled: cur.cash < JAIL_FINE }));
          if (cur.jailCards.length) kids.push(this.plank(t('hud.useCard'), () => this.act({ t: 'useJailCard' }), { variant: 'scroll' }));
        }
        kids.push(this.plank(t('hud.roll'), () => this.act({ t: 'roll' }), { seal: true, big: true, icon: 'dice' }));
        if (this.autoRoll && !cur.inJail) this.scheduleAutoRoll(s);
        kids.push(this.upgradeBtn(s, cur));
        kids.push(this.plank(t('hud.properties'), () => this.open({ t: 'props', who: me }), { variant: 'scroll' }), this.plank(t('hud.trade'), () => this.open({ t: 'trade' }), { variant: 'iron', icon: 'swap' }));
        break;
      case 'buy': {
        const sq = square(ph.square);
        const price = sq.price as number;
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
        const input = h('input', { type: 'text', inputmode: 'numeric', class: 'bid-input', placeholder: t('hud.bidPh'), value: this.bidText, 'aria-label': t('hud.bid') });
        input.addEventListener('input', () => (this.bidText = input.value.replace(/[^0-9]/g, '')));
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
        kids.push(this.plank(t('hud.properties'), () => this.open({ t: 'props', who: me }), { variant: 'scroll' }), this.plank(t('hud.trade'), () => this.open({ t: 'trade' }), { variant: 'iron', icon: 'swap' }));
        break;
    }
    put();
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
    if (s.props[i]!.owner === cur.id && buildBlocker(s, cur.id, i) === null) {
      return this.plank(t('hud.upgrade', { amt: money(square(i).houseCost as number) }), () => this.act({ t: 'build', square: i }), { variant: 'shield', icon: 'coin' });
    }
    const anywhere = i === 0 && s.props.some((pr, k) => pr.owner === cur.id && buildBlocker(s, cur.id, k) === null);
    return anywhere ? this.plank(t('hud.upgradeAny'), () => this.open({ t: 'props', who: cur.id }), { variant: 'shield', icon: 'coin' }) : null;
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
          acts.push(this.btn(t('props.sell', { amt: money((sq.houseCost as number) / 2) }), () => this.act({ t: 'sellHouse', square: i }), 'small', !canCash || pr.houses === 0));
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
