// ตกแต่งฉากนอกบอร์ด: พื้นหญ้า hex, แม่น้ำ, ท้องฟ้า, หอคอย, รั้ว, ป่า/เขา, ค่ายทหาร, ก้อนเมฆ
import * as THREE from 'three';
import { fit, hexModel, loadGltf, shadowed } from './assets.ts';
import { HALF, SC, SEAT_STYLE } from './layout.ts';

const GROUND_Y = -0.4;

function lcg(seed: number): () => number {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

/** แม่น้ำคดเคี้ยวด้านหลังบอร์ด (ไกลจากกล้องปกติ) */
const riverZ = (x: number) => -50 + 5 * Math.sin(x * 0.12);
const pond = { x: 44, z: 22, r: 7 };
const onWater = (x: number, z: number, margin = 0) => Math.abs(z - riverZ(x)) < 3 + margin || Math.hypot(x - pond.x, z - pond.z) < pond.r + margin;
const inBoard = (x: number, z: number, m: number) => Math.abs(x) < HALF + m && Math.abs(z) < HALF + m;

interface Placement {
  x: number;
  z: number;
  y?: number;
  rot?: number;
  size: number;
  tint?: number | [number, number, number];
}

/** วางโมเดลหลายสำเนาด้วย InstancedMesh (วาดครั้งเดียวต่อ mesh แม้มีหลายร้อยชิ้น) */
async function instanced(parent: THREE.Object3D, name: string, list: Placement[], opts: { cast?: boolean; receive?: boolean } = {}): Promise<void> {
  if (!list.length) return;
  const g = await loadGltf(`hex/${name}.gltf`);
  g.scene.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(g.scene);
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  const natural = Math.max(size.x, size.z, 0.0001);
  const meshes: THREE.Mesh[] = [];
  g.scene.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh);
  });

  const placeMat = list.map((p) => {
    const s = p.size / natural;
    const m = new THREE.Matrix4().compose(
      new THREE.Vector3(p.x, (p.y ?? 0) - box.min.y * s, p.z),
      new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), p.rot ?? 0),
      new THREE.Vector3(s, s, s),
    );
    return m.multiply(new THREE.Matrix4().makeTranslation(-center.x, 0, -center.z));
  });

  for (const mesh of meshes) {
    const im = new THREE.InstancedMesh(mesh.geometry, mesh.material, list.length);
    list.forEach((p, i) => {
      im.setMatrixAt(i, placeMat[i]!.clone().multiply(mesh.matrixWorld));
      if (p.tint !== undefined) im.setColorAt(i, Array.isArray(p.tint) ? new THREE.Color(...p.tint) : new THREE.Color(p.tint, p.tint, p.tint));
    });
    im.castShadow = opts.cast ?? false;
    im.receiveShadow = opts.receive ?? false;
    im.frustumCulled = false;
    parent.add(im);
  }
}


function canvasTex(c: HTMLCanvasElement, repeat: number): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat, repeat);
  t.anisotropy = 16;
  return t;
}

/** วาดซ้ำที่ขอบทั้ง 9 ตำแหน่ง ให้ texture ต่อกันเนียน */
function wrapped(size: number, draw: (dx: number, dy: number) => void): void {
  for (const dx of [-size, 0, size]) for (const dy of [-size, 0, size]) draw(dx, dy);
}

