// โมเดล 3D ของลูกเต๋า 12 แบบ (สร้างด้วยโค้ดทั้งหมด ไม่มีไฟล์ asset): ตัวลูกเต๋าลูกบาศก์มุมมนที่มี "แต้ม 1-6" เหมือนกันทุกแบบ
// (rollDice หมุนลูกบาศก์ให้หงายแต้มตามที่ server ทอย) แต่สี/วัสดุ/ความมน/ของประดับที่มุมต่างกันตามความสามารถ
// buildDie(id, size) → Group ใช้ในฉากเกม (scene.setDiceStyle) ; renderDiceThumbs() → รูปย่อสำหรับหน้าเลือกลูกเต๋า

import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { DICE_IDS } from '../../../shared/dice.ts';
import type { DiceId } from '../../../shared/types.ts';

interface Look {
  top: string;
  bottom: string;
  pip: [string, string];
  one: [string, string];
  rough: number;
  metal: number;
  clearcoat: number;
  /** ความมนของขอบ (สัดส่วนของขนาดลูกเต๋า) */
  bevel: number;
  env: number;
  opacity?: number;
}

const LOOKS: Record<DiceId | 'plain', Look> = {
  plain: { top: '#fff8e6', bottom: '#ead9b0', pip: ['#5a4630', '#1d130a'], one: ['#e0483a', '#8c1810'], rough: 0.32, metal: 0, clearcoat: 0.8, bevel: 0.2, env: 1 },
  golden: { top: '#fff0a0', bottom: '#d9a62e', pip: ['#6b4a12', '#2a1a05'], one: ['#c0301c', '#5c0a05'], rough: 0.25, metal: 0.85, clearcoat: 0.5, bevel: 0.2, env: 3 },
  luckySeven: { top: '#c4f7cd', bottom: '#4cc06a', pip: ['#14502a', '#052a14'], one: ['#ffe27a', '#d19a1c'], rough: 0.22, metal: 0, clearcoat: 1, bevel: 0.3, env: 1.4 },
  merchant: { top: '#e0ae70', bottom: '#9a6a38', pip: ['#3a2410', '#140a04'], one: ['#f2c14e', '#b8801a'], rough: 0.6, metal: 0, clearcoat: 0.2, bevel: 0.16, env: 1 },
  builder: { top: '#ffc84e', bottom: '#e08a14', pip: ['#2a2a2a', '#050505'], one: ['#d02a1a', '#7a0e06'], rough: 0.5, metal: 0.1, clearcoat: 0.4, bevel: 0.1, env: 1.2 },
  key: { top: '#f3f5f8', bottom: '#aeb6c2', pip: ['#2c3440', '#0e1218'], one: ['#d8a43a', '#7a5412'], rough: 0.28, metal: 0.8, clearcoat: 0.6, bevel: 0.14, env: 3 },
  tycoon: { top: '#3c3c4a', bottom: '#16161d', pip: ['#ffe08a', '#c9962a'], one: ['#ff5a4a', '#a01c10'], rough: 0.18, metal: 0.25, clearcoat: 1, bevel: 0.18, env: 2 },
  twin: { top: '#e6d2ff', bottom: '#9a6fe0', pip: ['#3a1a6e', '#14072e'], one: ['#ff6ad5', '#a0207a'], rough: 0.25, metal: 0.05, clearcoat: 0.9, bevel: 0.22, env: 1.3 },
  loaded: { top: '#ff806e', bottom: '#b0281c', pip: ['#fff4e0', '#d8c8a8'], one: ['#fff4e0', '#d8c8a8'], rough: 0.5, metal: 0, clearcoat: 0.3, bevel: 0.07, env: 1 },
  shield: { top: '#94c4ff', bottom: '#3a72c4', pip: ['#10294f', '#050f22'], one: ['#f0c24e', '#a8761a'], rough: 0.3, metal: 0.6, clearcoat: 0.6, bevel: 0.14, env: 2.5 },
  thief: { top: '#62507f', bottom: '#251b38', pip: ['#e8e0f5', '#a79fc0'], one: ['#ff4a5a', '#a01020'], rough: 0.35, metal: 0.1, clearcoat: 0.8, bevel: 0.16, env: 1.6 },
  frost: { top: '#eefbff', bottom: '#8fd0f5', pip: ['#1d5a8c', '#0a2a4a'], one: ['#2a7fc0', '#0a3a6a'], rough: 0.08, metal: 0, clearcoat: 1, bevel: 0.2, env: 2.5, opacity: 0.9 },
  swap: { top: '#86f2e2', bottom: '#1f9e92', pip: ['#063a36', '#021a18'], one: ['#ff9a3a', '#b0560a'], rough: 0.3, metal: 0.1, clearcoat: 0.8, bevel: 0.2, env: 1.5 },
};

