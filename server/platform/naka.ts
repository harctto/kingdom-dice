// เชื่อม NAKALITE: ใช้ kit (naka-platform.ts) ตรวจ launch token, ขอ roster, ส่งผลครั้งเดียวต่อ match. server key อยู่ฝั่ง server เท่านั้น
import fs from 'node:fs';
import { AVATAR_COUNT } from '../../shared/constants.ts';
import { type MatchReport, type PlatformAdapter, sanitizeName, type JoinMsg } from './adapter.ts';
import { NakaPlatformError, createNakaPlatform, fileResultStore } from './naka-platform.ts';

type Platform = ReturnType<typeof createNakaPlatform>;

export class NakaAdapter implements PlatformAdapter {
  readonly platformOnly = true;

  constructor(
    private readonly platform: Platform,
    private readonly log: (m: string) => void = console.log,
  ) {}

  async identify(join: JoinMsg) {
    if (join.mode !== 'naka' || !join.token) return { error: 'Open this game from NAKALITE' };
    try {
      const { player, session } = await this.platform.identify(join.token);
      // ห้ามเกิน 4 ที่นั่ง: ถ้า roster ใหญ่กว่านี้ ผู้ดูแลตั้ง max ของเกมผิด
      const roster = session.roster.map((r, i) => ({ userId: r.userId, name: sanitizeName(r.username), avatar: i % AVATAR_COUNT }));
      return { playerId: player.userId, name: sanitizeName(player.username), match: { sessionId: session.sessionId, roster } };
    } catch (e) {
      if (e instanceof NakaPlatformError) {
        if (e.kind === 'bad_key') this.log('[naka] SERVER KEY REJECTED: check NAKA_SERVER_KEY');
        return { error: e.message };
      }
      throw e;
    }
  }

  async canPlay() {
    return true; // ที่นั่งจำกัดด้วย roster อยู่แล้ว
  }

  async saveResult() {
    return { ok: true, retry: false };
  }

  async reportMatch(r: MatchReport): Promise<void> {
    try {
      const out = await this.platform.reportResult({
        sessionId: r.sessionId,
        startedAt: r.startedAt,
        endedAt: r.endedAt,
        players: r.players.map((p) => ({ userId: p.userId, rank: p.rank })),
        mode: 'classic',
      });
      this.log(`[naka] result of ${r.sessionId}: ${out.delivered ? 'delivered' : 'queued'}`);
    } catch (e) {
      this.log(`[naka] result of ${r.sessionId} refused: ${(e as Error).message}`);
    }
  }

  /** ส่งผลที่ค้างอยู่ (เรียกตอน start และทุกนาที) */
  async flush(): Promise<void> {
    const n = await this.platform.flushPending().catch(() => 0);
    if (n > 0) this.log(`[naka] delivered ${n} pending result(s)`);
  }
}

export function createNakaAdapter(env: NodeJS.ProcessEnv = process.env): NakaAdapter {
  const apiUrl = env.NAKA_API_URL;
  const serverKey = env.NAKA_SERVER_KEY;
  if (!apiUrl || !serverKey) throw new Error('PLATFORM=naka needs NAKA_API_URL and NAKA_SERVER_KEY (server-side env only)');
  const store = fileResultStore(env.NAKA_PENDING_FILE ?? '.naka-pending.json', fs);
  const adapter = new NakaAdapter(createNakaPlatform({ apiUrl, serverKey, store }));
  void adapter.flush();
  setInterval(() => void adapter.flush(), 60_000).unref();
  return adapter;
}