/** พื้นหญ้าเรียบ: เขียวหม่น มีหย่อมสีหลายชั้น เส้นหญ้า และดอกไม้เล็ก ๆ (texture 1024 เพื่อให้คมตอนซูมใกล้) */
export function grassMaterial(repeat: number): THREE.MeshStandardMaterial {
  const S = 1024;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const x = c.getContext('2d')!;
  const r = lcg(7);
  const base = x.createLinearGradient(0, 0, S, S);
  base.addColorStop(0, '#4b7733');
  base.addColorStop(1, '#436d2d');
  x.fillStyle = base;
  x.fillRect(0, 0, S, S);
  // หย่อมสีใหญ่ → กลาง → เล็ก ให้พื้นไม่แบน
  for (const [count, minR, maxR, alpha] of [
    [90, 70, 150, 0.1],
    [320, 26, 80, 0.13],
    [700, 8, 28, 0.12],
  ] as const) {
    for (let i = 0; i < count; i++) {
      const px = r() * S;
      const py = r() * S;
      const rad = minR + r() * (maxR - minR);
      const col = `rgba(${(36 + r() * 46) | 0},${(84 + r() * 52) | 0},${(26 + r() * 30) | 0},${alpha})`;
      wrapped(S, (dx, dy) => {
        x.fillStyle = col;
        x.beginPath();
        x.arc(px + dx, py + dy, rad, 0, Math.PI * 2);
        x.fill();
      });
    }
  }
  // ใบหญ้า: เส้นโค้งเรียวสามเฉด
  const blades = ['rgba(138,184,76,0.42)', 'rgba(94,142,52,0.4)', 'rgba(24,58,20,0.42)'];
  for (let i = 0; i < 16000; i++) {
    const px = r() * S;
    const py = r() * S;
    const len = 6 + r() * 12;
    const lean = (r() - 0.5) * 7;
    const col = blades[Math.floor(r() * blades.length)]!;
    wrapped(S, (dx, dy) => {
      x.strokeStyle = col;
      x.lineWidth = 1.4;
      x.lineCap = 'round';
      x.beginPath();
      x.moveTo(px + dx, py + dy);
      x.quadraticCurveTo(px + dx + lean * 0.2, py + dy - len * 0.6, px + dx + lean, py + dy - len);
      x.stroke();
    });
  }
  // ดอกไม้เล็ก ๆ (กลีบ 4 จุด + เกสร)
  for (let i = 0; i < 160; i++) {
    const px = r() * S;
    const py = r() * S;
    const col = ['#f6ebb0', '#f7f2e8', '#eda6bd', '#d8c4f0'][Math.floor(r() * 4)]!;
    x.fillStyle = col;
    for (const [ox, oy] of [[-2.2, 0], [2.2, 0], [0, -2.2], [0, 2.2]] as const) {
      x.beginPath();
      x.arc(px + ox, py + oy, 1.7, 0, Math.PI * 2);
      x.fill();
    }
    x.fillStyle = '#e4b43c';
    x.beginPath();
    x.arc(px, py, 1.3, 0, Math.PI * 2);
    x.fill();
  }
  const tex = canvasTex(c, repeat);
  return new THREE.MeshStandardMaterial({ map: tex, bumpMap: tex, bumpScale: 1.6, roughness: 1 });
}

/** ลานหินปูพื้น (cobblestone): ก้อนหินโค้งมน มีเงาขอบ ไฮไลต์ และรอยด่าง */
function stoneMaterial(repeat: number): THREE.MeshStandardMaterial {
  const S = 1024;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const x = c.getContext('2d')!;
  const r = lcg(11);
  x.fillStyle = '#3d362e'; // ร่องปูนระหว่างก้อนหิน
  x.fillRect(0, 0, S, S);
  const cell = 128;
  for (let row = 0; row < S / cell; row++) {
    const off = (row & 1) * (cell / 2);
    for (let col = -1; col <= S / cell; col++) {
      const sh = 50 + r() * 16;
      const hue = 30 + r() * 12;
      const sat = 6 + r() * 8;
      const px = col * cell + off + 6 + r() * 3;
      const py = row * cell + 6 + r() * 3;
      const w = cell - 12 - r() * 5;
      const h = cell - 12 - r() * 5;
      // เงาใต้ก้อนหิน
      x.fillStyle = 'rgba(0,0,0,0.35)';
      x.beginPath();
      x.roundRect(px + 2, py + 4, w, h, 26);
      x.fill();
      // ตัวก้อน: ไล่เฉดจากมุมบนซ้ายสว่าง → ล่างขวาเข้ม
      const g = x.createLinearGradient(px, py, px + w, py + h);
      g.addColorStop(0, `hsl(${hue}, ${sat}%, ${sh + 7}%)`);
      g.addColorStop(1, `hsl(${hue}, ${sat}%, ${sh - 7}%)`);
      x.fillStyle = g;
      x.beginPath();
      x.roundRect(px, py, w, h, 26);
      x.fill();
      // รอยด่าง/เม็ดทราย
      for (let k = 0; k < 26; k++) {
        x.fillStyle = r() < 0.5 ? 'rgba(255,255,255,0.07)' : 'rgba(0,0,0,0.08)';
        const sx = px + 8 + r() * (w - 16);
        const sy = py + 8 + r() * (h - 16);
        x.beginPath();
        x.arc(sx, sy, 1.5 + r() * 4, 0, Math.PI * 2);
        x.fill();
      }
      // ไฮไลต์ขอบบน
      x.strokeStyle = 'rgba(255,255,255,0.18)';
      x.lineWidth = 3;
      x.beginPath();
      x.moveTo(px + 22, py + 5);
      x.lineTo(px + w - 22, py + 5);
      x.stroke();
    }
  }
  const tex = canvasTex(c, repeat);
  return new THREE.MeshStandardMaterial({ map: tex, bumpMap: tex, bumpScale: 4, roughness: 0.86 });
}

