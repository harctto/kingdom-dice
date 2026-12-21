import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

// สถานีรถไฟเล็ก ๆ 4 แบบ (สร้างด้วยโค้ด ไม่มีไฟล์ asset) วางที่สนามหญ้าข้างหน้าช่องทางรถไฟแต่ละช่อง
// หน่วยเป็นเมตรในฉาก; ฐานโมเดลอยู่ที่ y = 0; ด้านหน้า (ประตู/ชานชาลา) หันไปทาง +z; กว้าง (x) ~1.4 ลึก (z) ~1.0
// ห้ามกินที่เกินครึ่งความกว้างนี้ เพราะวางห่างแนวรางด้านข้างไว้แล้ว (รางกว้าง ~1.5 กลางช่อง)

const mats = new Map<string, THREE.MeshStandardMaterial>();
const mat = (color: string, rough = 0.85, extra: Partial<THREE.MeshStandardMaterialParameters> = {}): THREE.MeshStandardMaterial => {
  const key = `${color}|${rough}|${JSON.stringify(extra)}`;
  let m = mats.get(key);
  if (!m) {
    m = new THREE.MeshStandardMaterial({ color, roughness: rough, ...extra });
    mats.set(key, m);
  }
  return m;
};

/** ปริซึมสามเหลี่ยม (หลังคาจั่ว): สันหลังคาอยู่ตามแกน x ยาว w, ลึก d (แกน z), สูง h */
function prism(w: number, h: number, d: number): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(-d / 2, 0);
  shape.lineTo(d / 2, 0);
  shape.lineTo(0, h);
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, { depth: w, bevelEnabled: false });
  geo.translate(0, 0, -w / 2);
  geo.rotateY(Math.PI / 2);
  return geo;
}

class Builder {
  readonly root = new THREE.Group();
  box(w: number, h: number, d: number, m: THREE.Material, x: number, y: number, z: number): THREE.Mesh {
    const geo = Math.min(w, h, d) >= 0.1 ? new RoundedBoxGeometry(w, h, d, 1, 0.018) : new THREE.BoxGeometry(w, h, d);
    const mesh = new THREE.Mesh(geo, m);
    mesh.position.set(x, y + h / 2, z); // y = ระดับล่างของกล่อง
    this.root.add(mesh);
    return mesh;
  }
  cyl(rt: number, rb: number, h: number, m: THREE.Material, x: number, y: number, z: number, seg = 14): THREE.Mesh {
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), m);
    mesh.position.set(x, y + h / 2, z);
    this.root.add(mesh);
    return mesh;
  }
  roof(w: number, h: number, d: number, m: THREE.Material, x: number, y: number, z: number): THREE.Mesh {
    const brass = mat('#e4ac54', 0.46, { metalness: 0.32 });
    this.box(w + .04, .05, .064, brass, x, y + h - .019, z);
    for (const sign of [-1, 1]) {
      this.box(w, .045, .034, brass, x, y, z + sign * d * .5);
      this.box(w, .035, .042, m, x, y + h * .5, z + sign * d * .25);
    }
    const mesh = new THREE.Mesh(prism(w, h, d), m);
    mesh.position.set(x, y, z);
    this.root.add(mesh);
    return mesh;
  }
  pyramid(r: number, h: number, m: THREE.Material, x: number, y: number, z: number): THREE.Mesh {
    this.cyl(.012, .055, .135, mat('#d7a457', 0.4), x, y + h * .86, z, 8);
    const mesh = new THREE.Mesh(new THREE.ConeGeometry(r, h, 4), m);
    mesh.rotation.y = Math.PI / 4;
    mesh.position.set(x, y + h / 2, z);
    this.root.add(mesh);
    return mesh;
  }
  /** โคมไฟบนเสา */
  lamp(x: number, z: number, y = 0.1): void {
    this.cyl(0.025, 0.03, 0.55, mat('#2b2d33', 0.5), x, y, z, 8);
    const brass = mat('#ce9946', 0.34, { metalness: 0.48 });
    this.cyl(0.04, 0.064, 0.09, brass, x, y, z, 8);
    this.cyl(0.018, 0.085, 0.07, brass, x, y + 0.64, z, 8);
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.06, 10, 8), mat('#ffe9a8', 0.4, { emissive: new THREE.Color('#ffcf66'), emissiveIntensity: 0.9 }));
    bulb.position.set(x, y + 0.6, z);
    this.root.add(bulb);
  }
  finish(): THREE.Group {
    this.box(1.39, 0.027, 0.03, mat('#d7a457', 0.4, { metalness: 0.42 }), 0, 0.054, 0.498);
    this.root.traverse((o) => {
      o.castShadow = true;
      o.receiveShadow = true;
    });
    return this.root;
  }
}

