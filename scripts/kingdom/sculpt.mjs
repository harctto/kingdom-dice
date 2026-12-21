// Small mesh workshop for the Kingdom Dice miniatures. Y up, front towards +Z.
import * as T from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { writeFileSync } from 'node:fs';

export { T };
export const pi = Math.PI;
export const gold = '#f5b64c', brass = '#ac6027', iron = '#304058', wood = '#693e2c', ink = '#221931';
export const paints = {
  matte: { roughness: .78 },
  satin: { roughness: .38 },
  metal: { roughness: .3, metalness: .58 },
  gem: { roughness: .18, metalness: .22 },
};
const mats = Object.fromEntries(Object.entries(paints).map(([name, data]) =>
  [name, new T.MeshStandardMaterial({ name, vertexColors: true, ...data })]));

export class Sculpt {
  batches = new Map();
  add(geometry, color, xyz, { rot = [0, 0, 0], scale = [1, 1, 1], finish = 'matte' } = {}) {
    const g = geometry.index ? geometry.toNonIndexed() : geometry;
    g.deleteAttribute('uv');
    g.scale(...scale);
    g.applyMatrix4(new T.Matrix4().makeRotationFromEuler(new T.Euler(...rot)));
    g.translate(...xyz);
    const c = new T.Color(color);
    const n = g.getAttribute('position').count;
    const rgb = new T.BufferAttribute(new Uint8Array(n * 3), 3, true);
    for (let i = 0; i < n; i++) rgb.setXYZ(i, c.r, c.g, c.b);
    g.setAttribute('color', rgb);
    if (!this.batches.has(finish)) this.batches.set(finish, []);
    this.batches.get(finish).push(g);
    return this;
  }
  box(c, p, [w,h,d], opts = {}) {
    return this.add(opts.bevel ? new RoundedBoxGeometry(w,h,d,1,opts.bevel) : new T.BoxGeometry(w,h,d), c, p, opts);
  }
  ball(c, p, radii, opts = {}) {
    return this.add(new T.SphereGeometry(1, opts.n ?? 12, opts.rows ?? 8), c, p, { ...opts, scale:radii });
  }
  drum(c, p, top, base, height, opts = {}) {
    return this.add(new T.CylinderGeometry(top,base,height,opts.n ?? 12,1,false,opts.angle ?? 0), c, p, opts);
  }
  hoop(c, p, r, tube, opts = {}) {
    return this.add(new T.TorusGeometry(r,tube,6,opts.n ?? 16), c, p, opts);
  }
  rod(c, a, b, r, opts = {}) {
    const v = new T.Vector3(...b).sub(new T.Vector3(...a));
    const mid = v.clone().multiplyScalar(.5).add(new T.Vector3(...a));
    const g = new T.CylinderGeometry(opts.tip ?? r,r,v.length(),opts.n ?? 8);
    g.applyQuaternion(new T.Quaternion().setFromUnitVectors(new T.Vector3(0,1,0), v.normalize()));
    return this.add(g,c,mid.toArray(),opts);
  }
  plate(c, points, z, depth, opts = {}) {
    const s = new T.Shape(points.map(([x,y])=>new T.Vector2(x,y)));
    const g = new T.ExtrudeGeometry(s,{depth, bevelEnabled:false});
    return this.add(g,c,[0,0,z],opts);
  }
  // Make several identical parts in different frames without creating extra draw calls.
  put(other, xyz, rot = [0,0,0], scale = 1) {
    const matrix = new T.Matrix4().compose(new T.Vector3(...xyz),
      new T.Quaternion().setFromEuler(new T.Euler(...rot)), new T.Vector3().setScalar(scale));
    for (const [key, list] of other.batches) {
      if (!this.batches.has(key)) this.batches.set(key, []);
      for (const g of list) this.batches.get(key).push(g.clone().applyMatrix4(matrix));
    }
  }
  group(name) {
    const root = new T.Group();
    root.name = name;
    for (const [finish, parts] of this.batches) {
      const geo = mergeVertices(mergeGeometries(parts), .00001);
      const mesh = new T.Mesh(geo, mats[finish]);
      mesh.name = name + '_' + finish;
      root.add(mesh);
    }
    return root;
  }
}

// GLTFExporter uses the browser FileReader interface when packing a binary blob.
globalThis.FileReader ??= class {
  async readAsArrayBuffer(blob) {
    this.result = await blob.arrayBuffer();
    this.onloadend();
  }
};
export async function save(name, root) {
  const data = await new GLTFExporter().parseAsync(root, {binary:true, trs:true});
  writeFileSync(new URL('../../client/public/assets/realm/' + name + '.glb',import.meta.url),Buffer.from(data));
  console.log(name, Math.round(data.byteLength/1024) + ' KiB');
}
