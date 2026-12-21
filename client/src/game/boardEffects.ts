import * as THREE from 'three';
import type { EventId, GameEvent } from '../../../shared/types.ts';
import { groupSquares } from '../../../shared/board.ts';
import { seatStyle, tilePlace, TILE_H } from './layout.ts';

const GOLD = '#ffd263', ICE = '#89eaff', RUBY = '#ff665b', MINT = '#85ffd1';
export const EVENT_COLOR: Record<EventId, string> = {
  festival: '#ffba40', boom: '#55e69e', drought: '#db8740', bandits: '#e44952',
};
const TAU = Math.PI * 2;
const clamp = (k: number) => Math.max(0, Math.min(1, k));
const centre = (sq: number) => {
  const p = tilePlace(sq);
  return new THREE.Vector3(p.x, TILE_H, p.z);
};
const basic = (color: string) => new THREE.MeshBasicMaterial({ color, toneMapped: false });
const alloy = (color: string) => new THREE.MeshStandardMaterial({ color, metalness: .38, roughness: .36 });

type Point = THREE.Vector3;
type Frame = (k: number) => void;
type Shape = 'spark' | 'coin' | 'dust' | 'paper' | 'ice' | 'stone';

// Effects live on the scene clock. Nothing here sends actions or delays the game queue.
export class BoardEffects {
  private readonly jobs = new Set<{ start: number; ms: number; frame: Frame; remove: () => void }>();
  private readonly cells = new Map<number, THREE.Group>();
  private readonly shapes = {
    spark: new THREE.OctahedronGeometry(1),
    coin: new THREE.CylinderGeometry(1, 1, .28, 12),
    dust: new THREE.IcosahedronGeometry(1),
    paper: new THREE.BoxGeometry(.9, .18, 1.75),
    ice: new THREE.OctahedronGeometry(1),
    stone: new THREE.DodecahedronGeometry(1),
  };
  private readonly iron = alloy('#39415b');
  private readonly gold = alloy('#ffc34e');
  private readonly white = basic('#ffffff');
  private readonly lit = alloy('#ffffff');
  private readonly circle = new THREE.RingGeometry(.925, 1, 48).rotateX(-Math.PI / 2);
  private readonly sweep = new THREE.RingGeometry(.98, 1, 96).rotateX(-Math.PI / 2);
  private readonly hoop = new THREE.TorusGeometry(.66, .052, 6, 16).rotateX(-Math.PI / 2);
  private readonly bar = new THREE.CylinderGeometry(.038, .044, 1.58, 8);
  private readonly reduced = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  private readonly scratch = new THREE.Object3D();

  constructor(private scene: THREE.Scene) {}

  private run(ms: number, frame: Frame, remove = () => {}) {
    this.jobs.add({ start: performance.now(), ms, frame, remove });
    frame(0);
  }

  update(now: number) {
    for (const job of this.jobs) {
      const k = clamp((now - job.start) / job.ms);
      job.frame(k);
      if (k === 1) {
        this.jobs.delete(job);
        job.remove();
      }
    }
  }

  dispose() {
    for (const job of this.jobs) job.remove();
    this.jobs.clear();
    for (const cell of this.cells.values()) cell.removeFromParent();
    this.cells.clear();
    for (const resource of [...Object.values(this.shapes), this.circle, this.sweep, this.hoop, this.bar,
      this.iron, this.gold, this.white, this.lit]) resource.dispose();
  }

