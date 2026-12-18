import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer, WebSocket } from 'ws';
import { MAX_PAYLOAD, MSG_PER_SEC, TICK_MS } from '../shared/constants.ts';
import type { ServerMsg } from '../shared/protocol.ts';
import { handleAdminLogs } from './adminLogs.ts';
import { createGameLog } from './gamelog.ts';
import { createAdapter } from './platform/create.ts';
import type { Conn, Room, Seat } from './room.ts';
import { RoomManager } from './rooms.ts';
import { parseClientMsg } from './validate.ts';

const argv = process.argv.slice(2);
const argVal = (name: string) => {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : undefined;
};
const DEV = argv.includes('--dev');
const PORT = Number(argVal('--port') ?? process.env.PORT ?? 2567);
const TRUST_PROXY = process.env.TRUST_PROXY === '1';

const NAKA = process.env.PLATFORM === 'naka'; // ตรงกับเงื่อนไขใน createAdapter
const adapter = createAdapter(process.env.PLATFORM);
const gameLog = createGameLog(process.env, DEV);
const manager = new RoomManager(Date.now, {
  log: gameLog.writer ?? undefined,
  platform: process.env.PLATFORM ?? 'local',
  allowBots: DEV, // ห้องปกติโหมดจริงต้องเป็นคนครบ 4 (match จากแพลตฟอร์มเติมบอทเองเสมอ)
  onResult: (ranking) => void adapter.saveResult('room', ranking.map((r) => ({ playerId: String(r.playerId), rank: r.rank }))),
  onMatch: (report) => void adapter.reportMatch?.(report),
});

// ---------- static (dist/) ----------
const DIST = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist');
const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.glb': 'model/gltf-binary',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.wav': 'audio/wav',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
};

const server = http.createServer((req, res) => {
  try {
    const url = new URL(req.url ?? '/', 'http://localhost');
    // health check ของ host/monitor: ตอบทันที ไม่แตะ DB/platform API ไม่มีข้อมูลลับ
    if (url.pathname === '/healthz') {
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify({ ok: true, platform: NAKA ? 'naka' : 'standalone' }));
      return;
    }
    if (url.pathname.startsWith('/admin/logs')) {
      void handleAdminLogs(req, res, url, { reader: gameLog.reader, token: process.env.ADMIN_TOKEN, dev: DEV }).catch(() => {
        if (!res.headersSent) res.writeHead(500, { 'content-type': 'text/plain' });
        res.end('Error');
      });
      return;
    }
    let rel = decodeURIComponent(url.pathname);
    if (rel.endsWith('/')) rel += 'index.html';
    const file = path.normalize(path.join(DIST, rel));
    if (!file.startsWith(DIST + path.sep)) {
      res.writeHead(403).end('Forbidden'); // กัน path traversal
      return;
    }
    fs.stat(file, (err, st) => {
      if (err || !st.isFile()) {
        res.writeHead(404, { 'content-type': 'text/plain' }).end(DEV ? 'Not built. Use the Vite dev server (port 5173).' : 'Not found');
        return;
      }
      // สตรีม + รองรับ Range (ไฟล์เพลงใหญ่หลายสิบ MB, <audio> ต้องการ seek/โหลดบางส่วน)
      const type = MIME[path.extname(file)] ?? 'application/octet-stream';
      const m = /^bytes=(\d*)-(\d*)$/.exec(String(req.headers.range ?? ''));
      let start = 0;
      let end = st.size - 1;
      if (m && (m[1] || m[2])) {
        if (m[1]) {
          start = Number(m[1]);
          if (m[2]) end = Math.min(Number(m[2]), end);
        } else {
          start = Math.max(0, st.size - Number(m[2])); // bytes=-N = N ไบต์สุดท้าย
        }
        if (start > end) {
          res.writeHead(416, { 'content-range': `bytes */${st.size}` }).end();
          return;
        }
        res.writeHead(206, { 'content-type': type, 'accept-ranges': 'bytes', 'content-range': `bytes ${start}-${end}/${st.size}`, 'content-length': end - start + 1 });
      } else {
        res.writeHead(200, { 'content-type': type, 'accept-ranges': 'bytes', 'content-length': st.size });
      }
      const stream = fs.createReadStream(file, { start, end });
      stream.on('error', () => res.destroy());
      res.on('close', () => stream.destroy());
      stream.pipe(res);
    });
  } catch {
    res.writeHead(400).end('Bad request');
  }
});