/** 1) อิฐแดง + หอนาฬิกา (ทางรถไฟเรดดิ้ง) */
function brickStation(): THREE.Group {
  const b = new Builder();
  const brick = mat('#b4502f');
  const slate = mat('#3b3f4a', 0.7);
  const cream = mat('#efe2c2');
  b.box(1.4, 0.1, 1.0, mat('#a8a39a', 0.95), 0, 0, 0); // ชานชาลา
  b.box(1.0, 0.62, 0.62, brick, -0.12, 0.1, -0.12); // ตัวอาคาร
  b.roof(1.12, 0.36, 0.76, slate, -0.12, 0.72, -0.12);
  b.box(0.3, 0.9, 0.3, brick, 0.46, 0.1, -0.2); // หอนาฬิกา
  b.pyramid(0.27, 0.3, slate, 0.46, 1.0, -0.2);
  const face = b.cyl(0.11, 0.11, 0.03, cream, 0.46, 0.68, -0.04, 20);
  face.rotation.x = Math.PI / 2;
  face.position.y = 0.78;
  b.box(0.02, 0.09, 0.02, mat('#2b2d33'), 0.46, 0.74, 0.0); // เข็มนาฬิกา
  b.box(0.1, 0.34, 0.03, mat('#4a2c1a'), -0.12, 0.1, 0.2); // ประตู
  b.box(0.16, 0.16, 0.03, cream, -0.42, 0.34, 0.2);
  b.box(0.16, 0.16, 0.03, cream, 0.18, 0.34, 0.2);
  b.box(0.3, 0.05, 0.2, cream, -0.12, 0.34 + 0.17, 0.22); // กันสาดเล็ก
  b.lamp(-0.62, 0.38);
  b.lamp(0.62, 0.38);
  return b.finish();
}

/** 2) ศาลาหินอ่อนเสาโรมัน (ทางรถไฟเพนซิลเวเนีย) */
function pavilionStation(): THREE.Group {
  const b = new Builder();
  const marble = mat('#ece6d6', 0.6);
  const terra = mat('#b9643c');
  b.box(1.4, 0.1, 1.0, mat('#bdb5a3', 0.9), 0, 0, 0);
  b.box(1.2, 0.07, 0.8, marble, 0, 0.1, 0); // แท่นรอง
  for (const x of [-0.5, -0.17, 0.17, 0.5]) b.cyl(0.055, 0.065, 0.6, marble, x, 0.17, 0.3, 12); // เสาหน้า
  for (const x of [-0.5, 0.5]) b.cyl(0.055, 0.065, 0.6, marble, x, 0.17, -0.3, 12);
  b.box(1.26, 0.07, 0.86, marble, 0, 0.77, 0); // คานหลังคา
  b.roof(1.3, 0.28, 0.9, terra, 0, 0.84, 0); // จั่ว
  b.box(0.7, 0.45, 0.06, mat('#3f7f8a'), 0, 0.17, -0.34); // ผนังหลังสีเขียวน้ำทะเล
  b.box(0.4, 0.07, 0.12, mat('#6a4a2a'), 0, 0.17, -0.2); // ม้านั่ง
  b.lamp(-0.66, 0.4);
  b.lamp(0.66, 0.4);
  return b.finish();
}