  private batch(shape: Shape, count: number, colors: string[], ms: number,
    move: (obj: THREE.Object3D, index: number, progress: number) => void) {
    if (this.reduced) return;
    const material = shape === 'coin' || shape === 'stone' ? this.lit : this.white;
    const mesh = new THREE.InstancedMesh(this.shapes[shape], material, count);
    mesh.frustumCulled = false;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < count; i++) mesh.setColorAt(i, new THREE.Color(colors[i % colors.length]));
    this.scene.add(mesh);
    this.run(ms, k => {
      const o = this.scratch;
      for (let i = 0; i < count; i++) {
        move(o, i, k);
        o.updateMatrix();
        mesh.setMatrixAt(i, o.matrix);
      }
      mesh.instanceMatrix.needsUpdate = true;
    }, () => { mesh.removeFromParent(); mesh.dispose(); });
  }

  pulse(point: Point, color: string, radius = 1.3, ms = 520) {
    const mat = basic(color);
    mat.transparent = true;
    mat.depthWrite = false;
    const ripple = new THREE.Mesh(radius > 3 ? this.sweep : this.circle, mat);
    ripple.position.copy(point);
    ripple.position.y += .092;
    ripple.renderOrder = 5;
    this.scene.add(ripple);
    this.run(ms, k => {
      ripple.scale.setScalar(radius * (this.reduced ? .85 : .2 + .8 * (1 - (1 - k) ** 2)));
      mat.opacity = .93 * (1 - k * k);
    }, () => { ripple.removeFromParent(); mat.dispose(); });
  }

  burst(point: Point, shape: Shape, color: string, power = 1) {
    const start = point.clone(), spin = Math.random() * TAU;
    const dust = shape === 'dust', sparks = shape === 'spark', ice = shape === 'ice';
    const count = dust ? 6 : power < .6 ? 7 : 19;
    const palette = [color, color, dust ? '#f5e6c7' : shape === 'stone' ? '#716372' : '#fff1ac'];
    this.batch(shape, count, palette, dust ? 335 : 490 + power * 280, (o, i, k) => {
      const a = spin + i * 2.4;
      const spread = power * (.33 + (i % 5) * .24);
      const r = .25 + spread * (1 - (1 - k) ** 2);
      const lift = dust ? k * .47 : ice ? k * 1.9 : 4 * k * (1 - k) * (1 + .3 * (i % 4));
      o.position.set(start.x + r * Math.cos(a), start.y + .08 + power * lift, start.z + r * Math.sin(a));
      const s = (dust ? .21 : sparks ? .065 : .127) * Math.sqrt(power) * (1 - k ** 3);
      o.scale.set(s, s * (ice ? 3.7 : sparks ? 2.35 : 1), s);
      o.rotation.set(ice ? .32 * Math.cos(a) : a + k * 8, a + k * 4, ice ? .32 * Math.sin(a) : k * 4);
    });
  }

  private transfer(from: Point, to: Point, color: string) {
    const a = from.clone(), b = to.clone();
    const height = Math.min(5, 1.35 + a.distanceTo(b) * .21);
    this.batch('coin', 7, [color, GOLD], 670, (o, i, k) => {
      const u = clamp((k - i * .044) / .736);
      o.position.lerpVectors(a, b, u);
      o.position.y += .66 + 4 * u * (1 - u) * height;
      o.rotation.set(1 + u * 12, i + 9 * u, u);
      o.scale.setScalar(.167 * Math.sin(Math.PI * u) ** .35);
    });
  }

  step(at: Point, color: string, last: boolean) {
    this.burst(at, 'dust', '#d5ad73', .62);
    if (last) {
      this.pulse(at, color, 1.13, 415);
      this.burst(at, 'spark', color, .52);
    }
  }

  // Four separate cells fit the four corner slots. Anchoring to the board keeps
  // a raised gate behind the released piece even if it walks away immediately.
  prison(id: number, at: Point, locked: boolean, animate: boolean, sound: () => void) {
    const old = this.cells.get(id);
    if (old && !locked) {
      this.cells.delete(id);
      if (!animate) return void old.removeFromParent();
      sound();
      this.burst(old.position, 'spark', MINT);
      this.pulse(old.position, MINT);
      this.run(410, k => {
        old.position.y = TILE_H + k * k * 2.3;
        old.scale.setScalar(1 - k ** 3);
      }, () => old.removeFromParent());
    }
    if (!locked || old) return;
    const cell = new THREE.Group();
    cell.name = 'Dungeon-' + id;
    const part = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number) => {
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(x, y, z);
      cell.add(mesh);
      return mesh;
    };
    for (const y of [.12, 1.57]) part(this.hoop, this.iron, 0, y, 0);
    for (let i = 0; i < 10; i++) {
      const a = (i + .5) * TAU / 10, x = Math.cos(a) * .65, z = Math.sin(a) * .65;
      part(this.bar, this.iron, x, .84, z);
      part(this.shapes.spark, this.gold, x, 1.65, z).scale.set(.078, .15, .078);
    }
    const lock = part(this.shapes.paper, this.gold, 0, .75, .687);
    lock.scale.set(.35, .67, .21);
    lock.rotation.x = Math.PI / 2;
    part(this.shapes.spark, this.iron, 0, .762, .757).scale.set(.057, .109, .038);
    cell.position.copy(at);
    this.cells.set(id, cell);
    this.scene.add(cell);
    if (!animate) return;
    let struck = false;
    this.run(540, k => {
      if (this.cells.get(id) !== cell) return;
      const u = clamp(k / .68);
      cell.position.y = TILE_H + (this.reduced ? 0 : 3.6 * (1 - u*u) + .125 * Math.sin(clamp((k-.68) / .32) * Math.PI));
      if ((this.reduced || u === 1) && !struck) {
        struck = true;
        sound();
        this.pulse(cell.position, RUBY, 1.6);
        this.burst(cell.position, 'spark', '#ff922c');
      }
    });
  }

  private weather(id: EventId) {
    const party = id === 'festival', boom = id === 'boom', danger = id === 'bandits';
    const color = EVENT_COLOR[id];
    const colors = party ? [GOLD, RUBY, ICE, MINT, '#cf9fff'] : boom ? [GOLD, '#ffb32e'] :
      danger ? ['#ff662b', '#732235', RUBY] : ['#bc6627', '#d5a242', '#ede093'];
    const origin = new THREE.Vector3(0, .124, 0);
    this.pulse(origin, color, 8.86, 1130);
    this.pulse(origin, GOLD, 8.25, 1180);
    this.batch('spark', 32, [color, GOLD], 1130, (o, i, k) => {
      const a = TAU * i / 32 + k * .28;
      const r = 8.86 * (.2 + .8 * (1 - (1 - k) ** 2));
      o.position.set(r * Math.sin(a), .23, r * Math.cos(a));
      o.rotation.set(Math.PI / 2, 0, -a);
      const s = Math.sin(Math.PI * k) * (i % 4 ? .073 : .14);
      o.scale.set(s, 2.2 * s, s);
    });
    this.batch(boom ? 'coin' : danger ? 'spark' : 'paper', 138, colors, 2250, (o, i, k) => {
      const u = clamp((k - (i % 11) * .016) / .84);
      const a = i * 2.4 + u * (party ? .4 : .94), r = 3 + (i % 19) * .54;
      const y = party ? (1 - u) * (6 + i % 4) : danger ? 5 * u : boom ? 18 * u * (1-u) : .65 + .56 * Math.sin(i + 9*u);
      o.position.set(r*Math.cos(a), .32 + y, r*Math.sin(a));
      o.rotation.set(i + u*10, u*6 + i, a + u*7);
      o.scale.setScalar((boom ? .176 : .127) * Math.sin(u*Math.PI) ** .55);
    });
  }


  cue(e: GameEvent, player: (id: number) => Point) {
    const accent = (p: Point, color: string, shape: Shape = 'spark', power = 1) => {
      this.pulse(p, color, 1.45 * power);
      this.burst(p, shape, color, power);
    };
    switch (e.t) {
      case 'turn': accent(player(e.player), seatStyle(e.player).css, 'spark', .8); break;
      case 'roundEvent':
        this.weather(e.id);
        if (e.group) for (const sq of groupSquares(e.group)) this.pulse(centre(sq), EVENT_COLOR[e.id], 1.15, 1160);
        break;
      case 'roundEventEnd': this.pulse(new THREE.Vector3(0, .124, 0), EVENT_COLOR[e.id], 4, 725); break;
      case 'passGo': accent(centre(0), GOLD, 'coin', 1.32); break;
      case 'buy': accent(centre(e.square), seatStyle(e.player).css, 'spark', 1.16); break;
      case 'pay':
        this.pulse(player(e.from), RUBY);
        if (e.to !== null) this.transfer(player(e.from), player(e.to), GOLD);
        else this.burst(player(e.from), 'coin', GOLD, .7);
        break;
      case 'card': accent(player(e.player), e.deck === 'chance' ? '#de95ff' : GOLD, 'paper'); break;
      case 'build': accent(centre(e.square), GOLD, 'stone', e.level === 5 ? 1.35 : .87); break;
      case 'sellHouse': accent(centre(e.square), MINT, 'coin', .81); break;
      case 'mortgage': accent(centre(e.square), '#95699b', 'stone', .73); break;
      case 'unmortgage': accent(centre(e.square), MINT); break;
      case 'auctionStart': accent(centre(e.square), GOLD, 'spark', 1.25); break;
      case 'bid': this.pulse(player(e.player), GOLD, 1); break;
      case 'pass': this.pulse(player(e.player), '#939aa8', .82); break;
      case 'auctionEnd': accent(centre(e.square), e.winner === null ? '#98959c' : GOLD, e.winner === null ? 'dust' : 'coin'); break;
      case 'debt': accent(player(e.player), RUBY, 'spark', .74); break;
      case 'tradeProposed': this.pulse(player(e.to), GOLD); break;
      case 'tradeDone':
        this.transfer(player(e.from), player(e.to), GOLD);
        this.transfer(player(e.to), player(e.from), MINT);
        break;
      case 'tradeEnded': this.pulse(player(e.from), '#b98d85'); break;
      case 'bankrupt': accent(player(e.player), '#6c5970', 'stone', 1.43); break;
      case 'skill': {
        const cold = e.dice === 'frost', guard = e.dice === 'shield';
        const color = cold ? ICE : guard ? '#598fff' : e.dice === 'thief' ? '#d68fff' : GOLD;
        const where = e.target === undefined ? player(e.player)
          : e.dice === 'trap' || e.dice === 'blockade' ? centre(e.target)
          : cold || e.dice === 'thief' || e.dice === 'swap' ? player(e.target) : player(e.player);
        accent(where, color, cold ? 'ice' : 'spark', 1.25);
        if (guard) this.pulse(where, ICE, 1.86, 810);
        break;
      }
      case 'perk': accent(player(e.player), MINT, 'coin', .75); break;
      case 'swap': for (const id of [e.a, e.b]) accent(player(id), MINT); break;
      case 'skip': accent(player(e.player), ICE, 'ice'); break;
      case 'gameOver':
        if (e.winner !== null) {
          this.weather('festival');
          accent(player(e.winner), GOLD, 'coin', 1.75);
        }
        break;
    }
  }
}
