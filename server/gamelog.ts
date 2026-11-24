// บันทึกประวัติเกม (ตา/action/event) ไว้ย้อนดู. ไม่แตะกติกา: Room เรียกแค่ start/record/end และทุกอย่างกลืน error (log พังต้องไม่ทำให้เกมพัง)
// ปลายทาง: Turso (HTTP, ไม่ต้องลง dependency) | SQLite ไฟล์ในเครื่อง (node:sqlite) | stdout (JSON ต่อบรรทัด)

export type Arg = string | number | null;
export type Row = Record<string, Arg>;
export interface Stmt {
  sql: string;
  args?: Arg[];
}

/** ชั้นต่อ DB เดียวกันใช้ SQL ชุดเดียว (SQLite dialect): sqlite ในเครื่อง หรือ Turso */
export interface Db {
  batch(stmts: Stmt[]): Promise<void>;
  all(sql: string, args?: Arg[]): Promise<Row[]>;
  close?(): void;
}

export interface MatchPlayer {
  id: number;
  name: string;
  bot: boolean;
  dice?: string;
  userId?: string;
}
export interface MatchStart {
  id: string;
  room: string;
  startedAt: number;
  platform: string;
  players: MatchPlayer[];
}
export interface MatchEnd {
  endedAt: number;
  winner: number | null;
  standings: { playerId: number; rank: number }[];
}
export type EntrySource = 'human' | 'bot' | 'afk' | 'system';
export interface Entry {
  kind: 'action' | 'event';
  ts: number;
  round: number;
  turn: number;
  actor: number | null;
  source: EntrySource;
  data: unknown;
}

/** ฝั่งเขียน (Room ใช้) */
export interface GameLogger {
  start(m: MatchStart): void;
  record(matchId: string, entries: Entry[]): void;
  end(matchId: string, m: MatchEnd): void;
}
/** ฝั่งอ่าน (หน้า admin ใช้) */
export interface GameLogReader {
  listMatches(limit?: number): Promise<MatchSummary[]>;
  getMatch(id: string): Promise<{ match: MatchSummary; entries: EntryRow[] } | null>;
}
export interface MatchSummary {
  id: string;
  room: string;
  startedAt: number;
  endedAt: number | null;
  durationS: number | null;
  platform: string;
  players: MatchPlayer[];
  winner: number | null;
  standings: { playerId: number; rank: number }[];
}
export interface EntryRow {
  seq: number;
  kind: string;
  ts: number;
  round: number;
  turn: number;
  actor: number | null;
  source: string;
  data: unknown;
}

const SCHEMA: string[] = [
  `CREATE TABLE IF NOT EXISTS matches (
     id TEXT PRIMARY KEY, room TEXT NOT NULL, started_at INTEGER NOT NULL, ended_at INTEGER, duration_ms INTEGER,
     platform TEXT NOT NULL, players TEXT NOT NULL, winner INTEGER, standings TEXT)`,
  `CREATE TABLE IF NOT EXISTS entries (
     match_id TEXT NOT NULL, seq INTEGER NOT NULL, kind TEXT NOT NULL, ts INTEGER NOT NULL, round INTEGER NOT NULL,
     turn INTEGER NOT NULL, actor INTEGER, source TEXT NOT NULL, data TEXT NOT NULL, PRIMARY KEY (match_id, seq))`,
  'CREATE INDEX IF NOT EXISTS matches_started ON matches (started_at DESC)',
];

const json = (v: unknown, fallback: unknown): unknown => {
  try {
    return JSON.parse(String(v));
  } catch {
    return fallback;
  }
};
const num = (v: Arg | undefined): number | null => (v === null || v === undefined ? null : Number(v));

/** เขียน/อ่านผ่าน Db ด้วยคิวเรียงลำดับ (fire-and-forget: error ถูกพิมพ์แล้วทิ้ง) */
export class DbGameLog implements GameLogger, GameLogReader {
  private chain: Promise<unknown> = Promise.resolve();
  private seq = new Map<string, number>();
  private lastErr = 0;
  private db: Promise<Db> | null = null;

  constructor(private readonly open: () => Promise<Db>) {
    void this.queue((db) => db.batch(SCHEMA.map((sql) => ({ sql }))));
  }

