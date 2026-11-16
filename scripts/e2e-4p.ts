// ทดสอบครบวงจรกับ server จริง: ผู้เล่นจริง 4 คน (WebSocket) เข้า Quick Play → เริ่มเอง → เล่นผ่าน `act` → เกมจบ
// ใช้: npm run dev (หรือ npm start) ในอีกหน้าต่าง แล้ว  npx tsx scripts/e2e-4p.ts [ws-url] [maxActions=400]
import { WebSocket } from 'ws';
import { chooseAction } from '../server/bot.ts';
import type { ClientMsg, GameActionMsg, ServerMsg } from '../shared/protocol.ts';
import { DICE_IDS } from '../shared/dice.ts';
import { standings, whoActs } from '../shared/rules.ts';
import type { GameState } from '../shared/types.ts';

const url = process.argv[2] ?? 'ws://localhost:2567/ws';
const maxActions = Number(process.argv[3] ?? 400);

interface Client {
  name: string;
  ws: WebSocket;
  id: number;
  state: GameState | null;
  roomState: string;
  acts: number;
  errors: string[];
  inflight: boolean;
  pending: boolean;
}

const fail = (msg: string): never => {
  console.error(`FAIL: ${msg}`);
  process.exit(1);
};

const clients: Client[] = [];
let totalActs = 0;
let forfeiting = false;
let done = false;

function strip(a: ReturnType<typeof chooseAction>): GameActionMsg {
  const { by: _by, ...rest } = a as typeof a & { by: number };
  return rest as GameActionMsg;
}

/** จังหวะเล่นแบบคน: ไม่เกิน ~15 action/วินาทีต่อคน (server ตัดการเชื่อมต่อถ้าเกิน 30 ข้อความ/วินาที) */
function schedule(c: Client): void {
  if (c.pending) return;
  c.pending = true;
  setTimeout(() => {
    c.pending = false;
    drive(c);
  }, 70);
}

function drive(c: Client): void {
  const s = c.state;
  if (c.inflight || !s || s.phase.t === 'over' || !whoActs(s).includes(c.id)) return;
  if (forfeiting) {
    // เกมยาวเกินไป: ให้คนอื่นยอมแพ้ทีละคน (c0 เป็นผู้ชนะ)
    if (c.name !== 'P0') return void send(c, { t: 'act', a: { t: 'forfeit' } });
  }
  const a = chooseAction(s, c.id);
  c.acts++;
  totalActs++;
  if (totalActs >= maxActions && !forfeiting) {
    forfeiting = true;
    console.log(`reached ${maxActions} actions: the other players forfeit`);
    for (const o of clients) if (o.name !== 'P0') send(o, { t: 'act', a: { t: 'forfeit' } });
    return;
  }
  send(c, { t: 'act', a: strip(a) });
}

const pickSent = new Set<number>();
const send = (c: Client, m: ClientMsg) => {
  if (m.t === 'act') c.inflight = true;
  c.ws.send(JSON.stringify(m));
};

function connect(name: string): Promise<Client> {
  return new Promise((resolve) => {
    const ws = new WebSocket(url);
    const c: Client = { name, ws, id: -1, state: null, roomState: 'lobby', acts: 0, errors: [], inflight: false, pending: false };
    ws.on('open', () => {
      send(c, { t: 'join', mode: 'quick', name, avatar: 0 });
      resolve(c);
    });
    ws.on('message', (raw) => {
      const m = JSON.parse(raw.toString()) as ServerMsg;
      if (m.t === 'welcome') c.id = m.you;
      else if (m.t === 'room') {
        c.roomState = m.state;
        // หน้าเลือกลูกเต๋า: ทุกคนเลือกคนละแบบ (ตามที่นั่ง)
        if (m.pick && !m.pick.locked && c.id >= 0 && m.pick.picks[c.id] === undefined && !pickSent.has(c.id)) {
          pickSent.add(c.id);
          send(c, { t: 'pickDice', dice: DICE_IDS[(c.id * 3) % DICE_IDS.length]! });
        }
        if (m.state === 'ended' && !done) {
          done = true;
          finish();
        }
      } else if (m.t === 'game') {
        c.state = m.state;
        c.inflight = false;
        schedule(c);
      } else if (m.t === 'error') {
        c.errors.push(m.msg);
        c.inflight = false;
        if (forfeiting) console.log(name, 'error:', m.msg);
        // บอทตัดสินใจจากข้อมูลล่าสุด: error ระหว่างรอ animate/sync ไม่ควรเกิด
        if (!forfeiting) fail(`${name} got server error: ${m.msg}`);
      } else if (m.t === 'closed') fail(`${name}: room closed (${m.reason})`);
    });
    ws.on('close', (code) => {
      if (!done) console.log(name, 'socket closed, code', code);
    });
    ws.on('error', (e) => fail(`${name}: ${e.message}`));
  });
}

function finish(): void {
  const s = clients.find((c) => c.state)?.state;
  if (!s) return fail('no state');
  const final = clients.map((c) => c.state).find((x) => x?.phase.t === 'over');
  if (!final) return fail('room ended but no client saw phase "over"');
  const rank = standings(final);
  console.log('game over after', totalActs, 'actions; winner seat', final.winner);
  console.log('standings:', JSON.stringify(rank));
  if (rank.length !== 4) fail('standings should list all 4 players');
  const ranks = rank.map((r) => r.rank).sort();
  if (ranks.join() !== '1,2,3,4') console.log('note: ranks', ranks.join(','), '(ties allowed only for survivors)');
  if (rank.filter((r) => r.rank === 1).length !== 1) fail('exactly one winner expected');
  for (const c of clients) console.log(`${c.name}: seat ${c.id}, ${c.acts} actions`);
  console.log('OK');
  for (const c of clients) c.ws.close();
  setTimeout(() => process.exit(0), 200);
}

for (let i = 0; i < 4; i++) clients.push(await connect(`P${i}`));
setTimeout(() => {
  const s = clients.find((c) => c.state)?.state;
  console.error('state at timeout:', JSON.stringify({ phase: s?.phase, current: s?.current, players: s?.players.map((p) => [p.id, p.cash, p.bankrupt]), trade: s?.trade }), 'roomStates', clients.map((c) => c.roomState).join());
  fail('timeout: game did not finish in 60s');
}, 60_000);
