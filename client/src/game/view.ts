import { groupSquares, square } from '../../../shared/board.ts';
import type { GameActionMsg, PlayerInfo, RoomState } from '../../../shared/protocol.ts';
import { whoActs } from '../../../shared/rules.ts';
import { EMOTE_SHOW_MS, type EmoteId } from '../../../shared/emotes.ts';
import type { GameEvent, GameState } from '../../../shared/types.ts';
import { h, toast } from '../dom.ts';
import { sfx } from '../audio.ts';
import { cardText, onLang, sqName, t } from '../i18n.ts';
import { EVENT_COLOR } from './boardEffects.ts';
import { DICE_EMOJI } from './diceUi.ts';
import { emoteUrl } from './emotes.ts';
import { Hud } from './hud.ts';
import { GROUP_COLORS, seatStyle } from './layout.ts';
import { GameScene } from './scene.ts';

export interface GameViewOptions {
  me: number;
  send: (a: GameActionMsg) => void;
  rematch: () => void;
  leave: () => void;
  devEnd?: () => void;
  getPing?: () => number;
  /** match จากแพลตฟอร์ม: ไม่มี rematch */
  match?: boolean;
  /** ส่งอีโมจิตอบโต้ */
  emote?: (e: EmoteId) => void;
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const money = (n: number) => `$${n}`;
const FATE_ROLL_MS = 3400; // ทอยเต๋าการ์ดล้มละลายนานกว่าปกติ (850) ให้ลุ้น

/** ตัวคุมหน้าเกม: รับ state+events จาก server → เล่นแอนิเมชันตามลำดับ → อัปเดต HUD */
export class GameView {
  readonly el: HTMLElement;
  private scene: GameScene;
  private hud: Hud;
  private players: PlayerInfo[] = [];
  private queue: { state: GameState; events: GameEvent[] }[] = [];
  private busy = false;
  private ready = false;
  private disposed = false;
  private shown: GameState | null = null;
  private offLang: () => void;

  constructor(private o: GameViewOptions) {
    this.el = document.createElement('div');
    this.el.className = 'game-root';
    this.scene = new GameScene(this.el);
    this.hud = new Hud({ ...o, resetCamera: () => this.scene.resetCamera(), onSquarePick: () => this.refreshMarks() });
    this.el.append(this.hud.el, h('div', { class: 'scene-loading', role: 'status' },
      h('div', { class: 'card' }, h('h2', {}, t('lobby.loadingTitle')), h('p', { class: 'sub' }, t('lobby.loadingSub')))));
    // โหมดเลือกช่องให้ลูกเต๋า (ปิดด่าน/กับดัก) ได้สิทธิ์ก่อน ไม่งั้นเปิดรายละเอียดช่องตามปกติ
    this.scene.onTileClick = (i) => {
      if (!this.hud.pickSquare(i)) this.hud.showSquare(i);
    };
    this.scene.onTileHover = (i, x, y) => this.hud.showTip(i, x, y);
    this.scene.onStep = landing => sfx.step(landing);
    this.scene.onGate = closed => sfx.gate(closed);
    this.scene.onSnap = () => sfx.snap();
    this.scene.onSteam = () => sfx.steam();
    this.scene.onDieImpact = (strength, side) => sfx.dieImpact(strength, side);
    this.scene.onJump = () => sfx.whoosh();
    this.scene.onRailPlace = () => sfx.rail();
    this.scene.onTrainArrive = () => sfx.bell();
    this.scene.onTrainGo = () => sfx.whistle();
    this.scene.onMonopoly = (g, owner) => {
      const place = sqName(groupSquares(g)[0]!);
      const text = t('banner.monopoly', { name: this.name(owner), place });
      this.hud.showTurn(text, GROUP_COLORS[g] ?? '#ffd75a');
      this.hud.log(text, 'good');
      sfx.chime();
      sfx.coins();
    };
    window.addEventListener('keydown', this.onKey);
    this.offLang = onLang(() => this.scene.relabel());
  }

