// เอฟเฟกต์เสียงสังเคราะห์ด้วย Web Audio API (ไม่มีไฟล์) ; เพลงพื้นหลังสุ่มเล่นจากไฟล์ใน public/assets/bgMusic
// AudioContext ต้องถูกสร้างหลังผู้ใช้กดครั้งแรก (นโยบาย autoplay ของเบราว์เซอร์) → เรียก unlock() จาก pointerdown

const KEY = 'monopoly.mute';
const MUSIC_KEY = 'monopoly.music';

function readFlag(key: string): boolean {
  try {
    return localStorage.getItem(key) === '1';
  } catch {
    return false;
  }
}

// ---------- เพลงพื้นหลัง: ไฟล์ใน client/public/assets/bgMusic (เพิ่ม/ลบไฟล์แล้วแก้รายการนี้) ----------
const BG_DIR = 'assets/bgMusic/'; // relative: เกมอาจอยู่ใต้ subfolder (/games/<id>/)
const BG_TRACKS = Array.from({ length: 10 }, (_, i) => `track${i + 1}.mp3`);
const MUSIC_GAIN_MAX = 1.4; // สไลเดอร์ 100% ; ค่าเริ่มต้น 50% = 0.7
const VOL_KEY = 'monopoly.musicVol';
function readVol(): number {
  try {
    const v = parseFloat(localStorage.getItem(VOL_KEY) ?? '');
    if (Number.isFinite(v)) return Math.min(1, Math.max(0, v));
  } catch {
    // ใช้ค่าเริ่มต้น
  }
  return 0.5;
}
const MASTER_VOL = 0.63; // ระดับเสียงรวม (0.9 เดิม ลดลง 30%)

function readMuted(): boolean {
  try {
    return localStorage.getItem(KEY) === '1';
  } catch {
    return false;
  }
}

interface ToneOpts {
  type?: OscillatorType;
  vol?: number;
  at?: number;
  to?: number;
  attack?: number;
}
interface NoiseOpts {
  filter?: BiquadFilterType;
  f?: number;
  to?: number;
  q?: number;
  vol?: number;
  at?: number;
  attack?: number;
}

class Sfx {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private fx!: GainNode;
  private noiseBuf: AudioBuffer | null = null;
  private listeners = new Set<() => void>();
  muted = readMuted();
  musicMuted = readFlag(MUSIC_KEY);
  musicVol = readVol(); // 0..1 (เริ่มต้น 0.5)
  private mus!: GainNode;
  private musicWanted = false;
  private bgEl: HTMLAudioElement | null = null;
  private bgQueue: string[] = [];
  private bgLast = '';
  private bgFails = 0;

  // ---------- lifecycle ----------
  /** เรียกจาก gesture ของผู้ใช้ (ครั้งแรกสร้าง context, ครั้งต่อไป resume) */
  unlock(): void {
    if (!this.ctx) {
      try {
        const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        this.ctx = new Ctx();
      } catch {
        return;
      }
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : MASTER_VOL;
      this.master.connect(this.ctx.destination);
      this.fx = this.ctx.createGain();
      this.fx.gain.value = 0.8;
      this.fx.connect(this.master);
      this.mus = this.ctx.createGain();
      this.mus.gain.value = this.musicMuted ? 0 : this.musicVol * MUSIC_GAIN_MAX;
      this.mus.connect(this.master);
      document.addEventListener('visibilitychange', () => {
        if (!this.ctx) return;
        if (document.hidden) void this.ctx.suspend();
        else void this.ctx.resume();
      });
    }
    if (this.ctx.state === 'suspended' && !document.hidden) void this.ctx.resume();
    if (this.musicWanted) this.playMusic();
  }

