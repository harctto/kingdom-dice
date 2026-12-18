import { PING_MS } from '../../shared/constants.ts';
import type { ClientMsg, ServerMsg } from '../../shared/protocol.ts';

const BACKOFF_MS = [500, 1000, 2000, 4000];

export type NetStatus = 'connecting' | 'open' | 'closed';

/**
 * WS URL ข้างโฟลเดอร์ของหน้าเกม ไม่ใช่ root ของโดเมน: เกมอาจถูกเสิร์ฟใต้ subfolder
 * (เช่น https://host/games/kingdom-dice/ → wss://host/games/kingdom-dice/ws) แล้ว proxy
 * ตัด prefix ส่งต่อให้ server ที่ /ws; เสิร์ฟที่ root ได้ /ws เหมือนเดิม. query/hash (#token) ไม่ติดไป
 */
export function wsUrlFor(pageHref: string): string {
  const u = new URL('ws', pageHref);
  u.protocol = u.protocol === 'https:' ? 'wss:' : 'ws:';
  return u.href;
}

export class Net {
  latency = 0;
  status: NetStatus = 'closed';
  onMessage: (msg: ServerMsg) => void = () => {};
  onStatus: (status: NetStatus, wasReconnect: boolean) => void = () => {};

  private ws: WebSocket | null = null;
  private attempt = 0;
  private everOpen = false;
  private wantOpen = false;
  private retryTimer = 0;
  private pingTimer = 0;
  private pingAt = new Map<number, number>();
  private pingSeq = 0;

  private url(): string {
    const env = import.meta.env.VITE_WS_URL as string | undefined;
    if (env) return env;
    return wsUrlFor(location.href);
  }

  connect(): void {
    this.wantOpen = true;
    this.open();
  }

  private open(): void {
    if (this.ws) return;
    this.setStatus('connecting');
    const ws = new WebSocket(this.url());
    this.ws = ws;
    ws.addEventListener('open', () => {
      const reconnect = this.everOpen;
      this.everOpen = true;
      this.attempt = 0;
      this.setStatus('open', reconnect);
      window.clearInterval(this.pingTimer);
      this.pingTimer = window.setInterval(() => this.ping(), PING_MS);
    });
    ws.addEventListener('message', (e) => {
      let msg: ServerMsg;
      try {
        msg = JSON.parse(String(e.data)) as ServerMsg;
      } catch {
        return;
      }
      if (msg.t === 'pong') {
        const at = this.pingAt.get(msg.c);
        if (at !== undefined) this.latency = Math.round(performance.now() - at);
        this.pingAt.delete(msg.c);
        return;
      }
      this.onMessage(msg);
    });
    ws.addEventListener('close', () => {
      window.clearInterval(this.pingTimer);
      this.ws = null;
      this.setStatus('closed');
      if (!this.wantOpen) return;
      const delay = BACKOFF_MS[Math.min(this.attempt++, BACKOFF_MS.length - 1)] ?? 4000;
      this.retryTimer = window.setTimeout(() => this.open(), delay);
    });
  }

  /** ปิดเอง ไม่ reconnect */
  close(): void {
    this.wantOpen = false;
    window.clearTimeout(this.retryTimer);
    this.ws?.close();
  }

  send(msg: ClientMsg): void {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(msg));
  }

  private ping(): void {
    const c = ++this.pingSeq;
    this.pingAt.set(c, performance.now());
    if (this.pingAt.size > 5) this.pingAt.delete(this.pingAt.keys().next().value as number);
    this.send({ t: 'ping', c });
  }

  private setStatus(s: NetStatus, wasReconnect = false): void {
    this.status = s;
    this.onStatus(s, wasReconnect);
  }
}