  private queue<T>(fn: (db: Db) => Promise<T>): Promise<T | undefined> {
    const run = async (): Promise<T | undefined> => {
      try {
        this.db ??= this.open();
        return await fn(await this.db);
      } catch (e) {
        const now = Date.now();
        if (now - this.lastErr > 10_000) {
          this.lastErr = now;
          console.error('[gamelog] write failed:', e instanceof Error ? e.message : e);
        }
        return undefined;
      }
    };
    const next = this.chain.then(run, run);
    this.chain = next;
    return next;
  }

  /** รอคิวเขียนให้หมด (ใช้ในเทสต์/ตอนปิด server) */
  async flush(): Promise<void> {
    await this.chain;
  }

  start(m: MatchStart): void {
    this.seq.set(m.id, 0);
    void this.queue((db) =>
      db.batch([{ sql: 'INSERT OR REPLACE INTO matches (id, room, started_at, platform, players) VALUES (?,?,?,?,?)', args: [m.id, m.room, m.startedAt, m.platform, JSON.stringify(m.players)] }]),
    );
  }

  record(matchId: string, entries: Entry[]): void {
    if (!entries.length) return;
    let seq = this.seq.get(matchId) ?? 0;
    const stmts: Stmt[] = entries.map((e) => ({
      sql: 'INSERT OR IGNORE INTO entries (match_id, seq, kind, ts, round, turn, actor, source, data) VALUES (?,?,?,?,?,?,?,?,?)',
      args: [matchId, seq++, e.kind, e.ts, e.round, e.turn, e.actor, e.source, JSON.stringify(e.data)],
    }));
    this.seq.set(matchId, seq);
    void this.queue((db) => db.batch(stmts));
  }

  end(matchId: string, m: MatchEnd): void {
    this.seq.delete(matchId);
    void this.queue((db) =>
      db.batch([
        {
          sql: 'UPDATE matches SET ended_at = ?, duration_ms = ? - started_at, winner = ?, standings = ? WHERE id = ?',
          args: [m.endedAt, m.endedAt, m.winner, JSON.stringify(m.standings), matchId],
        },
      ]),
    );
  }

  private toSummary(r: Row): MatchSummary {
    const durMs = num(r.duration_ms);
    return {
      id: String(r.id),
      room: String(r.room),
      startedAt: Number(r.started_at),
      endedAt: num(r.ended_at),
      durationS: durMs === null ? null : Math.round(durMs / 1000),
      platform: String(r.platform),
      players: json(r.players, []) as MatchPlayer[],
      winner: num(r.winner),
      standings: json(r.standings, []) as MatchSummary['standings'],
    };
  }

  async listMatches(limit = 100): Promise<MatchSummary[]> {
    const rows = await this.queue((db) => db.all('SELECT * FROM matches ORDER BY started_at DESC LIMIT ?', [Math.max(1, Math.min(limit, 500))]));
    return (rows ?? []).map((r) => this.toSummary(r));
  }

  async getMatch(id: string): Promise<{ match: MatchSummary; entries: EntryRow[] } | null> {
    const res = await this.queue(async (db) => ({
      m: await db.all('SELECT * FROM matches WHERE id = ?', [id]),
      e: await db.all('SELECT seq, kind, ts, round, turn, actor, source, data FROM entries WHERE match_id = ? ORDER BY seq LIMIT 20000', [id]),
    }));
    const m = res?.m[0];
    if (!m) return null;
    return {
      match: this.toSummary(m),
      entries: (res?.e ?? []).map((r) => ({
        seq: Number(r.seq),
        kind: String(r.kind),
        ts: Number(r.ts),
        round: Number(r.round),
        turn: Number(r.turn),
        actor: num(r.actor),
        source: String(r.source),
        data: json(r.data, null),
      })),
    };
  }
}

/** SQLite ไฟล์ในเครื่อง (node:sqlite ใน Node ≥ 22; โหลดตอนใช้จริงเท่านั้น) */
export async function openSqlite(file: string): Promise<Db> {
  const { DatabaseSync } = await import('node:sqlite');
  const sdb = new DatabaseSync(file);
  sdb.exec('PRAGMA journal_mode = WAL');
  return {
    async batch(stmts) {
      sdb.exec('BEGIN');
      try {
        for (const s of stmts) sdb.prepare(s.sql).run(...(s.args ?? []));
        sdb.exec('COMMIT');
      } catch (e) {
        sdb.exec('ROLLBACK');
        throw e;
      }
    },
    async all(sql, args = []) {
      return sdb.prepare(sql).all(...args) as Row[];
    },
    close: () => sdb.close(),
  };
}