  setMuted(m: boolean): void {
    this.muted = m;
    try {
      localStorage.setItem(KEY, m ? '1' : '0');
    } catch {
      // ไม่จำค่าก็ใช้งานต่อได้
    }
    if (this.ctx) this.master.gain.setTargetAtTime(m ? 0 : MASTER_VOL, this.ctx.currentTime, 0.05);
    this.syncMusic();
    for (const cb of [...this.listeners]) cb();
  }
  setMusicMuted(m: boolean): void {
    this.musicMuted = m;
    try {
      localStorage.setItem(MUSIC_KEY, m ? '1' : '0');
    } catch {
      // ไม่จำค่าก็ใช้งานต่อได้
    }
    if (this.ctx) this.mus.gain.setTargetAtTime(m ? 0 : this.musicVol * MUSIC_GAIN_MAX, this.ctx.currentTime, 0.2);
    this.syncMusic();
    for (const cb of [...this.listeners]) cb();
  }
  /** ระดับเสียงเพลง 0..1 (ลาก 0 = เงียบ, ลากขึ้นจะเปิดเพลงที่ปิดอยู่ให้) */
  setMusicVol(v: number): void {
    this.musicVol = Math.min(1, Math.max(0, v));
    try {
      localStorage.setItem(VOL_KEY, String(this.musicVol));
    } catch {
      // ไม่จำค่าก็ใช้งานต่อได้
    }
    if (this.musicVol > 0 && this.musicMuted) this.setMusicMuted(false);
    else if (this.ctx && !this.musicMuted) this.mus.gain.setTargetAtTime(this.musicVol * MUSIC_GAIN_MAX, this.ctx.currentTime, 0.05);
    for (const cb of [...this.listeners]) cb();
  }
  toggleMusic(): void {
    this.unlock();
    this.setMusicMuted(!this.musicMuted);
  }
  toggle(): void {
    this.unlock();
    this.setMuted(!this.muted);
  }
  onChange(cb: () => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  // ---------- primitives ----------
  private get on(): boolean {
    return !!this.ctx && !this.muted && this.ctx.state === 'running';
  }

  private tone(freq: number, dur: number, o: ToneOpts = {}): void {
    if (!this.on) return;
    const c = this.ctx!;
    const t = c.currentTime + (o.at ?? 0);
    const osc = c.createOscillator();
    const g = c.createGain();
    osc.type = o.type ?? 'sine';
    osc.frequency.setValueAtTime(freq, t);
    if (o.to) osc.frequency.exponentialRampToValueAtTime(o.to, t + dur);
    const v = o.vol ?? 0.3;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(v, t + (o.attack ?? 0.005));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g).connect(this.fx);
    osc.start(t);
    osc.stop(t + dur + 0.05);
  }

  private noiseBuffer(): AudioBuffer {
    if (!this.noiseBuf) {
      const c = this.ctx!;
      const b = c.createBuffer(1, c.sampleRate * 2, c.sampleRate);
      const d = b.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      this.noiseBuf = b;
    }
    return this.noiseBuf;
  }

  private noise(dur: number, o: NoiseOpts = {}, dest?: AudioNode): void {
    if (!this.on) return;
    const c = this.ctx!;
    const t = c.currentTime + (o.at ?? 0);
    const src = c.createBufferSource();
    src.buffer = this.noiseBuffer();
    const f = c.createBiquadFilter();
    f.type = o.filter ?? 'bandpass';
    f.frequency.setValueAtTime(o.f ?? 1000, t);
    if (o.to) f.frequency.exponentialRampToValueAtTime(o.to, t + dur);
    f.Q.value = o.q ?? 1;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(o.vol ?? 0.3, t + (o.attack ?? 0.004));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(dest ?? this.fx);
    src.start(t, Math.random());
    src.stop(t + dur + 0.05);
  }

  // ---------- sound effects ----------
  /** อีโมจิเด้งขึ้น */
  pop(): void {
    this.tone(520, 0.08, { type: 'sine', vol: 0.14 });
    this.tone(880, 0.1, { type: 'sine', vol: 0.1, at: 0.05 });
  }

  click(): void {
    this.tone(720, 0.05, { type: 'triangle', vol: 0.12 });
    this.tone(480, 0.07, { type: 'triangle', vol: 0.08, at: 0.012 });
  }

  /** เต๋าหมุนกระทบพื้นไม้: คลิกถี่แล้วห่างขึ้น + ตุบสุดท้าย */
  dice(): void {
    let t = 0;
    for (let i = 0; i < 14; i++) {
      this.noise(0.035, { filter: 'bandpass', f: 1400 + Math.random() * 1800, q: 4, vol: 0.28 * (1 - i / 18), at: t });
      this.tone(160 + Math.random() * 90, 0.05, { type: 'triangle', vol: 0.1 * (1 - i / 18), at: t });
      t += 0.04 + i * 0.012 + Math.random() * 0.03;
    }
    this.tone(95, 0.12, { vol: 0.3, at: t });
  }

  step(): void {
    const p = 0.85 + Math.random() * 0.3;
    this.tone(95 * p, 0.1, { vol: 0.28, to: 55 * p });
    this.noise(0.06, { filter: 'lowpass', f: 600, vol: 0.14 });
  }

  whoosh(): void {
    this.noise(0.5, { filter: 'bandpass', f: 400, to: 2400, q: 0.8, vol: 0.2, attack: 0.15 });
  }

  coin(): void {
    this.tone(1318, 0.22, { type: 'sine', vol: 0.18 });
    this.tone(1760, 0.3, { type: 'sine', vol: 0.15, at: 0.07 });
    this.tone(3520, 0.12, { type: 'sine', vol: 0.04, at: 0.07 });
  }

  coins(): void {
    [0, 0.08, 0.17, 0.27].forEach((d, i) => this.tone(1175 * 1.12 ** i, 0.2, { vol: 0.15, at: d }));
    this.tone(2349, 0.35, { vol: 0.12, at: 0.34 });
  }

  buy(): void {
    this.tone(120, 0.14, { vol: 0.35, to: 70 }); // ตราประทับกระแทก
    this.noise(0.08, { filter: 'lowpass', f: 900, vol: 0.2 });
    this.coin();
  }

  pay(): void {
    this.tone(660, 0.14, { type: 'triangle', vol: 0.16 });
    this.tone(440, 0.22, { type: 'triangle', vol: 0.16, at: 0.1 });
  }