// ---------- ตัวลูกเต๋า ----------

function faceTexture(n: number, look: Look): THREE.CanvasTexture {
  const S = 256;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const x = c.getContext('2d')!;
  const bg = x.createRadialGradient(S * 0.42, S * 0.38, S * 0.1, S / 2, S / 2, S * 0.78);
  bg.addColorStop(0, look.top);
  bg.addColorStop(1, look.bottom);
  x.fillStyle = bg;
  x.fillRect(0, 0, S, S);
  const a = 0.25 * S;
  const m = S / 2;
  const b = 0.75 * S;
  const spots: Record<number, [number, number][]> = {
    1: [[m, m]],
    2: [[a, a], [b, b]],
    3: [[a, a], [m, m], [b, b]],
    4: [[a, a], [b, a], [a, b], [b, b]],
    5: [[a, a], [b, a], [m, m], [a, b], [b, b]],
    6: [[a, 0.22 * S], [b, 0.22 * S], [a, m], [b, m], [a, 0.78 * S], [b, 0.78 * S]],
  };
  for (const [px, py] of spots[n]!) {
    const r = n === 1 ? 0.15 * S : 0.095 * S;
    const col = n === 1 ? look.one : look.pip;
    const g = x.createRadialGradient(px - r * 0.3, py - r * 0.3, r * 0.1, px, py, r);
    g.addColorStop(0, col[0]);
    g.addColorStop(1, col[1]);
    x.fillStyle = g;
    x.beginPath();
    x.arc(px, py, r, 0, Math.PI * 2);
    x.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

const faceCache = new Map<string, THREE.MeshPhysicalMaterial[]>();

/** วัสดุ 6 หน้า: +x,-x,+y,-y,+z,-z (ด้านตรงข้ามรวมกันได้ 7) แคชต่อชนิด ใช้ร่วมกันทุกลูก */
function faceMaterials(key: DiceId | 'plain'): THREE.MeshPhysicalMaterial[] {
  const hit = faceCache.get(key);
  if (hit) return hit;
  const look = LOOKS[key];
  const mats = [3, 4, 1, 6, 2, 5].map(
    (n) =>
      new THREE.MeshPhysicalMaterial({
        map: faceTexture(n, look),
        roughness: look.rough,
        metalness: look.metal,
        clearcoat: look.clearcoat,
        clearcoatRoughness: 0.25,
        envMapIntensity: look.env,
        ...(look.opacity !== undefined ? { transparent: true, opacity: look.opacity } : {}),
      }),
  );
  faceCache.set(key, mats);
  return mats;
}

// ---------- ของประดับ (สร้างในหน่วยลูกเต๋าขนาด 1: +z ของแต่ละชิ้น = ทิศชี้ออกจากตัวลูกเต๋า) ----------

const std = (color: string, metalness = 0.2, roughness = 0.45, extra: THREE.MeshStandardMaterialParameters = {}): THREE.MeshStandardMaterial =>
  new THREE.MeshStandardMaterial({ color, metalness, roughness, envMapIntensity: 2.4, ...extra });

const GOLD = () => std('#f2c14e', 0.9, 0.28);
const STEEL = () => std('#c8d0da', 0.85, 0.3);

function mesh(geo: THREE.BufferGeometry, mat: THREE.Material | THREE.Material[]): THREE.Mesh {
  const m = new THREE.Mesh(geo, mat);
  m.castShadow = true;
  return m;
}

/** วางของประดับที่มุม (sx,sy,sz เป็น ±1) ให้ +z ชี้ออกนอกมุม; ext = ระยะจากกึ่งกลาง (หน่วยของมุมที่ผิวมนอยู่) */
function atCorner(o: THREE.Object3D, sx: number, sy: number, sz: number, ext: number, lift = 0): THREE.Object3D {
  const dir = new THREE.Vector3(sx, sy, sz).normalize();
  const g = new THREE.Group();
  g.position.set(sx, sy, sz).multiplyScalar(ext).addScaledVector(dir, lift);
  g.lookAt(g.position.clone().add(dir));
  g.add(o);
  return g;
}

const cyl = (r: number, h: number, mat: THREE.Material, seg = 20): THREE.Mesh => {
  const geo = new THREE.CylinderGeometry(r, r, h, seg);
  geo.rotateX(Math.PI / 2); // แกนยาวไปตาม +z
  return mesh(geo, mat);
};

function clover(): THREE.Object3D {
  const g = new THREE.Group();
  const leaf = std('#2fae52', 0, 0.4, { emissive: '#0c4a1c', emissiveIntensity: 0.4 });
  for (let k = 0; k < 4; k++) {
    const l = mesh(new THREE.SphereGeometry(0.06, 14, 10), leaf);
    l.scale.set(1, 1, 0.85);
    const a = (k * Math.PI) / 2 + Math.PI / 4;
    l.position.set(Math.cos(a) * 0.065, Math.sin(a) * 0.065, 0.02);
    g.add(l);
  }
  const stem = mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.12, 6), leaf);
  stem.position.set(0.02, -0.09, 0.02);
  stem.rotation.z = 0.4;
  g.add(stem);
  return g;
}

