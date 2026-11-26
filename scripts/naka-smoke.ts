// ทดสอบเชื่อม NAKALITE แบบครบวงจรกับ "platform ปลอม" (ไม่ต้องมี platform จริง):
//   platform ปลอม (http) ← game server จริง (PLATFORM=naka, --dev) ← ผู้เล่นจริง 2 คนผ่าน WebSocket (ถือ launch token)
// ตรวจ: roster นั่งถูกที่, คนนอกเข้าไม่ได้, เติมบอทให้ครบ 4, ผลถูกส่ง "ครั้งเดียว" ครบเฉพาะคนใน roster
// ใช้: npx tsx scripts/naka-smoke.ts
import { type ChildProcess, spawn } from 'node:child_process';
import http from 'node:http';
import { WebSocket } from 'ws';
import type { ClientMsg, ServerMsg } from '../shared/protocol.ts';
import { PICK_ALL_SEC, PICK_REVEAL_MS } from '../shared/constants.ts';

const API_PORT = 3901;
const GAME_PORT = 3902;
const KEY = 'gsk_smoke_secret';
const roster = [
  { userId: 'u-alice', username: 'Alice' },
  { userId: 'u-bob', username: 'Bob' },
];
const tokens: Record<string, (typeof roster)[number]> = { 'tok-alice': roster[0]!, 'tok-bob': roster[1]!, 'tok-eve': { userId: 'u-eve', username: 'Eve' } };
const session = { sessionId: 'sess-1', status: 'launching', game: { slug: 'kingdom-dice', title: 'Kingdom Dice', players: { min: 2, max: 4 } }, partyId: 'p1', roster, reward: null };

const results: { path: string; body: any }[] = [];
const fail = (msg: string): never => {
  console.error(`FAIL: ${msg}`);
  cleanup();
  process.exit(1);
};

// ---------- platform ปลอม ----------
const platform = http.createServer((req, res) => {
  let raw = '';
  req.on('data', (d) => (raw += d));
  req.on('end', () => {
    const reply = (status: number, json: unknown) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(json));
    if (req.headers.authorization !== `Bearer ${KEY}`) return reply(401, { message: 'Invalid game server key' });
    const body = raw ? JSON.parse(raw) : {};
    if (req.url === '/api/internal/game-sessions/identify') {
      const p = tokens[body.token];
      if (!p) return reply(401, { message: 'Invalid or expired launch token' });
      if (!roster.some((r) => r.userId === p.userId)) return reply(403, { message: 'Not in this session' });
      return reply(200, { status: true, data: { player: p, session } });
    }
    if (req.url === `/api/internal/game-sessions/${session.sessionId}/result`) {
      results.push({ path: req.url, body });
      return reply(200, { status: true, data: { sessionId: session.sessionId, status: 'finished', replayed: results.length > 1, payouts: [] } });
    }
    reply(404, { message: 'not found' });
  });
});

let game: ChildProcess | null = null;
function cleanup(): void {
  game?.kill();
  platform.close();
}

await new Promise<void>((r) => platform.listen(API_PORT, r));
game = spawn(process.execPath, ['--import', 'tsx', 'server/index.ts', '--dev', '--port', String(GAME_PORT)], {
  env: { ...process.env, PLATFORM: 'naka', NAKA_API_URL: `http://127.0.0.1:${API_PORT}/api`, NAKA_SERVER_KEY: KEY, NAKA_PENDING_FILE: `${process.env.TEMP ?? '.'}/naka-smoke-pending.json` },
  stdio: ['ignore', 'pipe', 'inherit'],
});
await new Promise<void>((resolve) => game!.stdout!.on('data', (d) => String(d).includes('http+ws') && resolve()));

// --serve: ไม่ทดสอบ แค่เปิด platform ปลอม + game server (เสิร์ฟ dist/) ไว้ให้เปิดลองด้วยเบราว์เซอร์
if (process.argv.includes('--serve')) {
  console.log(`open  http://127.0.0.1:${GAME_PORT}/?session=sess-1#token=tok-alice`);
  console.log(`open  http://127.0.0.1:${GAME_PORT}/?session=sess-1#token=tok-bob`);
  await new Promise(() => {});
}

// ---------- ผู้เล่น ----------
interface Client {
  ws: WebSocket;
  msgs: ServerMsg[];
}
function connect(token: string): Promise<Client> {
  return new Promise((resolve) => {
    const ws = new WebSocket(`ws://127.0.0.1:${GAME_PORT}/ws`);
    const c: Client = { ws, msgs: [] };
    ws.on('open', () => {
      ws.send(JSON.stringify({ t: 'join', mode: 'naka', name: '', avatar: 0, token } satisfies ClientMsg));
      resolve(c);
    });
    ws.on('message', (raw) => c.msgs.push(JSON.parse(raw.toString()) as ServerMsg));
  });
}
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const last = <T extends ServerMsg['t']>(c: Client, t: T) => c.msgs.filter((m) => m.t === t).at(-1) as Extract<ServerMsg, { t: T }> | undefined;

