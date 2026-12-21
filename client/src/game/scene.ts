import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { SQUARES, groupSquares } from '../../../shared/board.ts';
import type { DiceId, Group, GameState, GameEvent } from '../../../shared/types.ts';
import { animationClips, characterModel, fit, realmModel, shadowed } from './assets.ts';
import { camFollow } from './camSetting.ts';
import { BoardEffects } from './boardEffects.ts';
import { diePlayback, dieThrow } from './diceMotion.ts';
import { buildDie, loadDie } from './diceModels.ts';
import { buildStation } from './stations.ts';
import { blockadeBadge, buildBarrier, buildTrapModel, disposeTree, pickMat } from './squareMarks.ts';
import { HALF, SC, SIDE_D, TILE_H, seatStyle, tilePlace } from './layout.ts';
import { buildDecor, grassMaterial } from './decor.ts';
import { courtInlay, groundShade, tokenBase } from './finishes.ts';
import { paintTile, resetTileSizes } from './tileTexture.ts';

const CHAR_HEIGHT = 1.4 * SC;
const DIE_SIZE = .72 * SC;
const COURT_Y = .124;
const DIE_REST_Y = COURT_Y + .52 * DIE_SIZE;
const WALK_MS = 300; // เวลาเดินต่อหนึ่งช่อง

interface Piece {
  id: number;
  slot: number;
  root: THREE.Group;
  mixer: THREE.AnimationMixer;
  actions: Map<string, THREE.AnimationAction>;
  current: string;
  square: number;
}

interface Tween {
  t0: number;
  dur: number;
  fn: (k: number) => void;
  done: () => void;
}

const ownerTextures = new Map<string, THREE.CanvasTexture>();
/** พื้นเคลือบสีเจ้าของ + กรอบสองชั้น (ใช้ซ้ำต่อสี) */
function ownerTexture(css: string): THREE.CanvasTexture {
  let t = ownerTextures.get(css);
  if (t) return t;
  const c = document.createElement('canvas');
  c.width = 320;
  c.height = 512;
  const x = c.getContext('2d')!;
  x.fillStyle = css;
  x.globalAlpha = 0.24;
  x.fillRect(0, 0, 320, 512);
  x.globalAlpha = 1;
  x.strokeStyle = css;
  x.lineWidth = 32;
  x.strokeRect(16, 16, 288, 480);
  x.strokeStyle = 'rgba(255,255,255,0.85)';
  x.lineWidth = 6;
  x.strokeRect(38, 38, 244, 436);
  t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 16;
  ownerTextures.set(css, t);
  return t;
}

/** กรอบทองเรืองแสงรอบช่องที่เจ้าของครบสีแล้ว (ค่าเช่า ×2) */
let monoTex: THREE.CanvasTexture | null = null;
function monoTexture(): THREE.CanvasTexture {
  if (monoTex) return monoTex;
  const c = document.createElement('canvas');
  c.width = 160;
  c.height = 256;
  const x = c.getContext('2d')!;
  x.shadowColor = '#ffd75a';
  x.shadowBlur = 30;
  x.strokeStyle = '#ffe9a2';
  x.lineWidth = 20;
  x.strokeRect(10, 10, 140, 236);
  x.shadowBlur = 0;
  x.strokeStyle = '#fff8dc';
  x.lineWidth = 3;
  x.strokeRect(10, 10, 140, 236);
  monoTex = new THREE.CanvasTexture(c);
  monoTex.colorSpace = THREE.SRGBColorSpace;
  return monoTex;
}

/** ป้าย ×2 เหรียญทองลอยเหนือช่อง */
let badgeTex: THREE.CanvasTexture | null = null;
function badgeTexture(): THREE.CanvasTexture {
  if (badgeTex) return badgeTex;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const x = c.getContext('2d')!;
  const g = x.createRadialGradient(64, 56, 8, 64, 64, 60);
  g.addColorStop(0, '#fff3b0');
  g.addColorStop(1, '#d9962b');
  x.fillStyle = g;
  x.beginPath();
  x.arc(64, 64, 58, 0, Math.PI * 2);
  x.fill();
  x.lineWidth = 7;
  x.strokeStyle = '#7a4a10';
  x.stroke();
  x.font = '900 60px Georgia, serif';
  x.textAlign = 'center';
  x.textBaseline = 'middle';
  x.lineWidth = 8;
  x.strokeStyle = '#fff6c8';
  x.strokeText('×2', 64, 68);
  x.fillStyle = '#5a2e06';
  x.fillText('×2', 64, 68);
  badgeTex = new THREE.CanvasTexture(c);
  badgeTex.colorSpace = THREE.SRGBColorSpace;
  return badgeTex;
}

const ease = (k: number) => (k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2);

/** ฉาก 3D ทั้งหมด: บอร์ด, ฉากหลังยุคกลาง, ตัวหมาก, เต๋า, บ้าน/ธง */
export class GameScene {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  private readonly fx = new BoardEffects(this.scene);
  readonly camera: THREE.PerspectiveCamera;
  readonly controls: OrbitControls;
  onTileClick: (square: number) => void = () => {};
  onTileHover: (square: number | null, x: number, y: number) => void = () => {};
  onStep: (landing: boolean) => void = () => {};
  onGate: (closed: boolean) => void = () => {};
  onSnap: () => void = () => {};
  onSteam: () => void = () => {};
  onDieImpact: (strength: number, side: -1 | 1) => void = () => {};
  onJump: () => void = () => {};
  /** ราง 1 ท่อนหล่นถึงพื้น / รถไฟหล่นลงมา / รถไฟออกวิ่ง (ไว้ใส่เสียง) */
  onRailPlace: () => void = () => {};
  onTrainArrive: () => void = () => {};
  onTrainGo: () => void = () => {};
  /** ชุดสีใครบางคนครบ (ค่าเช่า ×2) เมื่อ sync แบบมีแอนิเมชัน */
  onMonopoly: (group: Group, owner: number) => void = () => {};

  private tilePlanes: THREE.Mesh[] = [];
  private tileGroups: THREE.Group[] = [];
  private overlays: THREE.Mesh[] = [];
  private flags = new Map<number, THREE.Object3D>();
  private marks = new Map<number, THREE.Group>();
  private houses = new Map<number, THREE.Object3D[]>();
  private pieces = new Map<number, Piece>();
  private dice: THREE.Object3D[] = [];
  private tweens = new Set<Tween>();
  private amounts = new Map<HTMLElement, THREE.Vector3>();
  private projection = new THREE.Vector3();
  private clips = new Map<string, THREE.AnimationClip>();
  private raf = 0;
  private last = performance.now();
  private disposed = false;
  private userMoved = false;
  private following: { piece: Piece; offset: THREE.Vector3 } | null = null;
  private marker: THREE.Group | null = null;
  private meId = -1;
  private turnMark: THREE.Group | null = null;
  private activity: { sq: number; mesh: THREE.Mesh; mat: THREE.ShaderMaterial } | null = null;
  /** เครื่องหมายบนช่อง: ปิดด่าน (ทุกคนเห็น), กับดักของเรา, ไฮไลต์ช่องที่แตะเลือกได้ */
  private blockMark: { sq: number; obj: THREE.Group } | null = null;
  private trapMark: { sq: number; obj: THREE.Group } | null = null;
  private pickMarks: { key: string; objs: THREE.Mesh[] } = { key: '', objs: [] };
  private monos = new Map<number, { frame: THREE.Mesh; badge: THREE.Sprite }>();
  private monoOwners = new Map<Group, number>();
  private focused: number | null = null;
  private preFocus: { pos: THREE.Vector3; target: THREE.Vector3 } | null = null;
  private preZoom: { pos: THREE.Vector3; target: THREE.Vector3 } | null = null;
  private ro: ResizeObserver;