  async start(initial: GameState): Promise<void> {
    await Promise.all([
      this.scene.init(initial.players.map((p) => p.id), this.o.me),
      this.scene.preloadDice(initial.players.flatMap((p) => (p.dice ? [p.dice] : []))),
    ]);
    if (this.disposed) return;
    await this.scene.sync(initial, false);
    this.shown = initial;
    this.hud.update(initial);
    this.el.querySelector('.scene-loading')?.remove();
    this.refreshMarks();
    this.ready = true;
    this.hud.log(t('log.begins'), 'good');
    void this.pump();
  }

  /** นาฬิกาเวลาเกม: เวลา (ms ของเครื่องนี้) ที่เกมเริ่ม */
  setClock(startMs: number | null): void {
    this.hud.setClock(startMs);
  }

  setRoom(players: PlayerInfo[], state: RoomState, hostId: number): void {
    this.players = players;
    this.hud.setPlayers(players);
    this.hud.setRoom(state, hostId);
  }

  /** นาฬิกานับถอยหลังเวลาตัดสินใจ (turnMs ไม่มี = บอทเล่นอยู่/เกมจบ → ซ่อน) */
  setTurnTimer(state: GameState, turnMs?: number): void {
    this.hud.setTurnTimer(turnMs === undefined || state.phase.t === 'over' ? null : { endsAt: Date.now() + turnMs, who: whoActs(state)[0] ?? -1 });
  }

  onGame(state: GameState, events: GameEvent[], turnMs?: number): void {
    this.setTurnTimer(state, turnMs); // ตั้งทันทีที่ server ส่ง (ไม่รอคิวแอนิเมชัน)
    this.queue.push({ state, events });
    void this.pump();
  }

  private name(id: number | null): string {
    if (id === null) return t('hud.bank');
    return this.players.find((p) => p.id === id)?.name ?? t('hud.player', { n: id + 1 });
  }

  private async pump(): Promise<void> {
    if (this.busy || !this.ready) return;
    this.busy = true;
    try {
      while (this.queue.length && !this.disposed) {
        const { state, events } = this.queue.shift()!;
        // ถ้ามีงานค้างเยอะ (เช่น กลับมาจากแท็บเบื้องหลัง) ข้ามแอนิเมชัน
        const skip = this.queue.length > 3;
        if (!skip) {
          for (let k = 0; k < events.length; k++) {
            try {
              await this.play(events, k, state);
            } catch (e) {
              console.warn('animation failed', e);
            }
          }
        } else {
          // ข้ามแอนิเมชัน แต่บันทึกต้องครบ (ธุรกรรมทุกรายการยังต้องโชว์)
          for (const e of events) this.logEvent(e);
        }
        await this.scene.endDiceCam();
        await this.scene.sync(state, !skip, true);
        this.shown = state;
        this.hud.update(state);
        this.refreshMarks();
        for (const e of events) if (e.t === 'gameOver') this.hud.log(t('log.over'), 'good');
        // วงแหวนที่ตัวละครของคนที่ถึงตา + ซูมไปช่องที่กำลังประมูล/เสนอซื้อ (ซูมออกเมื่อจบ)
        this.scene.setTurn(state.phase.t === 'over' ? null : state.current);
        const act = this.activityTarget(state);
        this.scene.setActivity(act, act === null ? '' : seatStyle(whoActs(state)[0] ?? state.current).css);
        if (!skip) await this.scene.focusSquare(this.focusTarget(state));
        else void this.scene.focusSquare(this.focusTarget(state));
      }
    } finally {
      this.busy = false;
    }
  }

  /** เครื่องหมายปิดด่าน / กับดักของเรา / ไฮไลต์ช่องที่แตะเลือกได้ ตาม state ที่แสดงอยู่ */
  private refreshMarks(): void {
    const s = this.shown;
    if (!s) return;
    this.scene.setMarks({ blockade: s.blockade?.square ?? null, trap: s.trap?.square ?? null, pickable: this.hud.squareChoices() });
  }

  /** ช่องที่มีคนกำลังทำกิจกรรมอยู่ (ตัดสินใจซื้อ / ประมูล / เสนอซื้อ / จ่ายค่าเช่า) ให้มีแสงวิ่งที่ขอบ */
  private activityTarget(s: GameState): number | null {
    if (s.phase.t === 'over') return null;
    if (s.trade) return s.trade.get.props[0] ?? s.trade.give.props[0] ?? null;
    if (s.phase.t === 'buy' || s.phase.t === 'auction' || s.phase.t === 'rent' || s.phase.t === 'rail') return s.phase.square;
    return null;
  }

