import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';

// Original meshes in assets/realm, built with scripts/kingdom. Animation clips and rig by KayKit (CC0).

const loader = new GLTFLoader();
const cache = new Map<string, Promise<GLTF>>();

export function loadGltf(path: string): Promise<GLTF> {
  let asset = cache.get(path);
  if (!asset) {
    asset = loader.loadAsync(`assets/${path}`);
    cache.set(path, asset);
  }
  return asset;
}

/** Copy the hierarchy only. Geometry and vertex-coloured materials are reused across the board. */
export async function realmModel(name: string): Promise<THREE.Object3D> {
  const library = await loadGltf('realm/kingdom.glb');
  const model = library.scene.getObjectByName(name);
  if (!model) throw new Error(`Missing kingdom model: ${name}`);
  return model.clone();
}

export async function characterModel(name: string): Promise<THREE.Object3D> {
  // The articulated pieces are rigid meshes parented to the original named joints.
  const { scene } = await loadGltf(`realm/${name}.glb`);
  return scene.clone();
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

export function shadowed<T extends THREE.Object3D>(obj: T, cast = true, receive = true): T {
  obj.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) {
      o.castShadow = cast;
      o.receiveShadow = receive;
    }
  });
  return obj;
}
