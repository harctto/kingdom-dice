// ใช้: npm run bots -- <ROOMCODE> [n=1] [ws://localhost:2567/ws]
// ส่ง "ผู้เล่นจริง" n คนเข้าห้องเดียวกันผ่าน WebSocket จริง (ทดสอบ flow + load) แต่ละคนกด Ready เอง
import { WebSocket } from 'ws';
import type { ClientMsg, ServerMsg } from '../shared/protocol.ts';

const [code, nArg, urlArg] = process.argv.slice(2);
if (!code) {
  console.error('usage: npm run bots -- <ROOMCODE> [n=1] [ws-url]');
  process.exit(1);
}
const n = Math.max(1, Number(nArg ?? 1));
const url = urlArg ?? 'ws://localhost:2567/ws';

for (let i = 0; i < n; i++) {
  const ws = new WebSocket(url);
  const name = `Tester${i + 1}`;
  const send = (m: ClientMsg) => ws.send(JSON.stringify(m));
  ws.on('open', () => send({ t: 'join', mode: 'code', name, avatar: i % 8, code: code.toUpperCase() }));
  ws.on('message', (raw) => {
    const m = JSON.parse(raw.toString()) as ServerMsg;
    if (m.t === 'welcome') {
      console.log(`${name} seated #${m.you}`);
      setTimeout(() => send({ t: 'ready', v: true }), 500 + i * 200);
    } else if (m.t === 'error') {
      console.error(`${name}: ${m.msg}`);
      ws.close();
    } else if (m.t === 'closed' || m.t === 'kicked') {
      console.log(`${name}: ${m.t}`);
      ws.close();
    }
  });
  ws.on('close', () => console.log(`${name} disconnected`));
}