  unlockDock(): void {
    this.hud.unlockDock();
  }

  /** ช่องที่กล้องควรซูมเข้าไปดู: ช่องที่กำลังประมูล หรือช่องแรกในข้อเสนอเทรดที่ค้างอยู่ */
  private focusTarget(s: GameState): number | null {
    if (s.phase.t === 'over') return null;
    if (s.trade) return s.trade.get.props[0] ?? s.trade.give.props[0] ?? null;
    if (s.phase.t === 'auction') return s.phase.square;
    return null;
  }

  private placeColor(i: number): string {
    const sq = square(i);
    return GROUP_COLORS[sq.group ?? ''] ?? (sq.kind === 'gotojail' ? '#9b2d20' : '#c9922e');
  }

  private logEvent(e: GameEvent): void {
    const line = this.lineOf(e);
    if (line) this.hud.log(line[0], line[1]);
  }

  /**
   * บรรทัดในบันทึก (Chronicles) ของ event หนึ่ง: ใช้ทั้งตอนเล่นแอนิเมชันและตอนข้ามแอนิเมชันเพราะมีงานค้างคิว
   * (ต้องเขียนครบเสมอ ไม่งั้นธุรกรรมของบอท เช่นค่าเช่าที่จ่ายให้เรา จะหายจากบันทึก)
   */
  private lineOf(e: GameEvent): [string, 'normal' | 'good' | 'bad'] | null {
    const me = this.o.me;
    const n = (id: number | null) => this.name(id);
    switch (e.t) {
      case 'turn':
        return [t('log.turn', { name: n(e.player) }), 'normal'];
      case 'roll': {
        const [a, b] = e.dice;
        return [`${t('log.roll', { name: n(e.player), a, b, s: a + b })}${a === b ? ` ${t('log.doubles')}` : ''}`, 'normal'];
      }
      case 'fate': {
        const [a, b] = e.dice;
        return [t('log.fate', { name: n(e.player), a, b, s: a + b }), e.survived ? 'good' : 'bad'];
      }
      case 'rail':
        return [t('log.rail', { name: n(e.player), from: sqName(e.from), to: sqName(e.to) }), 'good'];
      case 'passGo':
        return [t('log.passGo', { name: n(e.player), amt: money(e.amount) }), 'good'];
      case 'buy':
        return [t('log.buy', { name: n(e.player), place: sqName(e.square), amt: money(e.price) }), 'good'];
      case 'pay': {
        // ธุรกรรมระหว่างผู้เล่น: เงินเข้าเรา = เขียวและบอกว่าจ่ายให้ "คุณ", เงินออกจากเรา = แดง
        const p = { from: n(e.from), to: n(e.to), amt: money(e.amount), why: t(`why.${e.reason}`) };
        if (e.to === me && e.from !== me) return [t('log.payYou', p), 'good'];
        return [t('log.pay', p), e.from === me ? 'bad' : 'normal'];
      }
      case 'card':
        return [t('log.draw', { name: n(e.player), text: cardText(e.deck, e.id) }), 'normal'];
      case 'jail':
        return [t('log.jail', { name: n(e.player) }), e.player === me ? 'bad' : 'normal'];
      case 'jailOut':
        return [t('log.jailOut', { name: n(e.player), how: t(`how.${e.how}`) }), 'good'];
      case 'build':
        return [t('log.build', { name: n(e.player), place: sqName(e.square), what: e.level === 5 ? t('info.hotelWord') : t('info.houses', { n: e.level }) }), 'normal'];
      case 'sellHouse':
        return [t('log.sell', { name: n(e.player), place: sqName(e.square), amt: money(e.amount) }), e.player === me ? 'good' : 'normal'];
      case 'mortgage':
        return [t('log.mortgage', { name: n(e.player), place: sqName(e.square), amt: money(e.amount) }), e.player === me ? 'good' : 'normal'];
      case 'unmortgage':
        return [t('log.unmortgage', { name: n(e.player), place: sqName(e.square), amt: money(e.amount) }), 'normal'];
      case 'auctionStart':
        return [t('log.auction', { place: sqName(e.square) }), 'normal'];
      case 'bid':
        return [t('log.bid', { name: n(e.player), amt: money(e.amount) }), 'normal'];
      case 'pass':
        return [t('log.passes', { name: n(e.player) }), 'normal'];
      case 'auctionEnd':
        return e.winner === null
          ? [t('log.unsold', { place: sqName(e.square) }), 'normal']
          : [t('log.auctionWon', { name: n(e.winner), place: sqName(e.square), amt: money(e.price) }), 'good'];
      case 'debt':
        return [t('log.debt', { name: n(e.player), to: n(e.creditor), amt: money(e.amount) }), 'bad'];
      case 'tradeProposed':
        return [t('log.tradeProposed', { a: n(e.from), b: n(e.to) }), 'normal'];
      case 'tradeDone':
        return [t('log.tradeDone', { a: n(e.from), b: n(e.to) }), 'good'];
      case 'tradeEnded':
        return [t('log.tradeEnded', { why: t(`tradeWhy.${e.why}`) }), 'normal'];
      case 'bankrupt':
        return [e.to !== null ? t('log.bankruptTo', { name: n(e.player), to: n(e.to) }) : t('log.bankrupt', { name: n(e.player) }), 'bad'];
      case 'roundEvent':
        return [t('log.event', { name: t(`event.${e.id}.name`), desc: t(`event.${e.id}.desc`, { group: e.group ? t(`group.${e.group}`) : '' }) }), e.id === 'bandits' ? 'bad' : 'good'];
      case 'roundEventEnd':
        return [t('log.eventEnd', { name: t(`event.${e.id}.name`) }), 'normal'];
      case 'skill': {
        // blockade/trap: target = ช่อง (กับดักมาถึงเฉพาะเจ้าของ = เรา)
        if (e.dice === 'blockade' || e.dice === 'trap') {
          const mineSq = this.shown?.props[e.target!]?.owner === me;
          return [t(`log.skill.${e.dice}`, { name: n(e.player), place: sqName(e.target!) }), e.dice === 'blockade' && mineSq ? 'bad' : 'good'];
        }
        // loaded: target = แต้มที่เลือก (ไม่ใช่ผู้เล่น)
        const target = e.target === undefined || e.dice === 'loaded' ? '' : n(e.target);
        return [t(`log.skill.${e.dice}`, { name: n(e.player), target, v: e.dice === 'loaded' ? String(e.target) : '' }), e.dice !== 'loaded' && e.target === me ? 'bad' : 'good'];
      }
      case 'trap': {
        const p = { name: n(e.player), owner: n(e.owner), place: sqName(e.square) };
        if (e.player === me) return [t('log.trapYou', p), 'bad'];
        return [t('log.trap', p), e.owner === me ? 'good' : 'normal'];
      }
      case 'perk':
        return [t(`log.perk.${e.dice}`, { name: n(e.player), amt: money(e.amount) }), 'good'];
      case 'skip':
        return [t('log.skip', { name: n(e.player) }), 'normal'];
      case 'gameOver':
        return e.winner !== null ? [t('log.wins', { name: n(e.winner) }), 'good'] : null;
      default:
        return null;
    }
  }