// ---------- WebSocket ----------
const wss = new WebSocketServer({ server, path: '/ws', maxPayload: MAX_PAYLOAD });

wss.on('connection', (ws, req) => {
  const fwd = TRUST_PROXY ? String(req.headers['x-forwarded-for'] ?? '').split(',')[0]?.trim() : '';
  const ip = fwd || req.socket.remoteAddress || 'unknown';

  const conn: Conn = {
    send: (msg: ServerMsg) => {
      if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg));
    },
    close: () => ws.close(),
  };

  let room: Room | null = null;
  let seat: Seat | null = null;
  let windowStart = Date.now();
  let windowCount = 0;

  const enter = (r: { room: Room; seat: Seat } | { error: string }) => {
    if ('error' in r) return conn.send({ t: 'error', msg: r.error });
    room = r.room;
    seat = r.seat;
  };
  const fail = (msg: string) => conn.send({ t: 'error', msg });

  ws.on('message', async (data, isBinary) => {
    const now = Date.now();
    if (now - windowStart >= 1000) {
      windowStart = now;
      windowCount = 0;
    }
    if (++windowCount > MSG_PER_SEC) return ws.close(1008, 'rate limit');
    if (isBinary) return;

    const msg = parseClientMsg(data.toString());
    if (!msg) return;

    switch (msg.t) {
      case 'ping':
        return conn.send({ t: 'pong', c: msg.c });

      case 'join': {
        if (room) return fail('Already in a room');
        const who = await adapter.identify(msg);
        if ('error' in who) return fail(who.error);
        if (room) return; // join ซ้อนระหว่างรอ identify
        if (who.match) return enter(manager.joinMatch(conn, who.playerId, who.match));
        if (adapter.platformOnly) return fail('Open this game from NAKALITE');
        return enter(manager.join(conn, ip, msg.mode, who.name, who.avatar ?? msg.avatar, msg.code, msg.opts));
      }

      case 'resume': {
        if (room) return fail('Already in a room');
        return enter(manager.resume(conn, msg.code, msg.token));
      }
    }

    if (!room || !seat) return fail('Not in a room');
    const r: Room = room;
    const s: Seat = seat;

    switch (msg.t) {
      case 'ready':
        return r.setReady(s, msg.v);
      case 'avatar':
        return r.setAvatar(s, msg.v);
      case 'host': {
        const err = r.hostAction(s, msg.a, msg.id, msg.opts);
        if (err) fail(err);
        return;
      }
      case 'act': {
        const err = r.act(s, msg.a);
        if (err) fail(err);
        return;
      }
      case 'pickDice': {
        const err = r.pickDice(s, msg.dice);
        if (err) fail(err);
        return;
      }
      case 'emote':
        return r.emote(s, msg.e);
      case 'rematch': {
        const err = r.rematch(s);
        if (err) fail(err);
        return;
      }
      case 'leave':
        room = null;
        seat = null;
        return r.leave(s);
      case 'dev':
        if (!DEV) return fail('Dev only');
        return r.finish();
    }
  });

  ws.on('close', () => {
    if (room && seat) room.disconnect(seat, conn);
  });
  ws.on('error', () => ws.close());
});

setInterval(() => manager.tick(), TICK_MS);

server.listen(PORT, () => {
  console.log(`[server] http+ws on :${PORT}${DEV ? ' (dev)' : ''} platform=${process.env.PLATFORM ?? 'local'} gamelog=${gameLog.describe}`);
});
