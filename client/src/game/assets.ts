import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';

// โมเดล/แอนิเมชันมาจาก KayKit (Kay Lousberg) สัญญาอนุญาต CC0 — ดู public/assets/*/KayKit-*-License.txt

const loader = new GLTFLoader();
const cache = new Map<string, Promise<GLTF>>();

/** path เทียบกับหน้า (base './' ใช้ได้ทั้ง dev และ build) */
export function loadGltf(path: string): Promise<GLTF> {
  let p = cache.get(path);
  if (!p) {
    p = loader.loadAsync(`assets/${path}`).then((g) => {
      g.scene.traverse((o) => {
        const mat = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
        if (!mat) return;
        if (mat.map) {
          // พาเลตต์สีของโมเดล: ไม่ให้เบลอ/แตกตอนซูมไกลหรือมองเฉียง
          mat.map.anisotropy = 16;
          mat.map.generateMipmaps = true;
          mat.map.minFilter = THREE.LinearMipmapLinearFilter;
          mat.map.magFilter = THREE.LinearFilter;
          mat.map.needsUpdate = true;
        }
        mat.envMapIntensity = 0.9;
      });
      return g;
    });
    cache.set(path, p);
  }
  return p;
}

/** โมเดลยุคกลาง (hex pack) clone ใหม่ทุกครั้ง แต่ใช้ material ร่วมกัน */
export async function hexModel(name: string): Promise<THREE.Object3D> {
  const g = await loadGltf(`hex/${name}.gltf`);
  return g.scene.clone(true);
}

export async function characterModel(name: string): Promise<THREE.Object3D> {
  const g = await loadGltf(`chars/${name}.glb`);
  return SkeletonUtils.clone(g.scene);
}

let clipCache: Promise<Map<string, THREE.AnimationClip>> | null = null;

/** คลิปแอนิเมชันของ rig Medium (ใช้กับตัวละครทุกตัวเพราะ skeleton เดียวกัน) */
export function animationClips(): Promise<Map<string, THREE.AnimationClip>> {
  clipCache ??= Promise.all(['General', 'MovementBasic', 'Simulation'].map((n) => loadGltf(`anims/Rig_Medium_${n}.glb`))).then((all) => {
    const m = new Map<string, THREE.AnimationClip>();
    for (const g of all) for (const c of g.animations) m.set(c.name, c);
    return m;
  });
  return clipCache;
}

/** ย่อ/ขยายให้ footprint (x,z) ใหญ่สุด = size และวางให้ฐานอยู่ที่ y=0 กึ่งกลาง x,z */
export function fit(obj: THREE.Object3D, size: number): THREE.Group {
  const box = new THREE.Box3().setFromObject(obj);
  const dim = box.getSize(new THREE.Vector3());
  const k = size / Math.max(dim.x, dim.z, 0.0001);
  obj.scale.multiplyScalar(k);
  const b2 = new THREE.Box3().setFromObject(obj);
  const c = b2.getCenter(new THREE.Vector3());
  obj.position.x -= c.x;
  obj.position.z -= c.z;
  obj.position.y -= b2.min.y;
  const g = new THREE.Group();
  g.add(obj);
  return g;
}

export function shadowed<T extends THREE.Object3D>(obj: T, cast = true, receive = false): T {
  obj.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) {
      o.castShadow = cast;
      o.receiveShadow = receive;
    }
  });
  return obj;
}
