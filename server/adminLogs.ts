// หน้าดูประวัติเกม: /admin/logs (รายการ) และ /admin/logs/<id> (ทีละ action/event), เพิ่ม .json ท้าย URL เพื่อได้ JSON
// ป้องกันด้วย ADMIN_TOKEN (ส่งผ่าน ?key= ครั้งแรก แล้วเก็บ cookie / หรือ header Authorization: Bearer). ไม่ตั้ง token = ปิด (404) ยกเว้น --dev
import { timingSafeEqual } from 'node:crypto';
import type http from 'node:http';
import type { EntryRow, GameLogReader, MatchSummary } from './gamelog.ts';

const esc = (v: unknown): string => String(v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);
const when = (ms: number): string => new Date(ms).toLocaleString('th-TH', { timeZone: 'Asia/Bangkok', dateStyle: 'medium', timeStyle: 'medium' });
const mins = (s: number | null): string => (s === null ? 'ยังไม่จบ' : `${Math.floor(s / 60)} นาที ${s % 60} วิ`);
const mmss = (ms: number): string => `${String(Math.floor(ms / 60000)).padStart(2, '0')}:${String(Math.floor((ms % 60000) / 1000)).padStart(2, '0')}`;

const safeEq = (a: string, b: string): boolean => {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

const CSS = `body{font:14px/1.5 system-ui,sans-serif;margin:16px;background:#1b1712;color:#eadfc8}a{color:#f0c060}table{border-collapse:collapse;width:100%}
th,td{border:1px solid #4a3d2a;padding:4px 8px;text-align:left;vertical-align:top}th{background:#2b2217}code{font:12px ui-monospace,monospace;word-break:break-all}
.action td{background:#2a2412}.bot{color:#9ad}.afk{color:#e88}.dim{color:#9a8c70}`;

const page = (title: string, body: string): string => `<!doctype html><html lang="th"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title><style>${CSS}</style><body>${body}</body></html>`;

function listPage(rows: MatchSummary[]): string {
  const tr = rows
    .map((m) => {
      const names = m.players.map((p) => `${esc(p.name)}${p.bot ? ' 🤖' : ''}${m.winner === p.id ? ' 🏆' : ''}`).join(', ');
      return `<tr><td>${esc(when(m.startedAt))}</td><td>${esc(mins(m.durationS))}</td><td>${esc(m.room)}</td><td>${esc(m.platform)}</td><td>${names}</td><td><a href="/admin/logs/${esc(m.id)}">ดู log</a></td></tr>`;
    })
    .join('');
  return page('ประวัติเกม', `<h1>ประวัติเกม (${rows.length})</h1><table><tr><th>เริ่มเมื่อ</th><th>ใช้เวลา</th><th>ห้อง</th><th>แพลตฟอร์ม</th><th>ผู้เล่น</th><th></th></tr>${tr}</table>`);
}

function detailPage(m: MatchSummary, entries: EntryRow[]): string {
  const name = (id: number | null): string => (id === null ? '' : (m.players.find((p) => p.id === id)?.name ?? `#${id}`));
  const players = m.players.map((p) => `<li>#${p.id} ${esc(p.name)}${p.bot ? ' (บอท)' : ''} — ลูกเต๋า: ${esc(p.dice ?? '-')}${p.userId ? ` — user ${esc(p.userId)}` : ''}</li>`).join('');
  const ranks = m.standings.length ? m.standings.map((s) => `${s.rank}. ${esc(name(s.playerId))}`).join(' · ') : 'ยังไม่จบ';
  const rows = entries
    .map((e) => {
      const d = e.data as { t?: string } | null;
      return `<tr class="${esc(e.kind)}"><td>${e.seq}</td><td>${mmss(e.ts - m.startedAt)}</td><td>${e.round}</td><td>${e.turn}</td><td>${esc(e.kind)}</td><td>${esc(name(e.actor))}</td><td class="${esc(e.source)}">${esc(e.source)}</td><td><b>${esc(d?.t ?? '')}</b> <code>${esc(JSON.stringify(e.data))}</code></td></tr>`;
    })
    .join('');
  return page(`เกม ${m.room}`, `<p><a href="/admin/logs">← รายการ</a> · <a href="/admin/logs/${esc(m.id)}.json">JSON</a></p>
<h1>ห้อง ${esc(m.room)}</h1><p>เริ่ม ${esc(when(m.startedAt))} · ใช้เวลา ${esc(mins(m.durationS))} · แพลตฟอร์ม ${esc(m.platform)}</p>
<ul>${players}</ul><p>อันดับ: ${ranks}</p>
<table><tr><th>#</th><th>เวลาในเกม</th><th>รอบ</th><th>ตา</th><th>ชนิด</th><th>ผู้เล่น</th><th>ที่มา</th><th>ข้อมูล</th></tr>${rows}</table>
<p class="dim">${entries.length} บรรทัด · ที่มา: human = ผู้เล่นกดเอง, bot = ที่นั่งบอท, afk = คนจริงที่หมดเวลาแล้วบอทเล่นแทน, system = ผลที่ engine ส่งกลับ</p>`);
}

export interface AdminOpts {
  reader: GameLogReader | null;
  token: string | undefined;
  dev: boolean;
}

/** คืน true ถ้าจัดการ request แล้ว (path ขึ้นต้นด้วย /admin/logs) */
export async function handleAdminLogs(req: http.IncomingMessage, res: http.ServerResponse, url: URL, o: AdminOpts): Promise<boolean> {
  if (url.pathname !== '/admin/logs' && !url.pathname.startsWith('/admin/logs/')) return false;
  const send = (code: number, type: string, body: string, headers: Record<string, string> = {}) => res.writeHead(code, { 'content-type': `${type}; charset=utf-8`, 'cache-control': 'no-store', ...headers }).end(body);

  if (!o.token && !o.dev) return send(404, 'text/plain', 'Not found'), true;
  let setCookie: Record<string, string> = {};
  if (o.token) {
    const cookie = /(?:^|;\s*)admin_key=([^;]*)/.exec(String(req.headers.cookie ?? ''))?.[1];
    const given = url.searchParams.get('key') ?? cookie ?? /^Bearer (.+)$/.exec(String(req.headers.authorization ?? ''))?.[1] ?? '';
    if (!safeEq(decodeURIComponent(given), o.token)) return send(401, 'text/plain', 'Unauthorized: เปิด /admin/logs?key=<ADMIN_TOKEN>'), true;
    if (url.searchParams.get('key')) setCookie = { 'set-cookie': `admin_key=${encodeURIComponent(o.token)}; Path=/admin; HttpOnly; SameSite=Strict; Max-Age=86400` };
  }
  if (!o.reader) return send(200, 'text/html', page('ประวัติเกม', '<p>ปลายทาง log ตอนนี้ไม่รองรับการย้อนดู (stdout) — ตั้ง <code>TURSO_URL</code> + <code>TURSO_TOKEN</code> หรือ <code>LOG_DB_FILE</code> เพื่อเปิดหน้านี้ หรือดู log ใน dashboard ของโฮสต์</p>'), setCookie), true;

  const m = /^\/admin\/logs\/([0-9a-f-]{36})(\.json)?$/.exec(url.pathname);
  if (url.pathname === '/admin/logs' || url.pathname === '/admin/logs/') {
    const rows = await o.reader.listMatches(Number(url.searchParams.get('limit')) || 100);
    return url.searchParams.get('format') === 'json' ? send(200, 'application/json', JSON.stringify(rows), setCookie) : send(200, 'text/html', listPage(rows), setCookie), true;
  }
  if (!m) return send(404, 'text/plain', 'Not found'), true;
  const found = await o.reader.getMatch(m[1] as string);
  if (!found) return send(404, 'text/plain', 'Not found'), true;
  return m[2] ? send(200, 'application/json', JSON.stringify(found), setCookie) : send(200, 'text/html', detailPage(found.match, found.entries), setCookie), true;
}