function dirtMaterial(repeat: number): THREE.MeshStandardMaterial {
  const S = 512;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const x = c.getContext('2d')!;
  const r = lcg(3);
  x.fillStyle = '#8f7348';
  x.fillRect(0, 0, S, S);
  for (let i = 0; i < 260; i++) {
    const px = r() * S;
    const py = r() * S;
    const rad = 10 + r() * 36;
    wrapped(S, (dx, dy) => {
      x.fillStyle = `rgba(${r() < 0.5 ? '120,92,56' : '176,146,96'},0.1)`;
      x.beginPath();
      x.arc(px + dx, py + dy, rad, 0, Math.PI * 2);
      x.fill();
    });
  }
  for (let i = 0; i < 2600; i++) {
    x.fillStyle = `rgba(${r() < 0.5 ? '60,42,22' : '186,156,104'},${0.12 + r() * 0.2})`;
    const px = r() * S;
    const py = r() * S;
    wrapped(S, (dx, dy) => x.fillRect(px + dx, py + dy, 2 + r() * 5, 2 + r() * 3));
  }
  const tex = canvasTex(c, repeat);
  return new THREE.MeshStandardMaterial({ map: tex, bumpMap: tex, bumpScale: 1.2, roughness: 1 });
}

/** แถบน้ำตามเส้นโค้ง (แม่น้ำ) */
function ribbon(width: number, y: number, color: string, roughness: number): THREE.Mesh {
  const N = 80;
  const pos: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i <= N; i++) {
    const x = -130 + (i * 260) / N;
    const z = riverZ(x);
    pos.push(x, y, z - width, x, y, z + width);
    if (i < N) {
      const a = i * 2;
      idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color, roughness, metalness: roughness < 0.5 ? 0.15 : 0, side: THREE.DoubleSide }));
}

function skyDome(): THREE.Mesh {
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: { top: { value: new THREE.Color('#5f9bd6') }, mid: { value: new THREE.Color('#bfe0f0') }, low: { value: new THREE.Color('#f7dfb4') } },
    vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader:
      'varying vec3 vP; uniform vec3 top; uniform vec3 mid; uniform vec3 low; void main(){ float h = clamp(vP.y, -0.1, 1.0); vec3 c = h < 0.18 ? mix(low, mid, smoothstep(-0.1, 0.18, h)) : mix(mid, top, smoothstep(0.18, 0.85, h)); gl_FragColor = vec4(c, 1.0); }',
  });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(320, 32, 16), mat);
  dome.renderOrder = -1;
  return dome;
}