  private async play(events: GameEvent[], k: number, after: GameState): Promise<void> {
    const e = events[k]!;
    const next = events[k + 1];
    const sc = this.scene;
    this.logEvent(e);
    sc.eventEffects(e);
    switch (e.t) {
      case 'turn':
        this.hud.showTurn(e.player === this.o.me ? t('banner.yourTurn') : t('banner.turn', { name: this.name(e.player) }), seatStyle(e.player).css);
        if (e.player === this.o.me) sfx.bell();
        break;
      case 'roll': {
        const [a, b] = e.dice;
        // ลูกเต๋าที่ใช้ทอยเป็นโมเดลของผู้ทอย (ตามลูกเต๋าที่เลือกไว้)
        sc.setDiceStyle(after.players.find((p) => p.id === e.player)?.dice ?? null);
        // ซูมเข้าหาเต๋า → ทอย → เลขเด้งกลางจอ
        await sc.diceCam(async () => {
          await sc.rollDice(a, b);
          this.hud.showDice(a, b);
          if (a === b) {
            sfx.chime();
            sfx.coins();
          }
          await sleep(420);
        });
        // ไม่มีการเดินตามมา → ซูมออกเอง
        if (!events.slice(k + 1, k + 4).some((x) => x.t === 'move')) await sc.endDiceCam();
        break;
      }
      case 'move': {
        const forward = (e.to - e.from + 40) % 40;
        const back = (e.from - e.to + 40) % 40;
        await sc.followWhile(e.player, async () => {
          if ((next?.t === 'jail' && !next.landed) || forward === 0) await sc.jump(e.player, e.to);
          else if (forward <= 12) await sc.walk(e.player, Array.from({ length: forward }, (_, i) => (e.from + i + 1) % 40));
          else if (back <= 3) await sc.walk(e.player, Array.from({ length: back }, (_, i) => (e.from - i - 1 + 40) % 40));
          else await sc.jump(e.player, e.to);
          // หยุดที่ช่องไหน → ป๊อปอัปชื่อพื้นที่กลางจอ (ถ้ากำลังเข้าคุก ป๊อปอัปของคุกจะขึ้นแทน)
          if (next?.t !== 'jail') {
            this.hud.showPlace(sqName(e.to), this.placeColor(e.to));
            await sleep(750);
          }
        });
        break;
      }
      case 'fate': {
        // การ์ดล้มละลาย: เต๋าธรรมดาหมุนนานให้ลุ้น → เลขเด้ง → เว้นจังหวะ → ประกาศผล (ถ้าไม่รอด event bankrupt ตามมาเล่นต่อ)
        const [a, b] = e.dice;
        sc.setDiceStyle(null);
        await sc.diceCam(async () => {
          await sc.rollDice(a, b, FATE_ROLL_MS);
          this.hud.showDice(a, b);
          await sleep(1300);
        });
        if (e.survived) {
          this.hud.showTurn(t('banner.fateLive', { amt: money(e.amount) }), '#9be08a');
          sc.floatText(`+${money(e.amount)}`, sc.pieceSquare(e.player), '#9be08a', e.player);
          sfx.chime();
          sfx.coins();
          void sc.react(e.player, 'Cheering', 1200);
        } else {
          this.hud.showTurn(t('banner.fateDie'), '#ff6b5a');
          sfx.pay();
        }
        await sleep(1000);
        await sc.endDiceCam();
        break;
      }
      case 'rail':
        this.hud.showPlace(t('place.rail'), '#8d8579');
        await sc.rideRail(e.player, e.from, e.to);
        this.hud.showPlace(sqName(e.to), this.placeColor(e.to));
        await sleep(600);
        break;
      case 'passGo':
        sc.floatText(`+${money(e.amount)}`, 0, '#9be08a');
        if (e.player === this.o.me) sfx.coins();
        break;
      case 'buy':
        sc.floatText(`-${money(e.price)}`, e.square, '#ffd58a');
        sfx.buy();
        void sc.react(e.player, 'Cheering', 1200);
        await sleep(450);
        break;
      case 'pay': {
        sc.floatText(`-${money(e.amount)}`, sc.pieceSquare(e.from), '#ff9b8a', e.from);
        if (e.to !== null) sc.floatText(`+${money(e.amount)}`, sc.pieceSquare(e.to), '#9be08a', e.to);
        if (e.reason === 'rent') void sc.react(e.from, 'Hit_A', 900);
        if (e.reason === 'rent') sfx.rent();
        else sfx.pay();
        if (e.to === this.o.me) sfx.coin();
        await sleep(500);
        break;
      }
      case 'card': {
        const text = cardText(e.deck, e.id);
        this.hud.showCard(e.deck, text);
        sfx.card(e.deck);
        await sleep(2400);
        break;
      }
      case 'jail':
        sc.setJail(e.player, true);
        this.hud.showPlace(t('place.goJail'), '#9b2d20', true);
        await sleep(1200);
        break;
      case 'jailOut':
        sc.setJail(e.player, false);
        break;
      case 'build':
        sfx.hammer();
        break;
      case 'sellHouse':
        sfx.hammer();
        sc.floatText(`+${money(e.amount)}`, e.square, '#9be08a');
        break;
      case 'mortgage':
        sfx.clink();
        sc.floatText(`+${money(e.amount)}`, e.square, '#9be08a');
        break;
      case 'unmortgage':
        sfx.coin();
        sc.floatText(`-${money(e.amount)}`, e.square, '#ffd58a');
        break;
      case 'auctionStart':
        sfx.gavel();
        break;
      case 'bid':
        sfx.click();
        break;
      case 'pass':
        break;
      case 'auctionEnd':
        sfx.gavel();
        break;
      case 'debt':
        sfx.pay();
        break;
      case 'tradeProposed':
        if (e.to === this.o.me) {
          toast(t('toast.tradeOffer', { name: this.name(e.from) }), 'info');
          sfx.chime();
        }
        break;
      case 'tradeDone':
        sfx.coins();
        break;
      case 'tradeEnded':
        break;
      case 'bankrupt':
        sfx.lose();
        await sc.react(e.player, 'Death_A', 1300);
        sc.hidePiece(e.player);
        break;
      case 'roundEvent': {
        const name = t(`event.${e.id}.name`);
        this.hud.showTurn(t('banner.event', { name }), EVENT_COLOR[e.id], e.id);
        sfx.event(e.id);
        await sleep(900);
        break;
      }
      case 'roundEventEnd':
        break;
      case 'skill': {
        this.hud.showTurn(`${DICE_EMOJI[e.dice]} ${t(`dice.${e.dice}.name`)}!`, seatStyle(e.player).css);
        sfx.skill(e.dice);
        void sc.react(e.player, 'Cheering', 1000);
        if (e.dice === 'blockade' || e.dice === 'trap') {
          // วางเครื่องหมายทันที (ไม่รอ sync ท้ายชุด)
          const cur = this.shown;
          sc.setMarks({
            blockade: e.dice === 'blockade' ? e.target! : (cur?.blockade?.square ?? null),
            trap: e.dice === 'trap' ? e.target! : (cur?.trap?.square ?? null),
            pickable: [],
          });
        }
        await sleep(800);
        break;
      }
      case 'trap': {
        // กับดักงับ: ทุกคนเห็น, คนที่โดนได้ป้ายใหญ่ว่าจ่ายให้ใคร
        await sc.springTrap(e.square, e.player);
        const amt = money(e.amount);
        if (e.player === this.o.me) {
          this.hud.showTurn(t('banner.trapYou', { amt, owner: this.name(e.owner) }), '#c0392b');
        } else {
          this.hud.showTurn(t('banner.trap', { name: this.name(e.player), owner: this.name(e.owner) }), seatStyle(e.owner).css);
          if (e.owner === this.o.me) sfx.coins();
        }
        sc.floatText(`🪤 −${amt}`, e.square, '#ff7a6a');
        await sleep(900);
        break;
      }
      case 'perk':
        sc.floatText(e.dice === 'insurance' ? `☂️ −${money(e.amount)}` : `+${money(e.amount)}`, sc.pieceSquare(e.player), '#9be08a', e.player);
        if (e.player === this.o.me) sfx.coins();
        else sfx.coin();
        await sleep(450);
        break;
      case 'swap':
        // สองตัวละครกระโดดสลับที่กัน
        await Promise.all([sc.jump(e.a, e.posA), sc.jump(e.b, e.posB)]);
        this.hud.showPlace(sqName(e.posA), this.placeColor(e.posA));
        await sleep(600);
        break;
      case 'skip':
        sfx.skill('frost');
        await sleep(500);
        break;
      case 'gameOver':
        if (e.winner !== null) {
          if (e.winner === this.o.me) sfx.win();
          await sc.react(e.winner, 'Cheering', 1500);
        }
        break;
    }
  }

  private onKey = (e: KeyboardEvent): void => {
    if (e.key === 'r' || e.key === 'R') this.scene.resetCamera();
    if (e.key === 'm' || e.key === 'M') sfx.toggleMusic();
  };

  /** ใครสักคน (รวมเรา) ส่งอีโมจิ: สติกเกอร์ข้างแบนเนอร์ชื่อ + เสียง */
  onEmote(from: number, e: EmoteId): void {
    if (this.disposed) return;
    this.hud.showEmote(from, emoteUrl(e), EMOTE_SHOW_MS);
    sfx.pop();
  }

  get current(): GameState | null {
    return this.shown;
  }

  dispose(): void {
    this.disposed = true;
    window.removeEventListener('keydown', this.onKey);
    this.offLang();
    this.hud.dispose();
    this.scene.dispose();
    this.el.remove();
  }
}
