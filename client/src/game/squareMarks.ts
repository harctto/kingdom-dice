// โมเดลเครื่องหมายบนช่อง (สร้างด้วยโค้ด ไม่มีไฟล์ asset): ไม้กั้นปิดด่าน, กับดักเหล็ก, ไฮไลต์ช่องที่แตะเลือกได้
// พิกัดเป็นของกลุ่มช่อง (tileGroups[i]): แกน x = ความกว้างช่อง (w), แกน z = ความลึกช่อง (d), y = 0 ที่ผิวช่อง

import * as THREE from 'three';

interface Size {
  w: number;
  d: number;
}

/** คืนหน่วยความจำ GPU ของทุก mesh ในกลุ่ม (material ที่แชร์ร่วม ใช้ userData.shared กันไม่ให้ทิ้ง) */
export function disposeTree(root: THREE.Object3D): void {
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    m.geometry.dispose();
    const mats = Array.isArray(m.material) ? m.material : [m.material];
    for (const mat of mats) {
      if (mat.userData.shared) continue;
      (mat as THREE.MeshStandardMaterial).map?.dispose();
      mat.dispose();
    }
  });
}

let stripes: THREE.CanvasTexture | null = null;
/** ลายทางเหลือง-ดำ ของไม้กั้น */
function stripeTexture(): THREE.CanvasTexture {
  if (stripes) return stripes;
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 16;
  const x = c.getContext('2d')!;
  x.fillStyle = '#ffd23a';
  x.fillRect(0, 0, 128, 16);
  x.fillStyle = '#1b1b1b';
  for (let i = -16; i < 128; i += 32) {
    x.beginPath();
    x.moveTo(i, 16);
    x.lineTo(i + 16, 0);
    x.lineTo(i + 32, 0);
    x.lineTo(i + 16, 16);
    x.fill();
  }
  stripes = new THREE.CanvasTexture(c);
  stripes.colorSpace = THREE.SRGBColorSpace;
  return stripes;
}

/** ปิดด่าน: พื้นแดงจาง + ไม้กั้นลายเหลือง-ดำบนเสาไม้สองต้น วางขวางช่อง */
export function buildBarrier(p: Size): THREE.Group {
  const g = new THREE.Group();
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(p.w - 0.08, p.d - 0.08),
    new THREE.MeshBasicMaterial({ color: '#c0392b', transparent: true, opacity: 0.28, depthWrite: false }),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = 0.025;
  floor.renderOrder = 5;
  g.add(floor);
  const len = p.w * 0.82;
  const h = Math.min(p.w, p.d) * 0.32;
  const wood = new THREE.MeshStandardMaterial({ color: '#6b4524', roughness: 0.8 });
  const brass = new THREE.MeshStandardMaterial({ color: '#e2b667', metalness: 0.56, roughness: 0.36 });
  for (const sx of [-1, 1]) {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.09 * p.w, h, 0.09 * p.w), wood);
    post.position.set((sx * len) / 2, h / 2, 0);
    post.castShadow = true;
    g.add(post);
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.04 * p.w, 0.08 * p.w, h * 0.14, 4), brass);
    cap.rotation.y = Math.PI / 4;
    cap.position.set(post.position.x, h * 1.07, 0);
    g.add(cap);
  }
  const tex = stripeTexture();
  const barMat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.5 });
  barMat.userData.shared = true; // ลายใช้ร่วมกัน: ทิ้งเฉพาะ geometry
  const bar = new THREE.Mesh(new THREE.BoxGeometry(len + 0.1 * p.w, h * 0.24, 0.05 * p.w), barMat);
  bar.position.y = h * 0.82;
  bar.castShadow = true;
  g.add(bar);
  return g;
}

/**
 * กับดักเหล็กแบบขากรรไกร: ฐานกลม + ขากรรไกร 2 ข้าง (userData.jaws, หมุนรอบแกน x: 0 = งับ, ±1.2 = อ้า)
 * ghost = เครื่องหมายกับดักของเราเอง (โปร่งแสง + วงแหวนแดง, อ้าค้างไว้)
 */