function ornaments(id: DiceId, ext: number): THREE.Object3D[] {
  const out: THREE.Object3D[] = [];
  switch (id) {
    case 'golden': {
      // ตะปูทองที่มุมทั้ง 8
      const m = GOLD();
      for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) out.push(atCorner(mesh(new THREE.SphereGeometry(0.075, 14, 10), m), sx, sy, sz, ext, 0.005));
      break;
    }
    case 'luckySeven':
      out.push(atCorner(clover(), -1, 1, 1, ext, 0.05), atCorner(clover(), 1, -1, -1, ext, 0.05));
      break;
    case 'merchant': {
      // เหรียญทองติดที่มุม
      for (const s of [1, -1]) {
        // กองเหรียญทองซ้อนกัน 3 เหรียญ (เห็นเป็นแท่งเมื่อมองจากข้าง)
        const coin = new THREE.Group();
        for (let k = 0; k < 3; k++) {
          const c = cyl(0.13, 0.05, GOLD());
          c.position.z = 0.05 + k * 0.062;
          c.rotation.z = k * 0.4;
          coin.add(c);
        }
        out.push(atCorner(coin, -s, s, s, ext, 0.0));
      }
      break;
    }
    case 'builder': {
      // โครงนั่งร้านเหล็กคลุมตามขอบทั้ง 12 + ปุ่มมุม
      const bar = std('#8f979f', 0.8, 0.35);
      const cap = std('#ffd23a', 0.2, 0.5);
      const e = 0.525;
      for (const a of [-1, 1]) for (const b of [-1, 1]) {
        const bx = mesh(new THREE.CylinderGeometry(0.022, 0.022, 1.08, 8), bar);
        bx.rotation.z = Math.PI / 2;
        bx.position.set(0, a * e, b * e);
        const by = mesh(new THREE.CylinderGeometry(0.022, 0.022, 1.08, 8), bar);
        by.position.set(a * e, 0, b * e);
        const bz = mesh(new THREE.CylinderGeometry(0.022, 0.022, 1.08, 8), bar);
        bz.rotation.x = Math.PI / 2;
        bz.position.set(a * e, b * e, 0);
        out.push(bx, by, bz);
      }
      for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) {
        const c = mesh(new THREE.BoxGeometry(0.1, 0.1, 0.1), cap);
        c.position.set(sx * e, sy * e, sz * e);
        out.push(c);
      }
      break;
    }
    case 'key': {
      // พวงกุญแจ: ห่วง + ก้านกุญแจ + ฟัน
      const brass = std('#d8a43a', 0.9, 0.3);
      const k = new THREE.Group();
      const ring = mesh(new THREE.TorusGeometry(0.1, 0.028, 10, 24), brass);
      ring.position.z = 0.12;
      const shaft = cyl(0.024, 0.34, brass, 10);
      shaft.position.z = 0.3;
      const t1 = mesh(new THREE.BoxGeometry(0.1, 0.035, 0.05), brass);
      t1.position.set(0.05, 0, 0.44);
      const t2 = mesh(new THREE.BoxGeometry(0.08, 0.035, 0.05), brass);
      t2.position.set(0.04, 0, 0.36);
      k.add(ring, shaft, t1, t2);
      out.push(atCorner(k, -1, 1, 1, ext, 0.02));
      break;
    }
    case 'tycoon': {
      // หมวกทรงสูงที่มุม
      const black = std('#15151a', 0.3, 0.25);
      const hat = new THREE.Group();
      const crown = cyl(0.09, 0.17, black);
      crown.position.z = 0.1;
      const brim = cyl(0.165, 0.025, black);
      brim.position.z = 0.015;
      const band = cyl(0.094, 0.035, GOLD());
      band.position.z = 0.045;
      hat.add(crown, brim, band);
      out.push(atCorner(hat, -1, 1, 1, ext, 0.02), atCorner(hat.clone(), 1, -1, -1, ext, 0.02));
      break;
    }
    case 'twin': {
      // ลูกเต๋าจิ๋วฝาแฝดลอยอยู่ที่มุม
      const mini = mesh(new RoundedBoxGeometry(0.36, 0.36, 0.36, 4, 0.08), faceMaterials('twin'));
      mini.rotation.set(0.5, 0.7, 0.2);
      mini.position.z = 0.22;
      out.push(atCorner(mini, -1, 1, 1, ext, 0.05));
      break;
    }
    case 'loaded': {
      // ตุ้มตะกั่วที่มุมล่าง
      const lead = std('#5a5f66', 0.7, 0.55);
      for (const [sx, sz] of [[1, 1], [-1, -1]] as const) {
        const w = mesh(new THREE.SphereGeometry(0.1, 16, 12), lead);
        w.scale.set(1, 0.8, 1);
        out.push(atCorner(w, sx, -1, sz, ext, 0.02));
      }
      const top = mesh(new THREE.OctahedronGeometry(0.07), std('#ff3a2a', 0.1, 0.3, { emissive: '#7a0a04', emissiveIntensity: 0.5 }));
      out.push(atCorner(top, 1, 1, -1, ext, 0.04));
      break;
    }
    case 'shield': {
      // โล่ทรงว่าว 2 ใบที่มุมตรงข้าม
      const shape = new THREE.Shape();
      shape.moveTo(0, 0.22);
      shape.lineTo(0.15, 0.15);
      shape.lineTo(0.14, -0.04);
      shape.quadraticCurveTo(0.1, -0.16, 0, -0.23);
      shape.quadraticCurveTo(-0.1, -0.16, -0.14, -0.04);
      shape.lineTo(-0.15, 0.15);
      shape.closePath();
      const geo = new THREE.ExtrudeGeometry(shape, { depth: 0.09, bevelEnabled: true, bevelSize: 0.014, bevelThickness: 0.02, bevelSegments: 3 });
      for (const s of [1, -1]) {
        const sh = new THREE.Group();
        const body = mesh(geo, std('#3a6fc0', 0.7, 0.3));
        const boss = cyl(0.05, 0.05, GOLD(), 14);
        boss.position.set(0, 0.02, 0.12);
        sh.add(body, boss);
        sh.rotation.z = s === 1 ? 0.3 : -0.3;
        out.push(atCorner(sh, -s, s, s, ext, 0.02));
      }
      break;
    }
    case 'thief': {
      // กริชปักที่มุม
      const d = new THREE.Group();
      const blade = new THREE.ConeGeometry(0.04, 0.34, 4);
      blade.rotateX(Math.PI / 2);
      const bl = mesh(blade, STEEL());
      bl.position.z = 0.21;
      const guard = mesh(new THREE.BoxGeometry(0.18, 0.03, 0.035), std('#2a2230', 0.4, 0.4));
      guard.position.z = 0.03;
      const hilt = cyl(0.025, 0.12, std('#7a1020', 0.2, 0.6), 8);
      hilt.position.z = -0.04;
      d.add(bl, guard, hilt);
      d.rotation.z = Math.PI / 4;
      out.push(atCorner(d, -1, 1, 1, ext, 0.0), atCorner(d.clone(), 1, 1, -1, ext, 0.0));
      break;
    }
    case 'frost': {
      // ผลึกน้ำแข็งแหลมที่ 4 มุม
      const ice = std('#cdeeff', 0.1, 0.1, { transparent: true, opacity: 0.82, emissive: '#5ab6ee', emissiveIntensity: 0.25 });
      for (const [sx, sy, sz] of [[1, 1, 1], [-1, 1, -1], [1, -1, -1], [-1, -1, 1]] as const) {
        const geo = new THREE.ConeGeometry(0.075, 0.32, 5);
        geo.rotateX(Math.PI / 2);
        const spike = mesh(geo, ice);
        spike.position.z = 0.14;
        out.push(atCorner(spike, sx, sy, sz, ext, 0.0));
      }
      break;
    }
    case 'swap': {
      // วงแหวนไขว้กัน 2 วง (สลับ)
      const r1 = mesh(new THREE.TorusGeometry(0.83, 0.022, 8, 48), std('#ff9a3a', 0.6, 0.3));
      const r2 = mesh(new THREE.TorusGeometry(0.83, 0.022, 8, 48), std('#3ee0cf', 0.6, 0.3));
      r2.rotation.y = Math.PI / 2;
      out.push(r1, r2);
      break;
    }
    default:
      break;
  }
  return out;
}