export async function buildDecor(scene: THREE.Scene): Promise<THREE.Object3D[]> {
  const rnd = lcg(42);
  const root = new THREE.Group();
  scene.add(root);
  scene.add(skyDome());
  scene.background = new THREE.Color('#bfe0f0');
  scene.fog = new THREE.Fog('#cfe6ee', 70, 190);

  // ---------- พื้นดิน: ทุ่งหญ้าเรียบ + ลานหินใต้บอร์ด + ถนนดิน + แม่น้ำ ----------
  const meadow = new THREE.Mesh(new THREE.CircleGeometry(230, 64), grassMaterial(46));
  meadow.rotation.x = -Math.PI / 2;
  meadow.position.y = GROUND_Y;
  meadow.receiveShadow = true;
  scene.add(meadow);

  const PLAZA = HALF + 3.4 * SC;
  const plaza = new THREE.Mesh(new THREE.BoxGeometry(PLAZA * 2, 0.22, PLAZA * 2), stoneMaterial(PLAZA / 2.2));
  plaza.position.y = GROUND_Y + 0.11 - 0.02;
  plaza.receiveShadow = true;
  scene.add(plaza);
  const rim = new THREE.Mesh(new THREE.BoxGeometry(PLAZA * 2 + 0.7, 0.14, PLAZA * 2 + 0.7), new THREE.MeshStandardMaterial({ color: '#3d362f', roughness: 1 }));
  rim.position.y = GROUND_Y + 0.05;
  scene.add(rim);

  // ถนนดินออกจากลานทั้ง 4 ทิศ
  const dirt = dirtMaterial(14);
  for (const [w, d, x, z] of [
    [3.2, 60, 0, PLAZA + 30],
    [3.2, 60, 0, -PLAZA - 30],
    [60, 3.2, PLAZA + 30, 0],
    [60, 3.2, -PLAZA - 30, 0],
  ] as const) {
    const road = new THREE.Mesh(new THREE.PlaneGeometry(w, d), dirt);
    road.rotation.x = -Math.PI / 2;
    road.position.set(x, GROUND_Y + 0.012, z);
    road.receiveShadow = true;
    scene.add(road);
  }

  // แม่น้ำ (ริมตลิ่งดินก่อน แล้วน้ำทับ) + บ่อน้ำ
  const bank = ribbon(4.4, GROUND_Y + 0.005, '#7d6a45', 1);
  const water = ribbon(3.1, GROUND_Y + 0.02, '#3f86b8', 0.22);
  scene.add(bank, water);
  const pondBank = new THREE.Mesh(new THREE.CircleGeometry(pond.r + 1.2, 40), new THREE.MeshStandardMaterial({ color: '#7d6a45', roughness: 1 }));
  const pondWater = new THREE.Mesh(new THREE.CircleGeometry(pond.r, 40), new THREE.MeshStandardMaterial({ color: '#3f86b8', roughness: 0.22, metalness: 0.15 }));
  for (const [m, y] of [[pondBank, 0.005], [pondWater, 0.02]] as const) {
    m.rotation.x = -Math.PI / 2;
    m.position.set(pond.x, GROUND_Y + y, pond.z);
    scene.add(m);
  }

  // ---------- หอคอยสี่มุมบอร์ด + รั้วรอบบอร์ด ----------
  const corners: [number, number][] = [
    [HALF + 2.2 * SC, HALF + 2.2 * SC],
    [-HALF - 2.2 * SC, HALF + 2.2 * SC],
    [-HALF - 2.2 * SC, -HALF - 2.2 * SC],
    [HALF + 2.2 * SC, -HALF - 2.2 * SC],
  ];
  await Promise.all(
    corners.map(async ([x, z], i) => {
      const t = fit(await hexModel(`building_tower_A_${SEAT_STYLE[i]!.color}`), 2.1 * SC);
      t.position.set(x, GROUND_Y, z);
      t.rotation.y = Math.atan2(-x, -z);
      shadowed(t);
      root.add(t);
    }),
  );
  const fenceList: Placement[] = [];
  const edge = HALF + 1.5 * SC;
  for (let a = -HALF + 3.4 * SC; a <= HALF - 3.4 * SC; a += 1.9 * SC) {
    fenceList.push({ x: a, z: edge, rot: 0, size: 1.9 * SC, y: GROUND_Y }, { x: a, z: -edge, rot: 0, size: 1.9 * SC, y: GROUND_Y });
    fenceList.push({ x: edge, z: a, rot: Math.PI / 2, size: 1.9 * SC, y: GROUND_Y }, { x: -edge, z: a, rot: Math.PI / 2, size: 1.9 * SC, y: GROUND_Y });
  }
  await instanced(root, 'fence_stone_straight', fenceList, { cast: true });

  // ---------- ค่าย/หมู่บ้านนอกบอร์ด ----------
  const camps: [string, number, number, number, number][] = [];
  SEAT_STYLE.forEach((st, i) => {
    const a = Math.PI / 4 + (i * Math.PI) / 2; // ทแยงมุม
    const r = HALF + 10 * SC;
    camps.push([`building_barracks_${st.color}`, Math.cos(a) * r, Math.sin(a) * r, 3.6 * SC, a + Math.PI]);
    camps.push([`building_archeryrange_${st.color}`, Math.cos(a + 0.28) * (r + 4), Math.sin(a + 0.28) * (r + 4 * SC), 3.2 * SC, a + 2.6]);
    camps.push([`building_tower_B_${st.color}`, Math.cos(a - 0.3) * (r + 3), Math.sin(a - 0.3) * (r + 3 * SC), 2.4 * SC, a]);
  });
  await Promise.all(
    camps.map(async ([name, x, z, size, rot]) => {
      if (onWater(x, z, 3)) return;
      const m = fit(await hexModel(name), size);
      m.position.set(x, GROUND_Y, z);
      m.rotation.y = rot;
      shadowed(m);
      root.add(m);
    }),
  );

  // ของกระจุกกระจิกรอบรั้ว
  const propNames = ['tent', 'barrel', 'crate_A_big', 'crate_B_big', 'sack', 'wheelbarrow', 'weaponrack', 'resource_lumber', 'resource_stone', 'building_grain', 'bucket_water', 'target', 'pallet', 'crate_A_small'];
  const props = new Map<string, Placement[]>();
  for (let k = 0; k < 70; k++) {
    const side = Math.floor(rnd() * 4);
    const along = (rnd() - 0.5) * (HALF * 2 - 6);
    const out = HALF + (4.6 + rnd() * 3.2) * SC;
    const [x, z] = [[along, out], [along, -out], [out, along], [-out, along]][side]!;
    if (onWater(x!, z!, 1)) continue;
    const name = propNames[Math.floor(rnd() * propNames.length)]!;
    const big = name === 'tent' || name === 'building_grain';
    const list = props.get(name) ?? [];
    list.push({ x: x!, z: z!, y: GROUND_Y, rot: rnd() * 6.28, size: (big ? 2.0 : 0.9 + rnd() * 0.5) * SC });
    props.set(name, list);
  }
  await Promise.all([...props].map(([name, list]) => instanced(root, name, list, { cast: true })));

  // ---------- ป่า / หิน / เนิน / เทือกเขา ----------
  const scatter = (count: number, rMin: number, rMax: number, size: () => number, y = GROUND_Y): Placement[] => {
    const out: Placement[] = [];
    for (let k = 0; k < count; k++) {
      const a = rnd() * Math.PI * 2;
      const r = rMin + rnd() * (rMax - rMin);
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      if (onWater(x, z, 1.5) || inBoard(x, z, 4 * SC)) continue;
      out.push({ x, z, y, rot: rnd() * 6.28, size: size() });
    }
    return out;
  };
  await Promise.all([
    instanced(root, 'tree_single_A', scatter(95, HALF + 6 * SC, 64 * SC, () => (1.5 + rnd() * 1.2) * SC), { cast: true }),
    instanced(root, 'tree_single_B', scatter(95, HALF + 6 * SC, 64 * SC, () => (1.5 + rnd() * 1.2) * SC), { cast: true }),
    instanced(root, 'rock_single_A', scatter(26, HALF + 5 * SC, 60 * SC, () => (0.8 + rnd() * 1.0) * SC), { cast: true }),
    instanced(root, 'rock_single_B', scatter(26, HALF + 5 * SC, 60 * SC, () => (0.8 + rnd() * 1.0) * SC), { cast: true }),
    instanced(root, 'hills_A_trees', scatter(10, 34 * SC, 62 * SC, () => (7 + rnd() * 3) * SC).map((p) => ({ ...p, tint: [0.7, 0.92, 0.7] as [number, number, number] })), { cast: false }),
    instanced(root, 'hills_C_trees', scatter(10, 34 * SC, 62 * SC, () => (7 + rnd() * 3) * SC).map((p) => ({ ...p, tint: [0.7, 0.92, 0.7] as [number, number, number] })), { cast: false }),
    instanced(root, 'mountain_A_grass_trees', scatter(8, 56 * SC, 76 * SC, () => (11 + rnd() * 5) * SC).map((p) => ({ ...p, tint: [0.72, 0.9, 0.72] as [number, number, number] })), { cast: false }),
    instanced(root, 'mountain_B_grass_trees', scatter(8, 56 * SC, 76 * SC, () => (11 + rnd() * 5) * SC).map((p) => ({ ...p, tint: [0.72, 0.9, 0.72] as [number, number, number] })), { cast: false }),
  ]);

  // ---------- ก้อนเมฆ ----------
  const clouds: THREE.Object3D[] = [];
  const cloud = await hexModel('cloud_big');
  for (let k = 0; k < 9; k++) {
    const c = fit(cloud.clone(true), 7 + rnd() * 5);
    const a = rnd() * Math.PI * 2;
    const rad = 55 + rnd() * 40;
    c.position.set(Math.cos(a) * rad, 22 + rnd() * 8, Math.sin(a) * rad);
    c.userData.drift = 0.25 + rnd() * 0.3;
    scene.add(c);
    clouds.push(c);
  }
  return clouds;
}
