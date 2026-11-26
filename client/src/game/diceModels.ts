// โมเดล 3D ของลูกเต๋า: ลูกบาศก์มุมมนที่มี "แต้ม 1-6" (rollDice หมุนลูกบาศก์ให้หงายแต้มตามที่ server ทอย)
// loadDie(id) = โมเดลจาก Blender ของลูกเต๋าแต่ละแบบ (GLB); buildDie(id) = ลูกเต๋าสร้างด้วยโค้ด ใช้เป็นลูกธรรมดา
// และใช้แทนชั่วคราวระหว่างโหลด GLB (สีตาม LOOKS)

import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import type { DiceId } from '../../../shared/types.ts';
import { loadGltf } from './assets.ts';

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
  insurance: { top: '#fdf3df', bottom: '#d9c49a', pip: ['#7a1e1e', '#3a0a0a'], one: ['#2f6b3a', '#123a1a'], rough: 0.35, metal: 0, clearcoat: 0.6, bevel: 0.2, env: 1.2 },
  merchant: { top: '#e0ae70', bottom: '#9a6a38', pip: ['#3a2410', '#140a04'], one: ['#f2c14e', '#b8801a'], rough: 0.6, metal: 0, clearcoat: 0.2, bevel: 0.16, env: 1 },
  builder: { top: '#ffc84e', bottom: '#e08a14', pip: ['#2a2a2a', '#050505'], one: ['#d02a1a', '#7a0e06'], rough: 0.5, metal: 0.1, clearcoat: 0.4, bevel: 0.1, env: 1.2 },
  key: { top: '#f3f5f8', bottom: '#aeb6c2', pip: ['#2c3440', '#0e1218'], one: ['#d8a43a', '#7a5412'], rough: 0.28, metal: 0.8, clearcoat: 0.6, bevel: 0.14, env: 3 },
  tycoon: { top: '#3c3c4a', bottom: '#16161d', pip: ['#ffe08a', '#c9962a'], one: ['#ff5a4a', '#a01c10'], rough: 0.18, metal: 0.25, clearcoat: 1, bevel: 0.18, env: 2 },
  oracle: { top: '#4a2f8c', bottom: '#1a0f3a', pip: ['#f5d98a', '#b98f2e'], one: ['#8fe6ff', '#2a8ab0'], rough: 0.15, metal: 0.1, clearcoat: 1, bevel: 0.22, env: 2 },
  twin: { top: '#e6d2ff', bottom: '#9a6fe0', pip: ['#3a1a6e', '#14072e'], one: ['#ff6ad5', '#a0207a'], rough: 0.25, metal: 0.05, clearcoat: 0.9, bevel: 0.22, env: 1.3 },
  loaded: { top: '#ff806e', bottom: '#b0281c', pip: ['#fff4e0', '#d8c8a8'], one: ['#fff4e0', '#d8c8a8'], rough: 0.5, metal: 0, clearcoat: 0.3, bevel: 0.07, env: 1 },
  shield: { top: '#94c4ff', bottom: '#3a72c4', pip: ['#10294f', '#050f22'], one: ['#f0c24e', '#a8761a'], rough: 0.3, metal: 0.6, clearcoat: 0.6, bevel: 0.14, env: 2.5 },
  thief: { top: '#62507f', bottom: '#251b38', pip: ['#e8e0f5', '#a79fc0'], one: ['#ff4a5a', '#a01020'], rough: 0.35, metal: 0.1, clearcoat: 0.8, bevel: 0.16, env: 1.6 },
  frost: { top: '#eefbff', bottom: '#8fd0f5', pip: ['#1d5a8c', '#0a2a4a'], one: ['#2a7fc0', '#0a3a6a'], rough: 0.08, metal: 0, clearcoat: 1, bevel: 0.2, env: 2.5, opacity: 0.9 },
  swap: { top: '#86f2e2', bottom: '#1f9e92', pip: ['#063a36', '#021a18'], one: ['#ff9a3a', '#b0560a'], rough: 0.3, metal: 0.1, clearcoat: 0.8, bevel: 0.2, env: 1.5 },
  // ปิดด่าน: ไม้กั้นทาสีเหลือง-ดำ ขอบเหลี่ยม
  blockade: { top: '#ffd84a', bottom: '#c98a0a', pip: ['#1e1e1e', '#000000'], one: ['#e0301c', '#7a0e06'], rough: 0.55, metal: 0.05, clearcoat: 0.3, bevel: 0.06, env: 1.1 },
  // กับดัก: เหล็กขึ้นสนิมสีป่า
  trap: { top: '#7d8a4e', bottom: '#2c3618', pip: ['#efe3c4', '#a8996e'], one: ['#d23a1e', '#6e1406'], rough: 0.7, metal: 0.45, clearcoat: 0.1, bevel: 0.12, env: 1.4 },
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

/** ลูกเต๋าหนึ่งลูก ขนาดขอบ = size (id = null → ลูกเต๋าธรรมดางาช้าง) */
export function buildDie(id: DiceId | null, size: number): THREE.Group {
  const key = id ?? 'plain';
  const look = LOOKS[key];
  const g = new THREE.Group();
  const body = new THREE.Mesh(new RoundedBoxGeometry(1, 1, 1, 5, look.bevel), faceMaterials(key));
  body.castShadow = true;
  g.add(body);
  g.scale.setScalar(size);
  return g;
}

// ---------- โมเดลจาก Blender ----------

/**
 * โมเดลลูกเต๋าที่ทำใน Blender (client/public/assets/dice/<id>.glb ขนาดขอบ 1, หน้า +y=1 -y=6 +x=3 -x=4 +z=2 -z=5 เหมือน buildDie)
 * คืนสำเนาใหม่ทุกครั้ง (material ใช้ร่วมกัน); สร้างใหม่ได้ด้วย scripts/dice/ (ดู art/dice/)
 */
export async function loadDie(id: DiceId, size: number): Promise<THREE.Group> {
  const g = await loadGltf(`dice/${id}.glb`);
  const root = new THREE.Group();
  const model = g.scene.clone(true);
  model.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    m.castShadow = true;
    const mat = m.material as THREE.MeshStandardMaterial;
    mat.envMapIntensity = 1.4;
  });
  root.add(model);
  root.scale.setScalar(size);
  return root;
}