/** ลูกเต๋าหนึ่งลูก ขนาดขอบ = size (id = null → ลูกเต๋าธรรมดางาช้าง) */
export function buildDie(id: DiceId | null, size: number): THREE.Group {
  const key = id ?? 'plain';
  const look = LOOKS[key];
  const g = new THREE.Group();
  const body = new THREE.Mesh(new RoundedBoxGeometry(1, 1, 1, 5, look.bevel), faceMaterials(key));
  body.castShadow = true;
  g.add(body);
  if (id) {
    const ext = 0.5 - look.bevel + look.bevel / Math.sqrt(3); // ระยะของจุดมุมที่ผิวมนอยู่ ต่อแกน
    for (const o of ornaments(id, ext)) g.add(o);
  }
  g.scale.setScalar(size);
  return g;
}

// ---------- รูปย่อสำหรับหน้าเลือกลูกเต๋า ----------

let thumbs: Promise<Map<DiceId, string>> | null = null;

/** เรนเดอร์ลูกเต๋าทั้ง 12 แบบเป็นรูป PNG (data URL) ครั้งเดียวแล้วแคช: ใช้ renderer ชั่วคราวแล้วปล่อยทิ้งทันที */
export function renderDiceThumbs(px = 256): Promise<Map<DiceId, string>> {
  if (thumbs) return thumbs;
  thumbs = new Promise((resolve) => {
    const out = new Map<DiceId, string>();
    try {
      const r = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
      r.setPixelRatio(1);
      r.setSize(px, px);
      r.toneMapping = THREE.ACESFilmicToneMapping;
      r.toneMappingExposure = 1.12;
      const scene = new THREE.Scene();
      const pmrem = new THREE.PMREMGenerator(r);
      scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
      scene.environmentIntensity = 0.32;
      scene.add(new THREE.HemisphereLight('#ffeed0', '#8a7a60', 1.1));
      const sun = new THREE.DirectionalLight('#ffe6b8', 3);
      sun.position.set(3, 5, 4);
      scene.add(sun);
      const fill = new THREE.DirectionalLight('#9ec4ff', 0.9);
      fill.position.set(-4, 2, 2);
      scene.add(fill);
      const cam = new THREE.PerspectiveCamera(32, 1, 0.1, 50);
      cam.position.set(1.95, 1.8, 2.5);
      cam.lookAt(0, 0, 0);
      for (const id of DICE_IDS) {
        const die = buildDie(id, 1);
        die.rotation.set(0.1, 0.45, 0);
        scene.add(die);
        r.render(scene, cam);
        out.set(id, r.domElement.toDataURL('image/png'));
        scene.remove(die);
      }
      pmrem.dispose();
      r.dispose();
      r.forceContextLoss();
    } catch (e) {
      console.warn('dice thumbnails failed', e); // ไม่มีรูปย่อก็ใช้อีโมจิแทน
    }
    resolve(out);
  });
  return thumbs;
}