  constructor(private host: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'high-performance' });
    // จอความละเอียดปกติบนเดสก์ท็อปเรนเดอร์เกินเล็กน้อย (supersample) ให้ขอบคม; มือถือใช้ค่าจอจริง
    this.renderer.setPixelRatio(Math.min(Math.max(window.devicePixelRatio, window.innerWidth >= 900 ? 1.5 : 1), 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1;
    host.prepend(this.renderer.domElement);
    this.renderer.domElement.className = 'game-canvas';

    this.camera = new THREE.PerspectiveCamera(42, 1, 0.1, 400);
    this.camera.position.set(0, 20, 17);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.target.set(0, 0, 0);
    this.controls.enableDamping = true;
    this.controls.maxPolarAngle = Math.PI * 0.44;
    this.controls.minDistance = 10 * SC;
    this.controls.maxDistance = 70 * SC;
    this.controls.enablePan = false;
    this.controls.addEventListener('start', () => (this.userMoved = true));

    this.scene.background = new THREE.Color('#bfe0f0');
    this.buildLights();
    this.buildPostFx();
    this.buildPollen();

    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(host);
    this.resize();

    this.renderer.domElement.addEventListener('pointerup', (e) => this.pick(e));
    let lastHover = 0;
    this.renderer.domElement.addEventListener('pointermove', (e) => {
      if (e.buttons) return this.onTileHover(null, 0, 0);
      const now = performance.now();
      if (now - lastHover < 60) return;
      lastHover = now;
      const r = this.renderer.domElement.getBoundingClientRect();
      const ray = new THREE.Raycaster();
      ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), this.camera);
      const hit = ray.intersectObjects(this.tilePlanes, false)[0];
      this.onTileHover(hit ? (hit.object.userData.square as number) : null, e.clientX, e.clientY);
    });
    this.renderer.domElement.addEventListener('pointerleave', () => this.onTileHover(null, 0, 0));
    if (import.meta.env.DEV) (window as unknown as { __scene?: GameScene }).__scene = this; // ตัวช่วยดีบัก (dev เท่านั้น)
  }

  // ---------- setup ----------
  async init(playerIds: number[], me: number): Promise<void> {
    this.meId = me;
    this.clips = await animationClips();
    // รอฟอนต์ที่ฝังมาโหลดก่อนวาดป้ายบนกระดาน (ไม่งั้น canvas จะใช้ฟอนต์สำรอง)
    await Promise.all([
      document.fonts.load('700 40px Cinzel', 'AB'),
      document.fonts.load('700 40px Sarabun', 'AB'),
      document.fonts.load('700 40px Sarabun', 'กขค'),
      document.fonts.load('700 40px Kanit', 'กขค'),
      document.fonts.load('600 40px Kanit', 'กขค'),
    ]).catch(() => {});
    resetTileSizes();
    this.buildBoard();
    await Promise.all([this.prepareDice(null), this.buildScenery(), ...playerIds.map((id, idx) => this.addPiece(id, idx))]);
    this.setDiceStyle(null);
    this.addMarker(me);
    this.loop();
  }

  private buildLights(): void {
    this.scene.add(new THREE.HemisphereLight('#e7efff', '#94704d', 0.82));
    const sun = new THREE.DirectionalLight('#ffe6bd', 2.6);
    sun.position.set(11 * SC, 20 * SC, 9 * SC);
    sun.castShadow = true;
    sun.shadow.mapSize.set(window.innerWidth < 900 ? 2048 : 4096, window.innerWidth < 900 ? 2048 : 4096);
    sun.shadow.normalBias = 0.03;
    sun.shadow.radius = 2.4;
    const s = 16 * SC;
    Object.assign(sun.shadow.camera, { left: -s, right: s, top: s, bottom: -s, near: 1, far: 70 * SC });
    sun.shadow.camera.updateProjectionMatrix();
    sun.shadow.bias = -0.0004;
    this.scene.add(sun);
    // แสงเติมโทนฟ้าจากฝั่งตรงข้าม ให้เงาไม่ทึบและสีภาพไม่แบน
    const fill = new THREE.DirectionalLight('#aecfff', 0.62);
    fill.position.set(-14, 9, -10);
    this.scene.add(fill);
    const rim = new THREE.DirectionalLight('#ffd397', 0.88);
    rim.position.set(-6, 3, -16);
    this.scene.add(rim);
  }

  private composer: EffectComposer | null = null;
  private bloom: UnrealBloomPass | null = null;
  private pollen: THREE.Points | null = null;

  /** แสงสะท้อนสิ่งแวดล้อม + bloom เบา ๆ + ปรับสี (ความอิ่มสี/คอนทราสต์/โทนอุ่น/วิกเนตต์) */
  private buildPostFx(): void {
    try {
      const pmrem = new THREE.PMREMGenerator(this.renderer);
      this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
      this.scene.environmentIntensity = 0.4;
      pmrem.dispose();

      const size = this.renderer.getSize(new THREE.Vector2());
      const target = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, samples: Math.min(4, this.renderer.capabilities.maxSamples) });
      const composer = new EffectComposer(this.renderer, target);
      composer.addPass(new RenderPass(this.scene, this.camera));
      this.bloom = new UnrealBloomPass(new THREE.Vector2(size.x, size.y), 0.22, 0.5, 2.2);
      composer.addPass(this.bloom);
      composer.addPass(new OutputPass());
      composer.addPass(
        new ShaderPass({
          uniforms: { tDiffuse: { value: null } },
          vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
          fragmentShader: `
            uniform sampler2D tDiffuse; varying vec2 vUv;
            void main(){
              vec4 c = texture2D(tDiffuse, vUv);
              float l = dot(c.rgb, vec3(0.299, 0.587, 0.114));
              c.rgb = mix(vec3(l), c.rgb, 1.04);
              c.rgb = (c.rgb - 0.5) * 1.045 + 0.5;
              c.rgb += (1.0 - smoothstep(0.0, 0.6, l)) * vec3(0.012, 0.018, 0.04);
              float d = distance(vUv, vec2(0.5));
              c.rgb *= 1.0 - smoothstep(0.32, 0.78, d) * 0.32;
              gl_FragColor = vec4(c.rgb, c.a);
            }`,
        }),
      );
      this.composer = composer;
    } catch (e) {
      console.warn('post-processing unavailable, using plain rendering', e);
      this.composer = null;
    }
  }

  /** ละอองฝุ่น/ดอกไม้เรืองแสงลอยเหนือบอร์ด */
  private buildPollen(): void {
    const N = 140;
    const pos = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) {
      pos[i * 3] = (Math.random() - 0.5) * 46;
      pos[i * 3 + 1] = 1 + Math.random() * 8;
      pos[i * 3 + 2] = (Math.random() - 0.5) * 46;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const m = new THREE.PointsMaterial({ color: '#ffe9a8', size: 0.085, transparent: true, opacity: 0.6, depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true });
    this.pollen = new THREE.Points(g, m);
    this.pollen.frustumCulled = false;
    this.scene.add(this.pollen);
  }

  private buildBoard(): void {
    const slab = new THREE.Mesh(
      new RoundedBoxGeometry(HALF * 2 + 0.9, 0.5, HALF * 2 + 0.9, 2, 0.095),
      new THREE.MeshStandardMaterial({ color: '#48291c', roughness: 0.65 }),
    );
    slab.position.y = -0.15;
    slab.receiveShadow = true;
    slab.castShadow = true;
    this.scene.add(slab);
    const brass = new THREE.MeshStandardMaterial({ color: '#d39b48', metalness: 0.52, roughness: 0.32 });
    const trim = new THREE.Mesh(new RoundedBoxGeometry(HALF * 2 + 0.57, 0.06, HALF * 2 + 0.57, 1, 0.025), brass);
    trim.position.y = 0.077;
    trim.receiveShadow = true;
    this.scene.add(trim);

    const inner = HALF * 2 - SIDE_D * 2;
    const lawn = new THREE.Mesh(new THREE.BoxGeometry(inner, 0.12, inner), grassMaterial(3));
    lawn.position.y = 0.06;
    lawn.receiveShadow = true;
    this.scene.add(lawn, courtInlay(inner));

    const baseMat = new THREE.MeshStandardMaterial({ color: '#ac7d42', roughness: 0.52, metalness: 0.24 });
    const bases = new Map<number, THREE.BufferGeometry>();
    SQUARES.forEach((_, i) => {
      const p = tilePlace(i);
      const g = new THREE.Group();
      g.position.set(p.x, 0, p.z);
      g.rotation.y = p.rot;

      if (!bases.has(p.w)) bases.set(p.w, new RoundedBoxGeometry(p.w - 0.04, TILE_H, p.d - 0.04, 1, 0.04));
      const base = new THREE.Mesh(bases.get(p.w), baseMat);
      base.position.y = TILE_H / 2;
      base.receiveShadow = true;
      base.castShadow = true;
      g.add(base);

      const top = new THREE.Mesh(new THREE.PlaneGeometry(p.w - 0.1, p.d - 0.1), new THREE.MeshStandardMaterial({ map: paintTile(i), roughness: 0.9 }));
      top.rotation.x = -Math.PI / 2;
      top.position.y = TILE_H + 0.003;
      top.receiveShadow = true;
      top.userData.square = i;
      g.add(top);
      this.tilePlanes.push(top);

      const dim = new THREE.Mesh(new THREE.PlaneGeometry(p.w - 0.1, p.d - 0.1), new THREE.MeshBasicMaterial({ color: '#000', transparent: true, opacity: 0.55 }));
      dim.rotation.x = -Math.PI / 2;
      dim.position.y = TILE_H + 0.006;
      dim.visible = false;
      g.add(dim);
      this.overlays[i] = dim;

      this.scene.add(g);
      this.tileGroups[i] = g;
    });
  }

  private async buildScenery(): Promise<void> {
    // Four guilds frame the dice court without occupying the curved rail paths.
    const village: [string, number, number, number, number][] = [
      ['keep_blue', -6.52, -6.37, .47, 3.35],
      ['orrery', 6.58, -6.39, -.49, 2.98],
      ['mill', -6.55, 6.42, .35, 3.2],
      ['market', 6.61, 6.52, -.72, 2.74],
    ];
    await Promise.all(village.map(async ([name, x, z, rot, size]) => {
      const model = fit(await realmModel(name), size);
      model.position.set(x, .12, z);
      model.rotation.y = rot;
      if (name === 'mill') this.sails = model.getObjectByName('millSails');
      if (name === 'orrery') this.rings = model.getObjectByName('starRings');
      shadowed(model);
      model.add(groundShade(size * 1.54));
      this.scene.add(model);
    }));

    // สถานีรถไฟเล็ก ๆ หน้าช่องทางรถไฟแต่ละช่อง: วางเยื้องไปข้างแนวรางกลางช่อง (ไม่บังรางที่เสกตอนนั่งรถ) หันประตูเข้าหาราง
    for (const [sq, side] of [[5, 1], [15, -1], [25, 1], [35, -1]] as const) {
      const p = tilePlace(sq);
      const n = Math.abs(p.z) > Math.abs(p.x) ? new THREE.Vector3(0, 0, -Math.sign(p.z)) : new THREE.Vector3(-Math.sign(p.x), 0, 0); // ทิศเข้ากลางบอร์ด
      const lateral = new THREE.Vector3(-n.z, 0, n.x).multiplyScalar(side);
      const st = buildStation(sq);
      st.add(groundShade(2.65, 1.95));
      st.scale.setScalar(1.25);
      st.position.set(p.x, 0.12, p.z).addScaledVector(n, p.d / 2 + 1.05).addScaledVector(lateral, 1.65);
      st.rotation.y = Math.atan2(-lateral.x, -lateral.z);
      this.scene.add(st);
    }

    this.updateDecor = await buildDecor(this.scene);
  }
  private updateDecor?: Awaited<ReturnType<typeof buildDecor>>;
  private sails?: THREE.Object3D;
  private rings?: THREE.Object3D;
  private sceneTime = 0;

  private diceSets = new Map<string, THREE.Object3D[]>();
  private diceStyle: DiceId | null | undefined = undefined;

  setDiceStyle(id: DiceId | null): void {
    if (this.diceStyle === id) return;
    const next = this.diceSets.get(id ?? 'plain') ?? this.diceSets.get('plain')!;
    const shown = this.dice[0]?.visible ?? false;
    this.diceStyle = id;
    for (const die of this.dice) this.scene.remove(die);
    this.dice = next;
    for (const die of this.dice) {
      die.visible = shown;
      this.scene.add(die);
    }
  }

  async preloadDice(ids: readonly DiceId[]): Promise<void> {
    await Promise.all([...new Set(ids)].map(id => this.prepareDice(id)));
  }

  private async prepareDice(id: DiceId | null): Promise<void> {
    const key = id ?? 'plain';
    if (this.diceSets.has(key)) return;
    const size = DIE_SIZE;
    const model = await loadDie(id, size).catch((error) => {
      console.warn('Unable to load die', key, error);
      return buildDie(id, size);
    });
    const set = [model, model.clone()];
    set.forEach((die, i) => die.position.set((i ? .8 : -.8) * SC, DIE_REST_Y, .2 * SC));
    this.diceSets.set(key, set);
  }

  private async addPiece(id: number, idx: number): Promise<void> {
    const style = seatStyle(id);
    const model = await characterModel(style.character);
    const box = new THREE.Box3().setFromObject(model);
    const k = CHAR_HEIGHT / (box.max.y - box.min.y);
    model.scale.setScalar(k);
    model.position.y += 0.12;
    shadowed(model);
    const root = new THREE.Group();
    root.add(tokenBase(style.css), model);
    const mixer = new THREE.AnimationMixer(model);
    const actions = new Map<string, THREE.AnimationAction>();
    for (const name of ['Idle_A', 'Walking_B', 'Jump_Full_Short', 'Cheering', 'Hit_A', 'Death_A', 'Sit_Floor_Idle', 'Interact', 'Waving']) {
      const clip = this.clips.get(name);
      if (clip) actions.set(name, mixer.clipAction(clip));
    }
    const piece: Piece = { id, slot: idx, root, mixer, actions, current: '', square: 0 };
    this.pieces.set(id, piece);
    this.scene.add(root);
    this.place(piece, 0);
    this.play(piece, 'Idle_A');
  }

  // ---------- piece helpers ----------
  private slotPos(square: number, slot: number): THREE.Vector3 {
    const p = tilePlace(square);
    const local = p.corner
      ? [[-0.75, -0.75], [0.75, -0.75], [-0.75, 0.75], [0.75, 0.75]][slot % 4]!
      : [[-0.48, 0.12], [0.48, 0.12], [-0.48, 1.02], [0.48, 1.02]][slot % 4]!;
    const c = Math.cos(p.rot);
    const s = Math.sin(p.rot);
    // หมุน (x,z) ด้วย rot รอบแกน Y
    return new THREE.Vector3(p.x + local[0]! * c + local[1]! * s, TILE_H, p.z - local[0]! * s + local[1]! * c);
  }

  private faceCenter(piece: Piece): void {
    piece.root.rotation.y = Math.atan2(-piece.root.position.x, -piece.root.position.z);
  }

  private place(piece: Piece, square: number): void {
    piece.square = square;
    piece.root.position.copy(this.slotPos(square, piece.slot));
    this.faceCenter(piece);
  }

  play(piece: Piece | number, name: string, opts: { once?: boolean; fade?: number } = {}): void {
    const p = typeof piece === 'number' ? this.pieces.get(piece) : piece;
    const next = p?.actions.get(name);
    if (!p || !next) return;
    if (p.current === name && !opts.once) return;
    const prev = p.actions.get(p.current);
    next.reset();
    if (opts.once) {
      next.setLoop(THREE.LoopOnce, 1);
      next.clampWhenFinished = true;
    } else {
      next.setLoop(THREE.LoopRepeat, Infinity);
    }
    next.play();
    if (prev && prev !== next) prev.crossFadeTo(next, opts.fade ?? 0.2, false);
    p.current = name;
  }

  // ---------- tween ----------
  tween(dur: number, fn: (k: number) => void): Promise<void> {
    return new Promise((resolve) => {
      this.tweens.add({ t0: performance.now(), dur, fn, done: resolve });
    });
  }

  wait(ms: number): Promise<void> {
    return this.tween(ms, () => {});
  }

  // ---------- animations used by the view ----------
  /** Keep the existing turn and fate-card timing, playing the latter in slow motion. */
  async rollDice(a: number, b: number, ms = 850): Promise<void> {
    const moves = ([-1, 1] as const).map(side => {
      const motion = dieThrow(side < 0 ? a : b, side, DIE_SIZE, COURT_Y);
      return diePlayback(motion, ms, strength => this.onDieImpact(strength, side));
    });
    const dice = this.dice;
    dice.forEach((die, i) => {
      moves[i]!(die, 0);
      die.visible = true;
    });
    await this.tween(ms, k => dice.forEach((die, i) => moves[i]!(die, k)));
    for (const die of dice) {
      const at = die.position.clone().setY(COURT_Y);
      this.fx.pulse(at, a === b ? '#ffd456' : '#fbebbd', a === b ? 1.45 : .86, 360);
      if (a === b) this.fx.burst(at, 'spark', '#ffcc55', .75);
    }
  }

  /** เดินไปตามช่องที่กำหนด (ทีละช่อง) */
  async walk(id: number, path: number[]): Promise<void> {
    const p = this.pieces.get(id);
    if (!p) return;
    const stepColor = seatStyle(id).css;
    this.play(p, 'Walking_B', { fade: .09 });
    p.actions.get('Walking_B')?.setDuration(2 * WALK_MS / 1000);
    for (const [index, sq] of path.entries()) {
      const from = p.root.position.clone();
      const to = this.slotPos(sq, p.slot);
      const dir = to.clone().sub(from);
      if (dir.lengthSq() > 1e-4) p.root.rotation.y = Math.atan2(dir.x, dir.z);
      const lastStep = index === path.length - 1;
      this.fx.pulse(to, stepColor, .83, WALK_MS + 100);
      await this.tween(WALK_MS, k => {
        p.root.position.lerpVectors(from, to, k - .027 * Math.sin(2 * Math.PI * k));
        p.root.position.y += .095 * Math.sin(k * Math.PI);
      });
      this.onStep(lastStep);
      this.fx.step(to, stepColor, lastStep);
      p.square = sq;
    }
    this.faceCenter(p);
    this.play(p, 'Idle_A');
  }

  /** ข้ามไปช่องไกล ๆ ด้วยท่ากระโดด (การ์ด/เข้าคุก) */
  async jump(id: number, square: number): Promise<void> {
    const p = this.pieces.get(id);
    if (!p) return;
    this.fx.pulse(p.root.position, seatStyle(id).css);
    this.onJump();
    this.play(p, 'Jump_Full_Short', { once: true });
    const from = p.root.position.clone();
    const to = this.slotPos(square, p.slot);
    const dir = to.clone().sub(from);
    if (dir.lengthSq() > 1e-4) p.root.rotation.y = Math.atan2(dir.x, dir.z);
    await this.tween(900, (k) => {
      p.root.position.lerpVectors(from, to, ease(k));
      p.root.position.y = TILE_H + Math.sin(k * Math.PI) * 2.2 * SC;
    });
    p.square = square;
    p.root.position.y = TILE_H;
    this.onStep(true);
    this.fx.step(to, seatStyle(id).css, true);
    this.faceCenter(p);
    this.play(p, 'Idle_A');
  }

  // ---------- ทางรถไฟ: เสกรางจากฟ้าต่อกันไปจนถึงปลายทาง แล้วขึ้นรถไป ----------
  private railKit: Record<'steel' | 'wood' | 'ballast' | 'body' | 'trim' | 'dark' | 'coal', THREE.MeshStandardMaterial> | null = null;

  private rails(): NonNullable<GameScene['railKit']> {
    this.railKit ??= {
      steel: new THREE.MeshStandardMaterial({ color: '#c9ced6', metalness: 0.7, roughness: 0.35 }),
      wood: new THREE.MeshStandardMaterial({ color: '#7a4a26', roughness: 0.9 }),
      ballast: new THREE.MeshStandardMaterial({ color: '#8d8579', roughness: 1 }),
      body: new THREE.MeshStandardMaterial({ color: '#b8322a', roughness: 0.5 }),
      trim: new THREE.MeshStandardMaterial({ color: '#e8b73e', metalness: 0.5, roughness: 0.4 }),
      dark: new THREE.MeshStandardMaterial({ color: '#2b2d33', metalness: 0.3, roughness: 0.6 }),
      coal: new THREE.MeshStandardMaterial({ color: '#17181b', roughness: 1 }),
    };
    return this.railKit;
  }

  /** จุดปลายรางของช่อง: ขอบด้านในของช่องทางรถไฟ (ถอยเข้าในช่องนิดหน่อย) ที่ระดับพื้น */
  private railEnd(square: number): THREE.Vector3 {
    const p = tilePlace(square);
    const n = Math.abs(p.z) > Math.abs(p.x) ? new THREE.Vector3(0, 0, Math.sign(p.z)) : new THREE.Vector3(Math.sign(p.x), 0, 0);
    return new THREE.Vector3(p.x, 0, p.z).addScaledVector(n, -(p.d / 2 - 0.3));
  }

  /** หัวรถจักรไอน้ำ + ตู้ถ่าน (หันหน้าไปทาง +z); rider = จุดที่คนนั่ง (บนตู้ถ่าน) */
  private buildTrain(): { root: THREE.Group; wheels: THREE.Mesh[]; chimney: THREE.Vector3; rider: THREE.Vector3 } {
    const m = this.rails();
    const root = new THREE.Group();
    const wheels: THREE.Mesh[] = [];
    const add = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number): THREE.Mesh => {
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(x, y, z);
      root.add(mesh);
      return mesh;
    };
    const boiler = add(new THREE.CylinderGeometry(0.36, 0.36, 1.3, 20), m.body, 0, 0.78, 0.55);
    boiler.rotation.x = Math.PI / 2;
    const front = add(new THREE.CylinderGeometry(0.37, 0.37, 0.08, 20), m.trim, 0, 0.78, 1.22);
    front.rotation.x = Math.PI / 2;
    for (const z of [0.08, 0.7, 1.14]) {
      add(new THREE.TorusGeometry(0.36, 0.025, 6, 20), m.trim, 0, 0.78, z);
    }
    add(new THREE.CylinderGeometry(0.28, 0.28, 0.04, 20), m.dark, 0, 0.78, 1.27).rotation.x = Math.PI / 2;
    add(new THREE.SphereGeometry(0.13, 12, 8), m.trim, 0, 0.78, 1.3);
    for (const x of [-0.43, 0.43]) {
      add(new THREE.BoxGeometry(0.04, 0.48, 0.54), m.trim, x, 1.04, -0.45);
      add(new THREE.BoxGeometry(0.055, 0.38, 0.44), m.dark, x, 1.04, -0.45);
    }
    add(new THREE.CylinderGeometry(0.11, 0.15, 0.5, 14), m.dark, 0, 1.3, 0.95);
    add(new THREE.CylinderGeometry(0.2, 0.11, 0.1, 14), m.trim, 0, 1.58, 0.95);
    add(new THREE.SphereGeometry(0.16, 12, 8), m.trim, 0, 1.18, 0.4);
    add(new THREE.BoxGeometry(0.86, 1.0, 0.85), m.body, 0, 0.9, -0.45);
    add(new THREE.BoxGeometry(1.0, 0.1, 1.0), m.dark, 0, 1.45, -0.45);
    add(new THREE.BoxGeometry(0.9, 0.18, 2.9), m.dark, 0, 0.36, -0.2);
    add(new THREE.BoxGeometry(0.7, 0.3, 0.3), m.trim, 0, 0.32, 1.5);
    add(new THREE.BoxGeometry(0.9, 0.5, 1.0), m.dark, 0, 0.7, -1.7);
    add(new THREE.BoxGeometry(0.74, 0.18, 0.84), m.coal, 0, 1.02, -1.7);
    add(new THREE.BoxGeometry(0.2, 0.08, 0.5), m.dark, 0, 0.55, -1.0);
    const wheelGeo = new THREE.CylinderGeometry(0.25, 0.25, 0.1, 18);
    for (const z of [1.0, 0.35, -0.5, -1.4, -2.0]) {
      for (const x of [-0.5, 0.5]) {
        const w = add(wheelGeo, m.steel, x, 0.26, z);
        w.rotation.z = Math.PI / 2;
        wheels.push(w);
      }
    }
    root.traverse((o) => ((o.castShadow = true), (o.receiveShadow = true)));
    return { root, wheels, chimney: new THREE.Vector3(0, 1.7, 0.95), rider: new THREE.Vector3(0, 1.1, -1.7) };
  }

  /** นั่งรถไฟจากทางรถไฟ from ไป to: เสกรางจากฟ้าต่อกันไปทีละท่อน → รถไฟลงมา → ตัวหมากกระโดดขึ้น → วิ่ง → กระโดดลง → เก็บราง */
  async rideRail(id: number, from: number, to: number): Promise<void> {
    const piece = this.pieces.get(id);
    if (!piece) return;
    const m = this.rails();
    const a = this.railEnd(from);
    const b = this.railEnd(to);
    // เส้นทาง: คู่ตรงข้ามกัน = ตรง; คู่ข้างกัน = โค้งเว้าเข้าหากลางบอร์ด (ออกจากช่องตั้งฉากกับขอบ เข้าช่องปลายทางตั้งฉากกับขอบ ไม่ชนอาคารที่มุมสนาม)
    const inward = (sq: number): THREE.Vector3 => {
      const q = tilePlace(sq);
      return Math.abs(q.z) > Math.abs(q.x) ? new THREE.Vector3(0, 0, -Math.sign(q.z)) : new THREE.Vector3(-Math.sign(q.x), 0, 0);
    };
    const nA = inward(from);
    const straight = nA.dot(inward(to)) < -0.5;
    const ctrl = straight ? a.clone().add(b).multiplyScalar(0.5) : Math.abs(nA.z) > 0.5 ? new THREE.Vector3(a.x, 0, b.z) : new THREE.Vector3(b.x, 0, a.z);
    const curve = new THREE.QuadraticBezierCurve3(a, ctrl, b);
    const len = curve.getLength();
    const at = (s: number): THREE.Vector3 => curve.getPointAt(Math.min(1, Math.max(0, s / len)));
    const yawAt = (s: number): number => {
      const d = curve.getTangentAt(Math.min(1, Math.max(0, s / len)));
      return Math.atan2(d.x, d.z);
    };
    let curYaw = yawAt(0);
    const n = Math.max(2, Math.ceil(len / (straight ? 1.2 : 0.65)));
    const seg = len / n;
    const segLen = seg + (straight ? 0.02 : 0.16); // โค้ง: ต่อให้ซ้อนกันเล็กน้อย ไม่ให้เห็นรอยแยกด้านนอกโค้ง
    const geos = {
      ballast: new THREE.BoxGeometry(1.5, 0.2, segLen),
      sleeper: new THREE.BoxGeometry(1.25, 0.06, 0.16),
      rail: new THREE.BoxGeometry(0.09, 0.1, segLen),
    };
    const track = new THREE.Group();
    this.scene.add(track);
    const segs: THREE.Group[] = [];
    for (let i = 0; i < n; i++) {
      const g = new THREE.Group();
      const part = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number) => {
        const mesh = new THREE.Mesh(geo, mat);
        mesh.position.set(x, y, z);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        g.add(mesh);
      };
      part(geos.ballast, m.ballast, 0, 0.2, 0);
      for (let k = -1; k <= 1; k++) part(geos.sleeper, m.wood, 0, 0.33, (k * seg) / 3);
      part(geos.rail, m.steel, -0.45, 0.4, 0);
      part(geos.rail, m.steel, 0.45, 0.4, 0);
      g.position.copy(at(seg * (i + 0.5)));
      g.rotation.y = yawAt(seg * (i + 0.5));
      g.visible = false;
      track.add(g);
      segs.push(g);
    }
    const SKY = 16;
    const RAIL_Y = 0.45; // ระดับหัวราง (ล้อรถไฟวางบนนี้)
    const bounce = (u: number) => {
      const n1 = 7.5625;
      const d1 = 2.75;
      if (u < 1 / d1) return n1 * u * u;
      if (u < 2 / d1) return n1 * (u -= 1.5 / d1) * u + 0.75;
      if (u < 2.5 / d1) return n1 * (u -= 2.25 / d1) * u + 0.9375;
      return n1 * (u -= 2.625 / d1) * u + 0.984375;
    };

    // 1) รางหล่นจากฟ้าทีละท่อน เรียงจากต้นทางไปปลายทาง
    const drop = 420;
    const stagger = Math.min(90, 1500 / n);
    const landed = new Set<number>();
    await this.tween(stagger * (n - 1) + drop, (k) => {
      const now = k * (stagger * (n - 1) + drop);
      segs.forEach((g, i) => {
        const u = Math.min(1, Math.max(0, (now - i * stagger) / drop));
        g.visible = u > 0;
        g.position.y = SKY * (1 - bounce(u));
        if (u >= 1 && !landed.has(i)) {
          landed.add(i);
          this.fx.burst(g.position, 'spark', '#ffaf50', .33);
          this.onRailPlace();
        }
      });
    });

    // 2) รถไฟหล่นลงมาที่ต้นทาง
    const train = this.buildTrain();
    const trainScale = 1.1;
    train.root.scale.setScalar(trainScale);
    train.root.position.copy(a).setY(RAIL_Y + SKY * 0.6);
    train.root.rotation.y = curYaw;
    this.scene.add(train.root);
    await this.tween(450, (k) => (train.root.position.y = RAIL_Y + SKY * 0.6 * (1 - bounce(k))));
    this.fx.burst(train.root.position, 'dust', '#cfb590', 1.7);
    this.onTrainArrive();
    await this.wait(250);

    const rider = () => {
      const o = train.rider.clone().multiplyScalar(trainScale).applyAxisAngle(new THREE.Vector3(0, 1, 0), curYaw);
      return train.root.position.clone().add(o);
    };
    const hop = async (target: () => THREE.Vector3, ms: number, height: number) => {
      const p0 = piece.root.position.clone();
      this.onJump();
      this.play(piece, 'Jump_Full_Short', { once: true });
      await this.tween(ms, (k) => {
        piece.root.position.lerpVectors(p0, target(), ease(k));
        piece.root.position.y += Math.sin(k * Math.PI) * height;
      });
    };

    await this.followWhile(id, async () => {
      // 3) ขึ้นรถ
      const toTrain = rider().sub(piece.root.position);
      piece.root.rotation.y = Math.atan2(toTrain.x, toTrain.z);
      await hop(rider, 750, 1.8 * SC);
      piece.root.rotation.y = curYaw;
      this.play(piece, piece.actions.has('Sit_Floor_Idle') ? 'Sit_Floor_Idle' : 'Idle_A');
      await this.wait(250);

      // 4) วิ่งไปตามราง (ล้อหมุน ควันพุ่งจากปล่อง)
      const puffGeo = new THREE.SphereGeometry(0.22, 10, 8);
      let nextPuff = 0;
      const smoke = (): void => {
        const mat = new THREE.MeshBasicMaterial({ color: '#f1efe9', transparent: true, opacity: 0.85, depthWrite: false });
        const puff = new THREE.Mesh(puffGeo, mat);
        puff.position.copy(train.chimney).multiplyScalar(trainScale).applyAxisAngle(new THREE.Vector3(0, 1, 0), curYaw).add(train.root.position);
        const base = puff.position.clone();
        this.scene.add(puff);
        void this.tween(1000, (k) => {
          puff.position.set(base.x + .6 * k, base.y + 2.2 * k, base.z - .28 * k);
          puff.scale.setScalar(1 + k * 2.2);
          mat.opacity = 0.85 * (1 - k);
        }).then(() => {
          this.scene.remove(puff);
          mat.dispose();
        });
      };
      this.onTrainGo();
      const ride = Math.min(3400, Math.max(1900, len * 130));
      let last = 0;
      await this.tween(ride, (k) => {
        const u = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
        const s = u * len;
        train.root.position.copy(at(s)).setY(RAIL_Y);
        // หันตามโค้ง: ใช้ทิศจากจุดหลังรถ→หน้ารถ (กลางตัวรถ) ไม่ใช่เส้นสัมผัสที่จุดเดียว
        const p0 = at(s - 1.2);
        const p1 = at(s + 1.2);
        if (p1.distanceToSquared(p0) > 1e-4) curYaw = Math.atan2(p1.x - p0.x, p1.z - p0.z);
        train.root.rotation.y = curYaw;
        piece.root.rotation.y = curYaw;
        piece.root.position.copy(rider());
        const turn = (u - last) * len * 3;
        last = u;
        for (const w of train.wheels) w.rotation.x += turn;
        if (k * ride >= nextPuff) {
          nextPuff = k * ride + 125 + 210 * Math.abs(2 * k - 1);
          this.onSteam();
          smoke();
        }
      });
      train.root.position.copy(b).setY(RAIL_Y);
      train.root.rotation.y = curYaw = yawAt(len);
      piece.root.position.copy(rider());

      // 5) ลงรถไปยืนที่ช่องปลายทาง
      const out = this.slotPos(to, piece.slot);
      const toOut = out.clone().sub(piece.root.position);
      piece.root.rotation.y = Math.atan2(toOut.x, toOut.z);
      await this.wait(200);
      await hop(() => out, 800, 1.8 * SC);
      this.onStep(true);
      this.fx.step(out, seatStyle(id).css, true);
      piece.square = to;
      this.faceCenter(piece);
      this.play(piece, 'Idle_A');
      puffGeo.dispose();

      // 6) เก็บราง: รถไฟหดหาย รางลอยกลับขึ้นฟ้าย้อนจากปลายทางมาต้นทาง
      const gone = this.tween(400, (k) => train.root.scale.setScalar(trainScale * (1 - ease(k)) + 0.001));
      const lift = 320;
      const st = Math.min(45, 700 / n);
      void this.tween(st * (n - 1) + lift, (k) => {
        const now = k * (st * (n - 1) + lift);
        segs.forEach((g, i) => {
          const u = Math.min(1, Math.max(0, (now - (n - 1 - i) * st) / lift));
          g.position.y = SKY * u * u;
          g.visible = u < 1;
        });
      }).then(() => {
        this.scene.remove(track);
        this.scene.remove(train.root);
        Object.values(geos).forEach((g) => g.dispose());
        train.root.traverse((o) => {
          if (o instanceof THREE.Mesh) o.geometry.dispose();
        });
      });
      await gone;
      await this.wait(500);
    });
  }

  async react(id: number, name: 'Cheering' | 'Hit_A' | 'Interact' | 'Waving' | 'Death_A', ms = 1400): Promise<void> {
    const p = this.pieces.get(id);
    if (!p) return;
    this.play(p, name, { once: true });
    await this.wait(ms);
    if (name !== 'Death_A' && p.current === name) this.play(p, 'Idle_A');
  }

  eventEffects(e: GameEvent): void {
    this.fx.cue(e, id => this.pieces.get(id)?.root.position.clone() ?? this.slotPos(0, 0));
  }

  setJail(id: number, jailed: boolean, animate = true): void {
    const p = this.pieces.get(id);
    if (!p) return;
    this.play(p, jailed ? 'Sit_Floor_Idle' : 'Idle_A');
    this.fx.prison(id, p.root.position, jailed, animate, () => this.onGate(jailed));
  }

  /** ลอยข้อความ (เช่น +$200) เหนือช่อง */
  floatText(text: string, square: number, color = '#fff', player?: number): void {
    const anchor = player === undefined ? undefined : this.pieces.get(player)?.root.position;
    const p = tilePlace(square);
    const world = anchor?.clone() ?? new THREE.Vector3(p.x, TILE_H, p.z);
    world.y += 2.12;
    const el = document.createElement('div');
    el.className = 'float-text';
    el.textContent = text;
    el.style.color = color;
    this.host.append(el);
    this.amounts.set(el, world);
    this.projectAmounts();
    el.addEventListener('animationend', () => {
      el.remove();
      this.amounts.delete(el);
    }, { once: true });
  }

  private projectAmounts(): void {
    const occupied: { x: number; y: number }[] = [];
    const w = this.renderer.domElement.clientWidth, h = this.renderer.domElement.clientHeight;
    for (const [el, point] of this.amounts) {
      const v = this.projection.copy(point).project(this.camera);
      el.hidden = v.z > 1 || v.z < -1 || Math.abs(v.x) > 1.05 || Math.abs(v.y) > 1.05;
      if (el.hidden) continue;
      const x = Math.max(48, Math.min(w - 48, (v.x + 1) * w / 2));
      let y = (1 - v.y) * h / 2;
      while (occupied.some(p => Math.abs(p.x - x) < 94 && Math.abs(p.y - y) < 34)) y -= 36;
      occupied.push({ x, y });
      el.style.left = x + 'px';
      el.style.top = y + 'px';
    }
  }

  // ---------- sync with game state ----------
  /** ปรับภาพให้ตรงกับ state (ธง, บ้าน, จำนอง, ตำแหน่งตัวหมาก). animate=true: บ้านใหม่เด้งขึ้น */
  async sync(state: GameState, animate: boolean, movePieces = true): Promise<void> {
    await Promise.all(
      state.props.map(async (pr, i) => {
        const tile = this.tileGroups[i]!;
        const sq = SQUARES[i]!;
        const owner = pr.owner;

        // เครื่องหมายเจ้าของ: กรอบเรืองแสง + พื้นเคลือบสี + แถบสีขอบนอก + ธงใหญ่
        const wantFlag = owner === null ? '' : `flag_${seatStyle(owner).color}`;
        const haveFlag = this.flags.get(i);
        if (haveFlag && haveFlag.userData.kind !== wantFlag) {
          tile.remove(haveFlag);
          this.flags.delete(i);
        }
        const haveMark = this.marks.get(i);
        if (haveMark && haveMark.userData.owner !== owner) {
          tile.remove(haveMark);
          this.marks.delete(i);
        }
        if (owner !== null && !this.marks.has(i)) {
          const p = tilePlace(i);
          const css = seatStyle(owner).css;
          const mark = new THREE.Group();
          mark.userData.owner = owner;
          const tint = new THREE.Mesh(
            new THREE.PlaneGeometry(p.w - 0.1, p.d - 0.1),
            new THREE.MeshBasicMaterial({ map: ownerTexture(css), transparent: true, depthWrite: false, toneMapped: false }),
          );
          tint.rotation.x = -Math.PI / 2;
          tint.position.y = TILE_H + 0.009;
          mark.add(tint);
          const bar = new THREE.Mesh(new RoundedBoxGeometry(p.w - 0.1, 0.08, 0.32, 1, 0.035), new THREE.MeshStandardMaterial({ color: css, emissive: css, emissiveIntensity: 0.32, roughness: 0.32 }));
          bar.position.set(0, TILE_H + 0.04, p.d / 2 - 0.26);
          bar.castShadow = true;
          mark.add(bar);
          tile.add(mark);
          this.marks.set(i, mark);
        }
        if (wantFlag && !this.flags.has(i)) {
          const f = fit(await realmModel(wantFlag), 0.95);
          f.userData.kind = wantFlag;
          const p = tilePlace(i);
          f.position.set(0, TILE_H + 0.07, p.d / 2 - 0.26);
          shadowed(f);
          tile.add(f);
          this.flags.set(i, f);
        }

        // จำนอง
        const dim = this.overlays[i];
        if (dim) dim.visible = pr.mortgaged;

        // บ้าน / โรงแรม
        if (sq.kind !== 'property') return;
        const kind = owner === null ? '' : `${pr.houses}:${seatStyle(owner).color}`;
        const cur = this.houses.get(i);
        if (cur && cur[0]?.userData.kind === kind) return;
        cur?.forEach((o) => tile.remove(o));
        this.houses.delete(i);
        if (!pr.houses || owner === null) return;
        const color = seatStyle(owner).color;
        const p = tilePlace(i);
        const list: THREE.Object3D[] = [];
        if (pr.houses === 5) {
          const h = fit(await realmModel(`keep_${color}`), 1.3);
          h.position.set(0, TILE_H, -p.d / 2 + 0.65);
          list.push(h);
        } else {
          const spacing = Math.min(.62, (p.w - .14) / pr.houses);
          for (let n = 0; n < pr.houses; n++) {
            const h = fit(await realmModel(`home_${color}`), spacing - .04);
            h.position.set((n - (pr.houses - 1) / 2) * spacing, TILE_H, -p.d / 2 + 0.5);
            list.push(h);
          }
        }
        for (const h of list) {
          h.userData.kind = kind;
          shadowed(h);
          h.add(groundShade(pr.houses === 5 ? 1.65 : 0.72));
          tile.add(h);
          if (animate) {
            const s = h.scale.x;
            h.scale.setScalar(0.001);
            void this.tween(500, (k) => h.scale.setScalar(Math.max(0.001, s * (k < 1 ? 1 + Math.sin(k * Math.PI) * 0.35 : 1) * ease(k))));
          }
        }
        this.houses.set(i, list);
      }),
    );

    this.syncMonopolies(state, animate);

    if (movePieces) {
      state.players.forEach((pl) => {
        const piece = this.pieces.get(pl.id);
        if (!piece) return;
        piece.root.visible = !pl.bankrupt;
        piece.square = pl.pos;
        piece.root.position.copy(this.slotPos(pl.pos, piece.slot));
        this.faceCenter(piece);
        this.setJail(pl.id, pl.inJail && !pl.bankrupt, false);
      });
    }
  }

  /** กรอบทอง + ป้าย ×2 บนทุกช่องของชุดสีที่เจ้าของครบ; ประกาศเมื่อมีชุดใหม่ครบ */
  private syncMonopolies(state: GameState, announce: boolean): void {
    const now = new Map<Group, number>();
    const groups = new Set(SQUARES.flatMap((q) => (q.kind === 'property' && q.group ? [q.group] : [])));
    for (const g of groups) {
      const sqs = groupSquares(g);
      const owner = state.props[sqs[0]!]!.owner;
      if (owner !== null && sqs.every((i) => state.props[i]!.owner === owner)) now.set(g, owner);
    }
    const wanted = new Set<number>();
    for (const g of now.keys()) for (const i of groupSquares(g)) wanted.add(i);
    for (const [i, m] of this.monos) {
      if (wanted.has(i)) continue;
      m.frame.parent?.remove(m.frame);
      m.badge.parent?.remove(m.badge);
      this.monos.delete(i);
    }
    for (const i of wanted) {
      if (this.monos.has(i)) continue;
      const tile = this.tileGroups[i]!;
      const p = tilePlace(i);
      const frame = new THREE.Mesh(
        new THREE.PlaneGeometry(p.w - 0.04, p.d - 0.04),
        new THREE.MeshBasicMaterial({ map: monoTexture(), transparent: true, depthWrite: false, toneMapped: false, blending: THREE.AdditiveBlending }),
      );
      frame.rotation.x = -Math.PI / 2;
      frame.position.y = TILE_H + 0.02;
      frame.renderOrder = 3;
      tile.add(frame);
      const badge = new THREE.Sprite(new THREE.SpriteMaterial({ map: badgeTexture(), transparent: true, depthTest: false, toneMapped: false }));
      badge.scale.setScalar(1.05 * SC);
      badge.position.set(0, TILE_H + 1.7 * SC, 0);
      badge.renderOrder = 11;
      tile.add(badge);
      this.monos.set(i, { frame, badge });
    }
    if (announce) for (const [g, owner] of now) if (this.monoOwners.get(g) !== owner) this.onMonopoly(g, owner);
    this.monoOwners = now;
  }

  pieceSquare(id: number): number {
    return this.pieces.get(id)?.square ?? 0;
  }

  hidePiece(id: number): void {
    const p = this.pieces.get(id);
    if (p) {
      this.fx.prison(id, p.root.position, false, false, () => {});
      p.root.visible = false;
    }
  }

  /** โฟกัสกล้องไปที่ช่อง/ผู้เล่น (นุ่มนวล) */
  focus(square: number): void {
    const p = tilePlace(square);
    const from = this.controls.target.clone();
    const to = new THREE.Vector3(p.x * 0.35, 0, p.z * 0.35);
    void this.tween(700, (k) => this.controls.target.lerpVectors(from, to, ease(k)));
  }

  // ---------- internals ----------
  private pick(e: PointerEvent): void {
    // นับเป็นคลิกเฉพาะเมื่อไม่ได้ลากกล้อง
    if (Math.abs(e.movementX) + Math.abs(e.movementY) > 3) return;
    const r = this.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    const ray = new THREE.Raycaster();
    ray.setFromCamera(ndc, this.camera);
    const hit = ray.intersectObjects(this.tilePlanes, false)[0];
    if (hit) this.onTileClick(hit.object.userData.square as number);
  }

  resize(): void {
    const w = this.host.clientWidth || window.innerWidth;
    const h = this.host.clientHeight || window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.composer?.setPixelRatio(this.renderer.getPixelRatio());
    this.composer?.setSize(w, h);
    this.bloom?.setSize(w, h);
    this.camera.aspect = w / h;
    // จอแนวตั้ง: ถอยกล้องให้เห็นบอร์ดทั้งแผ่น
    this.camera.fov = w / h < 0.9 ? 58 : 42;
    this.camera.updateProjectionMatrix();
    // Reserve space for the action bar, keeping the top row below the clock.
    if (w > 1000 || w > h) this.camera.setViewOffset(w, h, 0, Math.round(h * 0.085), w, h);
    else this.camera.clearViewOffset();
    this.camera.updateProjectionMatrix();
    if (!this.userMoved) this.frame();
  }

  /** ท่ากล้องมาตรฐาน: เห็นบอร์ดทั้งแผ่นระหว่างแถบผู้เล่น (บน) กับแผงปุ่ม (ล่าง) */
  private framePose(): { pos: THREE.Vector3; target: THREE.Vector3 } {
    const elev = (50 * Math.PI) / 180;
    const tan = Math.tan((this.camera.fov * Math.PI) / 360);
    const portrait = !this.camera.view?.enabled;
    const needH = HALF * Math.sin(elev) * 1.57 / tan;
    // The near corners project wider than the middle of the board.
    const needW = (HALF + 0.65) / (tan * this.camera.aspect) + HALF * Math.cos(elev);
    const d = Math.max(needH, needW);
    const shift = portrait ? 0.6 : 0;
    return { pos: new THREE.Vector3(0, Math.sin(elev) * d, Math.cos(elev) * d + shift), target: new THREE.Vector3(0, 0, shift) };
  }

  private frame(): void {
    const p = this.framePose();
    this.camera.position.copy(p.pos);
    this.controls.target.copy(p.target);
  }

  private flyTo(pos: THREE.Vector3, target: THREE.Vector3, ms: number): Promise<void> {
    const p0 = this.camera.position.clone();
    const t0 = this.controls.target.clone();
    return this.tween(ms, (k) => {
      const e = ease(k);
      this.camera.position.lerpVectors(p0, pos, e);
      this.controls.target.lerpVectors(t0, target, e);
    });
  }

  /** กลับท่ากล้องมาตรฐาน (ปุ่ม Reset view / กด R) */
  resetCamera(): void {
    this.userMoved = false;
    if (this.following) return; // กำลังตามตัวละครอยู่ จะกลับท่ามาตรฐานเองตอนจบ
    const p = this.framePose();
    void this.flyTo(p.pos, p.target, 650);
  }

  /** ซูมกล้องเข้าหาเต๋ากลางบอร์ดระหว่างทอย (คงท่านี้ไว้จนกว่าจะเรียก endDiceCam หรือ followWhile ต่อ) */
  async diceCam(action: () => Promise<void>): Promise<void> {
    if (this.following || !camFollow.get()) return action();
    this.preZoom ??={ pos: this.camera.position.clone(), target: this.controls.target.clone() };
    this.controls.enabled = false;
    const dir = this.camera.position.clone().sub(this.controls.target).normalize();
    dir.y = Math.max(dir.y, 0.7);
    const target = new THREE.Vector3(0, 0.3, 0);
    await this.flyTo(target.clone().add(dir.normalize().multiplyScalar(8.4 * SC)), target, 300);
    await action();
  }

  /** ซูมออกกลับท่าเดิมหลังทอยเต๋า (ถ้ายังค้างอยู่ในท่าซูมเต๋า) */
  async endDiceCam(): Promise<void> {
    const saved = this.preZoom;
    if (!saved || this.following) return;
    this.preZoom = null;
    const back = this.userMoved ? saved : this.framePose();
    await this.flyTo(back.pos, back.target, 800);
    this.controls.enabled = true;
  }

  /** วาดป้ายบนกระดานใหม่ (เปลี่ยนภาษา) */
  async relabel(): Promise<void> {
    // รอฟอนต์ของภาษาใหม่โหลดก่อนวาด (ไม่งั้นได้ฟอนต์สำรอง) แล้วคำนวณขนาดกลางใหม่
    await Promise.all([
      document.fonts.load('800 40px Kanit', 'กขค'),
      document.fonts.load('800 40px Sarabun', 'ABC'),
      document.fonts.load('800 40px Sarabun', 'กขค'),
    ]).catch(() => {});
    resetTileSizes();
    this.tilePlanes.forEach((m, i) => {
      const mat = m.material as THREE.MeshStandardMaterial;
      mat.map?.dispose();
      mat.map = paintTile(i);
      mat.needsUpdate = true;
    });
  }

  /** ซูมเข้าไปตามตัวละครระหว่างที่ action (เดิน/กระโดด) ทำงาน แล้วซูมออกกลับท่าเดิม */
  async followWhile(id: number, action: () => Promise<void>): Promise<void> {
    const piece = this.pieces.get(id);
    if (!piece || this.following || !camFollow.get()) return action();
    const saved = this.preZoom ?? { pos: this.camera.position.clone(), target: this.controls.target.clone() };
    this.preZoom = null;
    const dir = this.camera.position.clone().sub(this.controls.target).normalize();
    dir.y = Math.max(dir.y, 0.55); // ไม่ให้ต่ำเกินจนอาคารบัง
    const offset = dir.normalize().multiplyScalar(11 * SC);
    const focus = () => piece.root.position.clone().add(new THREE.Vector3(0, 0.8, 0));
    this.controls.enabled = false;
    try {
      await this.flyTo(focus().add(offset), focus(), 650);
      this.following = { piece, offset };
      await action();
    } finally {
      this.following = null;
    }
    const back = this.userMoved ? saved : this.framePose();
    await this.flyTo(back.pos, back.target, 850);
    this.controls.enabled = true;
  }

  /** วงกลมเรืองแสงสีผู้เล่นที่พื้นใต้ตัวละครของคนที่ถึงตา (null = ไม่มี) */
  setTurn(id: number | null): void {
    const piece = id === null ? undefined : this.pieces.get(id);
    if (this.turnMark && this.turnMark.userData.id === id && this.turnMark.parent === piece?.root) return;
    if (this.turnMark) {
      this.turnMark.removeFromParent();
      disposeTree(this.turnMark);
    }
    this.turnMark = null;
    if (!piece || id === null || !piece.root.visible) return;
    const color = new THREE.Color(seatStyle(id).css);
    const g = new THREE.Group();
    const flat = (geo: THREE.BufferGeometry, col: THREE.ColorRepresentation, opacity: number, y: number) => {
      const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: col, transparent: opacity < 1, opacity, depthWrite: false, toneMapped: false }));
      m.rotation.x = -Math.PI / 2;
      m.position.y = y;
      m.renderOrder = 4;
      return m;
    };
    const ring = flat(new THREE.RingGeometry(0.5 * SC, 0.68 * SC, 64), color, 1, 0.08);
    const fill = flat(new THREE.CircleGeometry(0.5 * SC, 64), color, 0.25, 0.075);
    const bevel = flat(new THREE.RingGeometry(.71 * SC, .735 * SC, 48), '#ffe8a2', .93, .085);
    const compass = new THREE.Group();
    for (let i = 0; i < 4; i++) {
      const gem = flat(new THREE.CircleGeometry(.105, 4), '#fff3ad', .98, .09);
      gem.position.x = .729 * SC * Math.sin(i * Math.PI / 2);
      gem.position.z = .729 * SC * Math.cos(i * Math.PI / 2);
      compass.add(gem);
    }
    g.add(fill, ring, bevel, compass);
    g.userData = { id, compass };
    piece.root.add(g);
    this.turnMark = g;
  }

  /** แสงวิ่งรอบขอบช่องที่มีคนกำลังทำกิจกรรม (null = ไม่มี) */
  setActivity(sq: number | null, css: string): void {
    if (this.activity && this.activity.sq === sq) {
      (this.activity.mat.uniforms.uColor!.value as THREE.Color).set(css);
      return;
    }
    if (this.activity) {
      this.activity.mesh.parent?.remove(this.activity.mesh);
      this.activity.mesh.geometry.dispose();
      this.activity.mat.dispose();
      this.activity = null;
    }
    if (sq === null) return;
    const p = tilePlace(sq);
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { uTime: { value: 0 }, uColor: { value: new THREE.Color(css) }, uSize: { value: new THREE.Vector2(p.w - 0.04, p.d - 0.04) } },
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `
        varying vec2 vUv;
        uniform float uTime;
        uniform vec3 uColor;
        uniform vec2 uSize;
        void main() {
          vec2 p = (vUv - 0.5) * uSize;
          vec2 h = uSize * 0.5;
          float d = min(h.x - abs(p.x), h.y - abs(p.y));
          float band = 1.0 - smoothstep(0.16, 0.22, d);
          float ang = atan(p.y / h.y, p.x / h.x) / 6.28318;
          float head = pow(1.0 - fract(ang - uTime * 0.4), 6.0) + pow(1.0 - fract(ang - uTime * 0.4 + 0.5), 6.0);
          vec2 edge = h - abs(p);
          float corners = 1.0 - smoothstep(.31, .36, max(edge.x, edge.y));
          float trim = 1.0 - smoothstep(.012, .034, abs(d - .10));
          float a = band * (.25 + .55 * head) + .45 * trim + .35 * corners;
          head += corners * .63;
          gl_FragColor = vec4(mix(uColor * 0.75, vec3(1.0, 0.96, 0.7), clamp(head, 0.0, 1.0)), min(a, 1.0));
        }`,
    });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(p.w - 0.04, p.d - 0.04), mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.y = TILE_H + 0.035;
    mesh.renderOrder = 6;
    this.tileGroups[sq]!.add(mesh);
    this.activity = { sq, mesh, mat };
  }

  /** วาดเครื่องหมายช่องตาม state ที่ client นี้เห็น (trap = กับดักของเราเท่านั้น: server ไม่ส่งของคนอื่นมา) */
  setMarks(m: { blockade: number | null; trap: number | null; pickable: number[] }): void {
    const swap = (cur: { sq: number; obj: THREE.Group } | null, sq: number | null, make: () => THREE.Group) => {
      if (cur && cur.sq === sq) return cur;
      if (cur) {
        cur.obj.parent?.remove(cur.obj);
        disposeTree(cur.obj);
      }
      if (sq === null) return null;
      const obj = make();
      obj.position.y = TILE_H;
      this.tileGroups[sq]!.add(obj);
      return { sq, obj };
    };
    this.blockMark = swap(this.blockMark, m.blockade, () => {
      const g = buildBarrier(tilePlace(m.blockade!));
      // ป้ายวงกลมลอยเหนือช่องแบบป้าย ×2 (ตำแหน่งสัมพัทธ์กับกลุ่มที่ยกขึ้น TILE_H แล้ว)
      const badge = blockadeBadge();
      badge.scale.setScalar(1.05 * SC);
      badge.position.y = 1.7 * SC;
      g.add(badge);
      g.userData.badge = badge;
      return g;
    });
    this.trapMark = swap(this.trapMark, m.trap, () => buildTrapModel(tilePlace(m.trap!), true));
    const key = m.pickable.join(',');
    if (key === this.pickMarks.key) return;
    for (const o of this.pickMarks.objs) {
      o.parent?.remove(o);
      o.geometry.dispose();
    }
    const mat = pickMat();
    this.pickMarks = {
      key,
      objs: m.pickable.map((sq) => {
        const p = tilePlace(sq);
        const mesh = new THREE.Mesh(new THREE.PlaneGeometry(p.w - 0.1, p.d - 0.1), mat);
        mesh.rotation.x = -Math.PI / 2;
        mesh.position.y = TILE_H + 0.03;
        mesh.renderOrder = 5;
        this.tileGroups[sq]!.add(mesh);
        return mesh;
      }),
    };
  }

  /** กับดักดีดใส่ตัวละคร victim ที่ช่อง square: กับดักโผล่ → ขากรรไกรงับ → ตัวละครสะดุ้ง → กับดักจางหาย */
  async springTrap(square: number, victim: number): Promise<void> {
    if (this.trapMark?.sq === square) this.setMarks({ blockade: this.blockMark?.sq ?? null, trap: null, pickable: [] });
    const trap = buildTrapModel(tilePlace(square), false);
    trap.position.y = TILE_H;
    this.tileGroups[square]!.add(trap);
    const jaws = trap.userData.jaws as THREE.Object3D[];
    trap.scale.setScalar(0.01);
    await this.tween(180, (k) => trap.scale.setScalar(0.01 + k));
    void this.react(victim, 'Hit_A', 1100);
    await this.tween(140, (k) => jaws.forEach((j, i) => (j.rotation.x = (i ? -1 : 1) * (1 - k) * 1.2)));
    this.onSnap();
    this.fx.burst(this.slotPos(square, 0), 'spark', '#ff624a');
    await this.wait(650);
    await this.tween(300, (k) => trap.scale.setScalar(1 - k * 0.99));
    trap.parent?.remove(trap);
    disposeTree(trap);
  }

  /** ซูมกล้องเข้าหาช่องที่กำลังประมูล/เสนอซื้อ (null = ซูมออกกลับท่าเดิม). เรียกซ้ำด้วยช่องเดิมไม่ทำอะไร */
  async focusSquare(sq: number | null): Promise<void> {
    if (sq === this.focused) return;
    const wasNull = this.focused === null;
    this.focused = sq;
    if (this.following) return; // กำลังตามตัวละคร: จะกลับท่ามาตรฐานเองตอนจบ
    if (sq === null) {
      const saved = this.preFocus;
      this.preFocus = null;
      if (!saved) return; // ไม่ได้ซูมไว้ (ปิดซูมตาม หรืออยู่ระหว่างตามตัวละคร) = ไม่ต้องซูมออก
      const back = this.userMoved && saved ? saved : this.framePose();
      await this.flyTo(back.pos, back.target, 750);
      this.controls.enabled = true;
      return;
    }
    if (!camFollow.get()) return; // ปิดซูมตาม: จำช่องไว้เฉย ๆ ไม่ขยับกล้อง
    if (wasNull) this.preFocus = this.preZoom ?? { pos: this.camera.position.clone(), target: this.controls.target.clone() };
    this.preZoom = null;
    const p = tilePlace(sq);
    const target = new THREE.Vector3(p.x, 0.4, p.z);
    const dir = this.camera.position.clone().sub(this.controls.target).normalize();
    dir.y = Math.max(dir.y, 0.62);
    await this.flyTo(target.clone().add(dir.normalize().multiplyScalar(10 * SC)), target, 800);
  }

  // ---------- ลูกศรชี้ตัวละครของเรา ----------
  private addMarker(me: number): void {
    const piece = this.pieces.get(me);
    if (!piece) return;
    const css = seatStyle(me).css;
    const g = new THREE.Group();

    const cone = new THREE.Mesh(
      new THREE.ConeGeometry(0.3, 0.7, 4),
      new THREE.MeshStandardMaterial({ color: css, emissive: css, emissiveIntensity: 0.6, roughness: 0.4 }),
    );
    cone.rotation.x = Math.PI; // ปลายแหลมชี้ลง
    cone.position.y = CHAR_HEIGHT + 0.75;
    g.add(cone);

    const ring = new THREE.Mesh(new THREE.RingGeometry(0.56, 0.63, 48), new THREE.MeshBasicMaterial({ color: css, transparent: true, opacity: 0.9, side: THREE.DoubleSide }));
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.04;
    g.add(ring);

    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 96;
    const x = c.getContext('2d')!;
    x.fillStyle = '#101d34';
    x.strokeStyle = '#e5b353';
    x.lineWidth = 6;
    x.beginPath();
    x.roundRect(17, 6, 222, 84, 22);
    x.fill();
    x.stroke();
    x.font = '700 58px Cinzel, serif';
    x.textAlign = 'center';
    x.textBaseline = 'middle';
    x.fillStyle = '#ffe9a8';
    x.fillText('YOU', 128, 50);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false }));
    sprite.scale.set(1.5, 0.56, 1);
    sprite.position.y = CHAR_HEIGHT + 1.55;
    sprite.renderOrder = 10;
    g.add(sprite);

    cone.scale.setScalar(SC);
    sprite.scale.multiplyScalar(SC);
    g.userData = { cone, ring, sprite };
    piece.root.add(g);
    this.marker = g;
  }

  private loop = (): void => {
    if (this.disposed) return;
    this.raf = requestAnimationFrame(this.loop);
    const now = performance.now();
    const dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    for (const t of [...this.tweens]) {
      const k = Math.min(1, (now - t.t0) / t.dur);
      t.fn(k);
      if (k >= 1) {
        this.tweens.delete(t);
        t.done();
      }
    }
    for (const p of this.pieces.values()) p.mixer.update(dt);
    if (this.following) {
      const want = this.following.piece.root.position.clone().add(new THREE.Vector3(0, 0.8, 0));
      this.controls.target.lerp(want, 1 - Math.exp(-9 * dt));
      this.camera.position.copy(this.controls.target).add(this.following.offset);
    }
    if (this.marker) {
      const tt = now / 1000;
      const { cone, ring, sprite } = this.marker.userData as { cone: THREE.Object3D; ring: THREE.Object3D; sprite: THREE.Object3D };
      cone.position.y = CHAR_HEIGHT + 0.75 + Math.sin(tt * 4) * 0.14;
      sprite.position.y = CHAR_HEIGHT + 1.55 + Math.sin(tt * 4) * 0.14;
      ring.scale.setScalar(SC * (1 + 0.15 * Math.sin(tt * 3)));
    }
    if (this.activity) this.activity.mat.uniforms.uTime!.value = now / 1000;
    if (this.monos.size) {
      const tt = now / 1000;
      const pulse = 0.55 + 0.45 * Math.sin(tt * 3);
      for (const [i, m] of this.monos) {
        (m.frame.material as THREE.MeshBasicMaterial).opacity = 0.6 + 0.4 * pulse;
        m.badge.position.y = TILE_H + (1.7 + 0.14 * Math.sin(tt * 3)) * SC;
        m.badge.visible = this.blockMark?.sq !== i; // ช่องถูกปิดด่าน = ไม่ได้ค่าเช่า ×2 แสดงป้ายปิดด่านแทน
      }
    }
    const bb = this.blockMark?.obj.userData.badge as THREE.Sprite | undefined;
    if (bb) bb.position.y = (1.7 + 0.14 * Math.sin((now / 1000) * 3 + 1)) * SC;
    this.fx.update(now);
    if (this.turnMark) this.turnMark.userData.compass.rotation.y += dt * .87;
    this.sceneTime += dt;
    this.updateDecor?.(this.sceneTime, dt);
    if (this.sails) this.sails.rotation.z -= dt * (1.06 + .21 * Math.sin(this.sceneTime * .63));
    if (this.rings) this.rings.rotation.y += dt * .51;
    this.controls.update();
    if (this.amounts.size) this.projectAmounts();
    if (this.pollen) {
      const a = this.pollen.geometry.getAttribute('position') as THREE.BufferAttribute;
      const tt = now / 1000;
      for (let i = 0; i < a.count; i++) {
        a.setY(i, a.getY(i) + Math.sin(tt * 0.8 + i) * 0.0025);
        a.setX(i, a.getX(i) + Math.cos(tt * 0.5 + i * 1.7) * 0.003);
      }
      a.needsUpdate = true;
    }
    if (this.composer) this.composer.render();
    else this.renderer.render(this.scene, this.camera);
  };

  dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    this.ro.disconnect();
    this.controls.dispose();
    if (this.turnMark) disposeTree(this.turnMark);
    this.updateDecor?.dispose();
    this.fx.dispose();
    for (const el of this.amounts.keys()) el.remove();
    this.amounts.clear();
    this.composer?.passes.forEach((pass) => pass.dispose());
    this.composer?.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