type TursoVal = { type: string; value?: string | number };
const toTurso = (a: Arg): TursoVal => (a === null ? { type: 'null' } : typeof a === 'number' ? (Number.isInteger(a) ? { type: 'integer', value: String(a) } : { type: 'float', value: a }) : { type: 'text', value: a });
const fromTurso = (v: TursoVal): Arg => (v.type === 'null' ? null : v.type === 'integer' || v.type === 'float' ? Number(v.value) : String(v.value ?? ''));

/** Turso (libSQL) ผ่าน HTTP pipeline API: ไม่ต้องลง dependency. url เช่น libsql://xxx.turso.io */
export function openTurso(url: string, token: string, fetchImpl: typeof fetch = fetch): Db {
  const base = url.replace(/^libsql:\/\//, 'https://').replace(/\/+$/, '');
  const pipeline = async (stmts: Stmt[]): Promise<Row[][]> => {
    const requests = [...stmts.map((s) => ({ type: 'execute', stmt: { sql: s.sql, args: (s.args ?? []).map(toTurso) } })), { type: 'close' }];
    // ห่อด้วย transaction เมื่อมีหลายคำสั่ง
    const wrapped = stmts.length > 1 ? [{ type: 'execute', stmt: { sql: 'BEGIN' } }, ...requests.slice(0, -1), { type: 'execute', stmt: { sql: 'COMMIT' } }, requests[requests.length - 1]] : requests;
    const res = await fetchImpl(`${base}/v2/pipeline`, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ requests: wrapped }),
    });
    if (!res.ok) throw new Error(`turso http ${res.status}`);
    const body = (await res.json()) as { results: { type: string; response?: { result?: { cols: { name: string }[]; rows: TursoVal[][] } }; error?: { message: string } }[] };
    const out: Row[][] = [];
    for (const r of body.results) {
      if (r.type === 'error') throw new Error(`turso: ${r.error?.message ?? 'error'}`);
      const result = r.response?.result;
      if (result) out.push(result.rows.map((row) => Object.fromEntries(result.cols.map((c, i) => [c.name, fromTurso(row[i] as TursoVal)]))));
    }
    return out;
  };
  return {
    async batch(stmts) {
      if (stmts.length) await pipeline(stmts);
    },
    async all(sql, args = []) {
      const out = await pipeline([{ sql, args }]);
      return out[0] ?? [];
    },
  };
}

/** แค่พิมพ์ JSON ต่อบรรทัดลง stdout (ดูผ่าน log ของโฮสต์; ย้อนดูในหน้า admin ไม่ได้) */
export class StdoutGameLog implements GameLogger {
  private line(o: Record<string, unknown>): void {
    console.log(JSON.stringify({ log: 'game', ...o }));
  }
  start(m: MatchStart): void {
    this.line({ t: 'start', ...m });
  }
  record(matchId: string, entries: Entry[]): void {
    for (const e of entries) this.line({ t: 'entry', match: matchId, ...e });
  }
  end(matchId: string, m: MatchEnd): void {
    this.line({ t: 'end', match: matchId, ...m });
  }
}

export interface GameLogSetup {
  writer: GameLogger | null;
  reader: GameLogReader | null;
  /** อธิบายปลายทางไว้พิมพ์ตอนสตาร์ต */
  describe: string;
}

/**
 * เลือกปลายทางจาก env:
 *  1) TURSO_URL + TURSO_TOKEN → Turso (เก็บข้าม deploy)
 *  2) LOG_DB_FILE → SQLite ไฟล์นั้น; ไม่ตั้งแต่เป็น --dev → `.game-log.sqlite`
 *  3) ไม่งั้น (production ไม่มี DB) → stdout JSON
 * LOG_DB=off ปิดทั้งหมด
 */
export function createGameLog(env: NodeJS.ProcessEnv, dev: boolean): GameLogSetup {
  if (env.LOG_DB === 'off') return { writer: null, reader: null, describe: 'off' };
  if (env.TURSO_URL && env.TURSO_TOKEN) {
    const { TURSO_URL: url, TURSO_TOKEN: token } = env;
    const log = new DbGameLog(async () => openTurso(url, token));
    return { writer: log, reader: log, describe: 'turso' };
  }
  const file = env.LOG_DB_FILE ?? (dev ? '.game-log.sqlite' : '');
  if (file) {
    const log = new DbGameLog(() => openSqlite(file));
    return { writer: log, reader: log, describe: `sqlite:${file}` };
  }
  return { writer: new StdoutGameLog(), reader: null, describe: 'stdout' };
}