/** 3) สถานีไม้ + กันสาดยาว + ถังเก็บน้ำ (ทางรถไฟบีแอนด์โอ) */
function depotStation(): THREE.Group {
  const b = new Builder();
  const wood = mat('#8a5a34');
  const roofGreen = mat('#2f6b4a', 0.7);
  b.box(1.4, 0.1, 1.0, mat('#9a7b55', 0.95), 0, 0, 0);
  b.box(0.9, 0.5, 0.5, wood, -0.2, 0.1, -0.25);
  b.roof(1.0, 0.3, 0.64, roofGreen, -0.2, 0.6, -0.25);
  b.box(0.12, 0.3, 0.03, mat('#3d2412'), -0.2, 0.1, 0.01);
  b.box(0.14, 0.14, 0.03, mat('#e8d9a8'), -0.5, 0.3, 0.01);
  b.box(0.14, 0.14, 0.03, mat('#e8d9a8'), 0.1, 0.3, 0.01);
  // กันสาดยื่นออกมาเหนือชานชาลา + เสา
  const awn = b.box(1.2, 0.04, 0.4, roofGreen, -0.1, 0.62, 0.3);
  awn.rotation.x = 0.12;
  for (const x of [-0.65, 0.4]) b.box(0.05, 0.5, 0.05, wood, x, 0.1, 0.46);
  // ถังเก็บน้ำบนขาสูง ด้านหลังขวา
  for (const [x, z] of [[0.42, -0.4], [0.62, -0.4], [0.42, -0.22], [0.62, -0.22]] as const) b.box(0.035, 0.6, 0.035, wood, x, 0.1, z);
  b.cyl(0.19, 0.19, 0.3, mat('#6b4a2e'), 0.52, 0.7, -0.31, 16);
  b.cyl(0.0, 0.22, 0.16, roofGreen, 0.52, 1.0, -0.31, 16);
  b.box(0.18, 0.14, 0.18, wood, -0.55, 0.1, 0.22); // หีบสัมภาระ
  b.lamp(0.64, 0.4);
  return b.finish();
}

/** 4) กระท่อมหิน + เสาสัญญาณ (ทางรถไฟชอร์ตไลน์) */
function stoneStation(): THREE.Group {
  const b = new Builder();
  const stone = mat('#8d8f94', 0.95);
  const slate = mat('#3f5f8f', 0.7);
  b.box(1.4, 0.1, 1.0, mat('#b3ada0', 0.95), 0, 0, 0);
  b.box(0.8, 0.5, 0.6, stone, -0.18, 0.1, -0.15);
  b.pyramid(0.62, 0.34, slate, -0.18, 0.6, -0.15);
  b.box(0.12, 0.34, 0.1, stone, -0.38, 0.6, -0.25); // ปล่องไฟ
  b.box(0.1, 0.3, 0.03, mat('#5a3a20'), -0.18, 0.1, 0.16);
  b.box(0.14, 0.14, 0.03, mat('#d9e4ef'), -0.46, 0.3, 0.16);
  b.box(0.14, 0.14, 0.03, mat('#d9e4ef'), 0.1, 0.3, 0.16);
  // เสาสัญญาณแขนแดง/เขียว
  b.cyl(0.03, 0.035, 0.95, mat('#2b2d33', 0.5), 0.55, 0.1, 0.2, 8);
  const arm = b.box(0.26, 0.05, 0.02, mat('#d94a3a'), 0.65, 0.92, 0.2);
  arm.rotation.z = -0.35;
  b.box(0.08, 0.08, 0.03, mat('#5fd47a', 0.4, { emissive: new THREE.Color('#2f9f4a'), emissiveIntensity: 0.7 }), 0.55, 0.78, 0.23);
  // ถัง + ลังไม้
  b.cyl(0.1, 0.1, 0.2, mat('#6b4a2e'), -0.6, 0.1, 0.3, 12);
  b.box(0.18, 0.16, 0.18, mat('#a47840'), -0.45, 0.1, 0.38);
  return b.finish();
}

const BUILDERS: Record<number, () => THREE.Group> = { 5: brickStation, 15: pavilionStation, 25: depotStation, 35: stoneStation };

/** สถานีของช่องทางรถไฟ (square = 5 / 15 / 25 / 35): แต่ละช่องหน้าตาไม่เหมือนกัน */
export function buildStation(square: number): THREE.Group {
  return (BUILDERS[square] ?? brickStation)();
}