  rent(): void {
    this.tone(130, 0.18, { vol: 0.3, to: 80 });
    this.pay();
  }

  card(): void {
    this.noise(0.22, { filter: 'bandpass', f: 1800, to: 5200, q: 1.2, vol: 0.18, attack: 0.05 });
    [784, 988, 1175].forEach((f, i) => this.tone(f, 0.45, { vol: 0.1, at: 0.12 + i * 0.07 }));
  }

  jail(): void {
    [180, 262, 412, 551].forEach((f, i) => this.tone(f, 0.9, { type: 'square', vol: 0.07 / (1 + i * 0.3) }));
    this.noise(0.4, { filter: 'highpass', f: 2500, vol: 0.12 });
  }

  hammer(): void {
    for (let i = 0; i < 3; i++) {
      this.tone(210, 0.08, { type: 'triangle', vol: 0.3, at: i * 0.16, to: 120 });
      this.noise(0.05, { filter: 'bandpass', f: 1500, vol: 0.18, at: i * 0.16 });
    }
  }

  gavel(): void {
    this.tone(150, 0.12, { type: 'triangle', vol: 0.38, to: 90 });
    this.noise(0.06, { filter: 'bandpass', f: 2200, vol: 0.2 });
  }

  clink(): void {
    this.tone(2400, 0.25, { vol: 0.1 });
    this.tone(3100, 0.2, { vol: 0.07, at: 0.04 });
  }

  /** ระฆังเตือนถึงตาเรา */
  bell(): void {
    this.tone(880, 1.1, { vol: 0.2 });
    this.tone(1760, 0.8, { vol: 0.07 });
    this.tone(2637, 0.5, { vol: 0.04 });
  }

  chime(): void {
    [988, 1319].forEach((f, i) => this.tone(f, 0.5, { vol: 0.13, at: i * 0.09 }));
  }

  win(): void {
    [523, 659, 784, 1047].forEach((f, i) => this.tone(f, 0.55, { type: 'triangle', vol: 0.2, at: i * 0.16 }));
    this.tone(1047, 1.3, { type: 'triangle', vol: 0.2, at: 0.66 });
    this.tone(784, 1.3, { type: 'triangle', vol: 0.12, at: 0.66 });
  }

  lose(): void {
    [392, 330, 262].forEach((f, i) => this.tone(f, 0.6, { type: 'sawtooth', vol: 0.09, at: i * 0.22, to: f * 0.96 }));
  }

  // ---------- background music (สุ่มเล่นไปเรื่อย ๆ ไม่ซ้ำเพลงเดิมติดกัน) ----------
  startMusic(): void {
    this.musicWanted = true;
    this.playMusic();
  }

  stopMusic(): void {
    this.musicWanted = false;
    this.bgEl?.pause();
  }

  private playMusic(): void {
    const c = this.ctx;
    if (!c || !this.musicWanted) return;
    if (!this.bgEl) {
      const el = new Audio();
      el.preload = 'none';
      el.addEventListener('ended', () => this.nextTrack());
      el.addEventListener('playing', () => (this.bgFails = 0));
      el.addEventListener('error', () => {
        // ไฟล์โหลดไม่ได้: ข้ามไปเพลงอื่น แต่หยุดเมื่อพังครบทุกไฟล์
        if (++this.bgFails < BG_TRACKS.length) this.nextTrack();
      });
      this.bgEl = el;
      c.createMediaElementSource(el).connect(this.mus);
    }
    if (!this.bgEl.src) this.nextTrack();
    else this.syncMusic();
  }

  private nextTrack(): void {
    const el = this.bgEl;
    if (!el) return;
    if (!this.bgQueue.length) {
      const q = [...BG_TRACKS];
      for (let i = q.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [q[i], q[j]] = [q[j]!, q[i]!];
      }
      if (q.length > 1 && q[0] === this.bgLast) q.push(q.shift()!); // ไม่ซ้ำเพลงเมื่อต่อรอบใหม่
      this.bgQueue = q;
    }
    const name = this.bgQueue.shift()!;
    this.bgLast = name;
    el.src = BG_DIR + encodeURIComponent(name);
    this.syncMusic();
  }

  /** เล่น/หยุดไฟล์ตามสถานะปิดเสียง (หยุดจริงเพื่อไม่ให้โหลดไฟล์ใหญ่ต่อเปล่า ๆ) */
  private syncMusic(): void {
    const el = this.bgEl;
    if (!el || !el.src) return;
    if (this.muted || this.musicMuted || !this.musicWanted) {
      window.setTimeout(() => {
        if (this.muted || this.musicMuted || !this.musicWanted) el.pause(); // รอให้ gain เฟดลงก่อน
      }, 350);
    } else if (el.paused) {
      void el.play().catch(() => {});
    }
  }
}

export const sfx = new Sfx();

if (import.meta.env.DEV) (window as unknown as { __sfx?: Sfx }).__sfx = sfx; // ตัวช่วยดีบัก (dev เท่านั้น)