export function buildTrapModel(p: Size, ghost: boolean): THREE.Group {
  const r = Math.min(p.w, p.d) * 0.26;
  const g = new THREE.Group();
  const fade = ghost ? { transparent: true, opacity: 0.6 } : {};
  const iron = new THREE.MeshStandardMaterial({ color: '#4a4a52', metalness: 0.75, roughness: 0.45, ...fade });
  const tooth = new THREE.MeshStandardMaterial({ color: '#c9c9d2', metalness: 0.8, roughness: 0.3, ...fade });
  const base = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.35, r * 0.4, r * 0.12, 20), iron);
  base.position.y = r * 0.06;
  g.add(base);
  const plate = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.28, r * 0.3, r * 0.06, 16),
    new THREE.MeshStandardMaterial({ color: '#c98b40', metalness: 0.55, roughness: 0.4, ...fade }));
  plate.position.y = r * 0.15;
  g.add(plate);
  const hinge = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.08, r * 0.08, r * 2.15, 10), iron);
  hinge.rotation.z = Math.PI / 2;
  hinge.position.y = r * 0.1;
  g.add(hinge);
  const jaws: THREE.Object3D[] = [];
  for (const side of [1, -1]) {
    const jaw = new THREE.Group();
    const arc = new THREE.Mesh(new THREE.TorusGeometry(r, r * 0.07, 6, 18, Math.PI), iron);
    arc.rotation.y = side > 0 ? 0 : Math.PI; // ครึ่งวงด้าน +z / -z ตั้งขึ้นจากแกนบานพับ
    jaw.add(arc);
    for (let k = 1; k < 6; k++) {
      // มุมบนครึ่งวง (side -1 = กลับด้าน x) ฟันชี้เข้าหาจุดศูนย์กลาง
      const a = side > 0 ? (Math.PI * k) / 6 : Math.PI - (Math.PI * k) / 6;
      const t = new THREE.Mesh(new THREE.ConeGeometry(r * 0.08, r * 0.28, 5), tooth);
      t.position.set(Math.cos(a) * r * 0.86, Math.sin(a) * r * 0.86, 0);
      t.rotation.z = a + Math.PI / 2;
      jaw.add(t);
    }
    jaw.rotation.x = ghost ? side * 1.2 : 0;
    jaw.position.y = r * 0.12;
    jaw.children.forEach((c) => (c.castShadow = !ghost));
    g.add(jaw);
    jaws.push(jaw);
  }
  if (ghost) {
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(r * 1.25, r * 1.4, 40),
      new THREE.MeshBasicMaterial({ color: '#ff4a3a', transparent: true, opacity: 0.85, depthWrite: false, toneMapped: false }),
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.03;
    ring.renderOrder = 6;
    g.add(ring);
  }
  g.userData.jaws = jaws;
  return g;
}

let badgeTex: THREE.CanvasTexture | null = null;
/** ป้ายวงกลมลอยเหนือช่องที่ถูกปิดด่าน (แบบเดียวกับป้าย ×2): วงแดง + ไม้กั้นลายเหลือง-ดำ */
export function blockadeBadge(): THREE.Sprite {
  if (!badgeTex) {
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const x = c.getContext('2d')!;
    const g = x.createRadialGradient(64, 56, 8, 64, 64, 60);
    g.addColorStop(0, '#ff8a76');
    g.addColorStop(1, '#a8231a');
    x.fillStyle = g;
    x.beginPath();
    x.arc(64, 64, 58, 0, Math.PI * 2);
    x.fill();
    x.lineWidth = 7;
    x.strokeStyle = '#4a0c06';
    x.stroke();
    // เสาไม้กั้นสองต้น
    x.fillStyle = '#fff6e0';
    x.strokeStyle = '#3a1a0a';
    x.lineWidth = 4;
    for (const px of [34, 86]) {
      x.beginPath();
      x.roundRect(px, 50, 9, 46, 3);
      x.fill();
      x.stroke();
    }
    // คานลายทาง
    x.save();
    x.beginPath();
    x.roundRect(20, 44, 88, 22, 5);
    x.clip();
    x.fillStyle = '#ffd23a';
    x.fillRect(20, 44, 88, 22);
    x.fillStyle = '#1b1b1b';
    for (let i = 8; i < 120; i += 22) {
      x.beginPath();
      x.moveTo(i, 66);
      x.lineTo(i + 11, 44);
      x.lineTo(i + 22, 44);
      x.lineTo(i + 11, 66);
      x.fill();
    }
    x.restore();
    x.beginPath();
    x.roundRect(20, 44, 88, 22, 5);
    x.stroke();
    badgeTex = new THREE.CanvasTexture(c);
    badgeTex.colorSpace = THREE.SRGBColorSpace;
  }
  const mat = new THREE.SpriteMaterial({ map: badgeTex, transparent: true, depthTest: false, toneMapped: false });
  mat.userData.shared = false; // วัสดุของแต่ละป้าย (texture ใช้ร่วม: ไม่ทิ้ง)
  const s = new THREE.Sprite(mat);
  s.renderOrder = 11;
  s.userData.badge = true;
  return s;
}

let pick: THREE.MeshBasicMaterial | null = null;
/** วัสดุไฮไลต์ช่องที่แตะเลือกได้ (ใช้ร่วมกันทุกช่อง) */
export function pickMat(): THREE.MeshBasicMaterial {
  if (!pick) {
    pick = new THREE.MeshBasicMaterial({ color: '#ffd75a', transparent: true, opacity: 0.32, depthWrite: false, toneMapped: false });
    pick.userData.shared = true;
  }
  return pick;
}
