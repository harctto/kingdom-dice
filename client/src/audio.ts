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
    this.tone(415, .097, { vol: .137, to: 933, attack: .003 });
    this.pluck(1175, .052, .082, .18);
  }

  click(): void {
    this.noise(.024, { f: 1970, vol: .12, attack: .001 });
    this.tone(530, .056, { type: 'triangle', to: 308, vol: .127, attack: .001 });
  }

  /** One short wood-and-enamel impact, triggered by a single die touching down. */
  dieImpact(strength: number, side: -1 | 1): void {
    if (!this.on) return;
    const pitch = (side < 0 ? .93 : 1.08) * (.96 + Math.random() * .08);
    const gain = Math.sqrt(strength);
    // Hard edge click, a brief resonant clack and the lower body of the table.
    this.noise(.021 + .016 * strength, {
      f: 3200 * pitch, to: 1650 * pitch, q: 1.8, attack: .0007, vol: .4 * gain,
    });
    this.tone(825 * pitch, .032, {
      type: 'triangle', to: 535 * pitch, attack: .0009, vol: .155 * gain,
    });
    this.tone(225 * pitch, .04 + .045 * strength, {
      to: 125 * pitch, attack: .0014, vol: .26 * strength,
    });
  }

  // A plucked string, plus a shorter overtone for lute-like attacks.
  private pluck(hz: number, at = 0, vol = .125, length = .38): void {
    this.tone(hz, length, { type: 'triangle', vol, at, attack: .002, to: hz * .994 });
    this.tone(hz * 2.012, length * .47, { vol: vol * .43, at, attack: .002 });
    this.noise(.023, { f: hz * 3, vol: vol * .35, at });
  }

  private phrase(notes: number[], gap: number, vol = .12) {
    notes.forEach((hz, i) => this.pluck(hz, i * gap, vol, i === notes.length - 1 ? .72 : .34));
  }

  private metal(hz: number, at = 0, gain = 1): void {
    for (const [ratio, volume] of [[1, .108], [1.51, .048], [2.39, .03]] as const) {
      this.tone(hz * ratio, .46 / ratio, { at, vol: volume * gain, attack: .001 });
    }
    this.noise(.039, { f: 2600, vol: .17 * gain, at, attack: .001 });
  }

  private knock(at: number, strength: number): void {
    this.tone(164, .135, { type: 'triangle', vol: .3 * strength, to: 66, at, attack: .001 });
    this.noise(.064, { filter: 'lowpass', f: 1120, to: 320, vol: .3 * strength, at, attack: .001 });
  }

  step(landing = false): void {
    const pitch = .92 + Math.random() * .16;
    this.noise(.062, { f: 920 * pitch, to: 320, vol: .22, attack: .001 });
    this.tone(139 * pitch, .095, { type: 'triangle', vol: .175, to: 69 * pitch, attack: .002 });
    this.noise(.083, { f: 2550, q: .66, vol: .068, at: .022 });
    if (landing) {
      this.knock(.012, .52);
      this.pluck(587, .045, .071, .25);
    }
  }

  whoosh(): void {
    this.noise(.38, { f: 340, to: 3300, q: 1.9, vol: .26, attack: .11 });
    this.noise(.4, { f: 1850, to: 250, vol: .17, attack: .08, at: .14 });
  }

  coin(): void {
    this.metal(1480);
    this.metal(1990, .068, .75);
  }

  coins(): void {
    [1120, 1850, 1450, 2230, 1730].forEach((hz, i) => this.metal(hz, i * .063, .79));
    this.pluck(784, .27, .095);
  }

  buy(): void {
    this.knock(0, 1);
    this.phrase([392, 494, 587, 784], .076);
  }

  pay(): void {
    this.metal(1250, 0, .71);
    this.phrase([587, 440, 330], .087, .108);
  }

  rent(): void {
    this.knock(0, .72);
    this.pay();
    this.metal(880, .32, .68);
  }

  card(deck: 'chance' | 'chest'): void {
    this.noise(.18, { f: 3700, to: 860, attack: .042, vol: .23 });
    this.noise(.15, { f: 840, to: 2860, attack: .038, at: .102, vol: .18 });
    if (deck === 'chest') this.knock(.14, .67);
    this.phrase(deck === 'chance' ? [440, 659, 622, 880] : [392, 494, 587, 988], .097);
  }

  gate(closed: boolean): void {
    if (closed) {
      this.knock(0, 1.18);
      this.metal(237, 0, 1.05);
      this.metal(398, .052, .83);
      this.metal(672, .148, .55);
      this.tone(83, .72, { type: 'triangle', to: 62, vol: .156 });
    } else {
      this.metal(740);
      this.metal(1080, .075, .74);
      this.phrase([330, 494, 659, 988], .087);
    }
  }

  hammer(): void {
    [0, .137, .28].forEach((at, i) => {
      this.knock(at, .61 + i * .12);
      this.metal(474 + 42 * i, at, .58);
    });
  }

  rail(): void {
    this.knock(0, .3);
    this.metal(590 + Math.random() * 70, 0, .35);
  }

  steam(): void {
    this.noise(.134, { f: 1340, to: 500, attack: .018, vol: .134 });
    this.knock(0, .27);
  }

  whistle(): void {
    for (const f of [392, 523]) this.tone(f, .76, { vol: .11, attack: .088, to: f * 1.1 });
    this.noise(.47, { f: 1450, q: 3, vol: .155, attack: .09 });
  }

  gavel(): void {
    this.knock(0, 1.07);
    this.tone(336, .124, { vol: .16, type: 'triangle', to: 209 });
    this.knock(.092, .43);
  }

  clink(): void {
    this.metal(1150);
    this.metal(1650, .045, .53);
  }

  snap(): void {
    this.knock(0, .81);
    this.noise(.076, { filter: 'highpass', f: 2900, vol: .21, attack: .001 });
    this.metal(357, .025);
  }

  bell(): void {
    this.metal(659, 0, .81);
    this.metal(988, .14);
    this.tone(494, 1.03, { vol: .114, at: .14 });
  }

  chime(): void { this.phrase([659, 831, 988], .073); }

  event(id: 'festival' | 'boom' | 'drought' | 'bandits'): void {
    if (id === 'festival') {
      this.phrase([392, 494, 587, 784, 988, 784], .108);
      this.knock(0, .63);
      this.knock(.324, .56);
    } else if (id === 'boom') {
      this.coins();
      this.phrase([330, 415, 494, 659, 831], .123);
    } else if (id === 'drought') {
      this.noise(1.48, { f: 530, to: 1800, q: 3, attack: .32, vol: .19 });
      this.phrase([440, 392, 294], .184);
    } else {
      this.knock(0, 1);
      this.knock(.19, .87);
      this.knock(.45, 1);
      this.phrase([196, 185, 147, 98], .15, .155);
    }
  }

  skill(dice: string): void {
    if (dice === 'frost') [1568, 1865, 2349, 3136].forEach((hz, i) => this.metal(hz, .071 * i, .68));
    else if (dice === 'shield') { this.metal(395); this.metal(790, .13); }
    else if (dice === 'blockade') this.hammer();
    else if (dice === 'trap') this.clink();
    else if (dice === 'thief') this.phrase([740, 554, 370], .065);
    else { this.whoosh(); this.phrase([494, 740, 988], .088, .084); }
  }

  win(): void {
    this.phrase([392, 523, 659, 784, 659, 784, 1047], .138, .155);
    this.pluck(262, .814, .16, 1.3);
    this.pluck(523, .814, .13, 1.3);
    this.metal(1047, .823);
  }

  lose(): void {
    this.phrase([392, 330, 294, 247, 196], .18, .147);
    this.tone(98, 1.2, { type: 'triangle', vol: .156, at: .34, to: 73 });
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