// 1) คนนอก roster / token ปลอมเข้าไม่ได้
const eve = await connect('tok-eve');
const fake = await connect('nope');
await wait(500);
const eveErr = last(eve, 'error')?.msg ?? '';
if (!/not in this session|not in this match|not in/i.test(eveErr)) console.log('note: eve got', JSON.stringify(eveErr));
if (last(eve, 'welcome')) fail('a player outside the roster got a seat');
if (!last(fake, 'error')) fail('a forged token was not refused');
if (last(fake, 'welcome')) fail('forged token got a seat');
console.log('outsider + forged token refused');

// 2) roster เข้าครบ → เริ่มเอง + เติมบอท
const alice = await connect('tok-alice');
await wait(400);
if (last(alice, 'room')?.state !== 'lobby') fail('should wait for Bob');
const bob = await connect('tok-bob');
await wait(1500);
const room = last(alice, 'room');
if (!room || room.state !== 'playing') fail(`match should start by itself, got ${room?.state}`);
if (!room?.match) fail('room should be flagged as a platform match');
const kinds = room!.players.map((p) => (p.bot ? 'bot' : 'human'));
if (kinds.join() !== 'human,human,bot,bot') fail(`seats should be 2 humans then 2 bots, got ${kinds.join()}`);
console.log('started by itself with', room!.players.map((p) => p.name).join(', '));

// 2b) หน้าเลือกลูกเต๋า: คนจริงทั้งสองเลือก → ช่วงเปลี่ยนใจ PICK_ALL_SEC → บอทสุ่มส่วนที่เหลือ → โชว์ผลสั้น ๆ แล้วเริ่มเกม
if (!room?.pick) fail('the dice pick screen should be open after the match starts');
alice.ws.send(JSON.stringify({ t: 'pickDice', dice: 'golden' } satisfies ClientMsg));
bob.ws.send(JSON.stringify({ t: 'pickDice', dice: 'twin' } satisfies ClientMsg));
await wait(PICK_ALL_SEC * 1000 + PICK_REVEAL_MS + 1000);
if (!last(alice, 'game')) fail('the game should start after the dice pick');
const dicePicked = last(alice, 'game')!.state.players.map((p) => p.dice);
if (new Set(dicePicked).size !== 4) fail(`every seat should hold a different dice, got ${dicePicked.join()}`);
console.log('dice picked:', dicePicked.join(', '));

// 3) เปิดลิงก์ซ้ำ (แท็บที่สอง) → ที่นั่งเดิม แท็บเก่าถูกปิด
const alice2 = await connect('tok-alice');
await wait(600);
if (last(alice2, 'welcome')?.you !== last(alice, 'welcome')?.you) fail('second tab should get the same seat');
if (alice.ws.readyState === WebSocket.OPEN) fail('the old tab should be closed');
console.log('second tab took over the same seat');

// 4) จบเกม (dev) → ส่งผลครั้งเดียว เฉพาะ roster
alice2.ws.send(JSON.stringify({ t: 'dev', a: 'end' } satisfies ClientMsg));
await wait(1500);
if (results.length !== 1) fail(`result should be sent exactly once, got ${results.length}`);
const body = results[0]!.body;
const ids = body.players.map((p: { userId: string }) => p.userId).sort();
if (ids.join() !== 'u-alice,u-bob') fail(`result must list exactly the roster, got ${ids.join()}`);
const ranks = body.players.map((p: { rank: number }) => p.rank).sort();
if (!(ranks[0] === 1 && ranks[1] <= 2)) fail(`ranks must start at 1 among the roster, got ${ranks.join()}`);
if (new Date(body.endedAt) < new Date(body.startedAt)) fail('endedAt before startedAt');
console.log('result sent once:', JSON.stringify(body.players.map((p: { userId: string; rank: number }) => [p.userId, p.rank])));

// 5) ไม่มี rematch
alice2.ws.send(JSON.stringify({ t: 'rematch' } satisfies ClientMsg));
await wait(300);
if (!/not available/i.test(last(alice2, 'error')?.msg ?? '')) fail('rematch should be refused in platform mode');
bob.ws.close();
alice2.ws.close();
console.log('OK');
cleanup();
process.exit(0);
