import * as THREE from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';
import { realmModel, shadowed } from './assets.ts';

export const REFLECTION_LAYER = 1;
const LEVEL = -.52;
export const BANK_HEIGHT = -.31;
const TAU = 2 * Math.PI;
const SEGMENTS = 512;

// Sample both shorelines on the same rays so the ground, waves and shallows meet.
function shoreline(angle: number, quay: number, bank: number) {
  const x = Math.sin(angle), z = Math.cos(angle);
  const a = Math.max(Math.abs(x), Math.abs(z)), b = Math.min(Math.abs(x), Math.abs(z));
  // Smooth sections of masonry between the round tower foundations.
  const corner = quay - .65;
  const delta = 1.33 ** 2 - (corner * (a - b)) ** 2;
  const tower = delta > 0 ? corner * (a + b) + Math.sqrt(delta) : 0;
  const pier = (quay + .17 + .12 * Math.cos(angle * 24)) / a;
  const inner = Math.max(tower, Math.min(pier, corner * Math.SQRT2));
  // Hold the bank still under each bridge, meander between the gates.
  const bend = THREE.MathUtils.smoothstep(b * bank, 1.9, 5.2);
  const radius = bank / (a ** 5 + b ** 5) ** .2;
  const outer = radius - .27 + bend * (-.87 + 1.2 * Math.cos(angle * 9 + .65)
    + .65 * Math.sin(angle * 17) + .26 * Math.cos(angle * 32) + .11 * Math.sin(angle * 61));
  return { x, z, inner, outer };
}
type Ray = ReturnType<typeof shoreline>;

// A ring of strips, ordered from island to woodland. Water UVs give actual edge
// distances in world units. Land UVs stay planar even at bends in the bank.
function surface(rays: Ray[], rows: number, profile: (r: Ray, row: number) => [number, number],
  material: THREE.Material, tileSize?: number) {
  const vertices: number[] = [], uv: number[] = [], triangles: number[] = [];
  for (const r of rays) {
    for (let j = 0; j < rows; j++) {
      const [radius, y] = profile(r, j);
      vertices.push(radius * r.x, y, radius * r.z);
      if (tileSize) uv.push(.5 + radius * r.x / tileSize, .5 - radius * r.z / tileSize);
      else uv.push(radius - r.inner, r.outer - radius);
    }
  }
  for (let i = 0; i < rays.length; i++) {
    for (let j = 0; j < rows - 1; j++) {
      const a = i * rows + j, b = ((i + 1) % rays.length) * rows + j;
      triangles.push(a, a + 1, b, b, a + 1, b + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(triangles);
  g.computeVertexNormals();
  const mesh = new THREE.Mesh(g, material);
  mesh.receiveShadow = true;
  return mesh;
}

// Keep the standard light, environment and shadow passes. Waves displace the mesh,
// and the same phase functions supply the slopes for moving reflections.
function waterMaterial(time: THREE.Uniform<number>, boats: THREE.Vector2[], mirror: Reflector) {
  const mat = new THREE.MeshStandardMaterial({ roughness: .19, metalness: .09, envMapIntensity: .58 });
  const common = `
    uniform float riverTime;
    uniform mat4 riverMatrix;
    uniform sampler2D riverReflection;
    varying vec2 riverXZ;
    varying vec2 bankDist;
    vec3 ripples(vec2 p) {
      vec3 phase = vec3(dot(p,vec2(1.7,.63)),dot(p,vec2(-.92,2.36)),dot(p,vec2(3.8,-2.7)))
                 + riverTime * vec3(-1.61,1.94,-2.72);
      vec3 amp = vec3(.046,.029,.015);
      vec3 slope = cos(phase) * amp;
      return vec3(dot(sin(phase),amp), dot(slope,vec3(1.7,-.92,3.8)),dot(slope,vec3(.63,2.36,-2.7)));
    }
  `;
  mat.onBeforeCompile = shader => {
    shader.uniforms.riverTime = time;
    shader.uniforms.riverReflection = { value: mirror.getRenderTarget().texture };
    shader.uniforms.riverMatrix = (mirror.material as THREE.ShaderMaterial).uniforms.textureMatrix!;
    shader.uniforms.boatXZ = { value: boats };
    shader.vertexShader = common + shader.vertexShader.replace('#include <begin_vertex>', `
      #include <begin_vertex>
      bankDist = uv;
      riverXZ = position.xz;
      transformed.y += ripples(riverXZ).x * smoothstep(-.08,.85,min(uv.x,uv.y));
    `);
    shader.fragmentShader = common + 'uniform vec2 boatXZ[4];\n' + shader.fragmentShader
      .replace('#include <color_fragment>', `
        #include <color_fragment>
        vec2 p = riverXZ;
        vec3 wave = ripples(p);
        vec2 flow = p + wave.zy * .54 + vec2(sin(.84*p.y + riverTime),cos(p.x - .81*riverTime)) * .3;
        vec2 fine = sin(flow.xy * vec2(7.,8.) + flow.yx * vec2(3.,-3.) + riverTime*vec2(1.9,-2.1));
        vec2 gradientXZ = wave.yz + .036 * fine;
        float edge = min(bankDist.x,bankDist.y);
        float depth = smoothstep(-.3,2.9,edge + wave.x * 3.);
        vec3 turquoise = mix(vec3(.065,.52,.395),vec3(.004,.151,.245),depth);
        float glimmer = smoothstep(.92,1.,.5 + .25*(fine.x + fine.y)) * smoothstep(.0,.09,wave.x);
        turquoise += vec3(.18,.29,.22) * glimmer * (1. - depth*.77);
        float surf = edge + wave.x * 1.48 + fine.x*.022;
        float foam = 1. - smoothstep(.012,.125,surf);
        foam += .53*(1.-smoothstep(.0,.049,abs(surf-.27))) * smoothstep(-.4,.5,fine.y);
        for(int i=0;i<4;i++) {
          vec2 offset = p - boatXZ[i];
          float r = length(offset);
          float phase = r*13. - riverTime*3.5;
          float falloff = 1.-smoothstep(.38,1.84,r);
          foam += .23 * smoothstep(.79,1.,sin(phase + wave.x*5.)) * falloff;
          gradientXZ += .085 * cos(phase)*falloff * offset/max(.01,r);
        }
        diffuseColor.rgb = mix(turquoise,vec3(.62,.89,.86),clamp(foam,0.,.85));
      `)
      .replace('#include <opaque_fragment>', `
        vec4 proj = riverMatrix * vec4(riverXZ.x,-riverXZ.y,0.,1.);
        vec2 coords = proj.xy/proj.w + (mat3(viewMatrix)*vec3(gradientXZ.x,0.,gradientXZ.y)).xy*.035;
        vec3 reflected = texture2D(riverReflection, clamp(coords,.001,.999)).rgb;
        float fresnel = 1. - max(0.,dot(normalize(vViewPosition),normal));
        float strength = (.21 + .52 * fresnel * fresnel) * (1.-clamp(foam,0.,1.));
        outgoingLight = mix(outgoingLight,reflected*vec3(.75,.93,1.),strength);
        #include <opaque_fragment>
      `)
      .replace('#include <normal_fragment_begin>', `
        #include <normal_fragment_begin>
        normal = normalize(mat3(viewMatrix) * vec3(-gradientXZ.x,1.,-gradientXZ.y));
      `);
  };
  return mat;
}

export async function buildRiver(scene: THREE.Scene, quay: number, bank: number,
  grass: THREE.Material, stones: THREE.Material, random: () => number) {
  const rays = Array.from({ length: SEGMENTS }, (_, i) => shoreline(TAU * i / SEGMENTS, quay, bank));
  const time = new THREE.Uniform(0);
  const boatXZ = Array.from({ length: 4 }, () => new THREE.Vector2());
  const soil = new THREE.MeshStandardMaterial({ color: '#b59862', roughness: 1 });
  const wall = new THREE.MeshStandardMaterial({ color: '#786462' });
  // The reflection pass only sees scenery near the river, never the board,
  // post effects or water itself. Reuse its texture between updates.
  const mirror = new Reflector(new THREE.PlaneGeometry(1, 1), {
    textureWidth: window.innerWidth < 900 ? 320 : 640, textureHeight: 384, multisample: 0,
  });
  mirror.rotation.x = -Math.PI / 2;
  mirror.position.y = LEVEL;
  mirror.updateMatrixWorld();
  const water = waterMaterial(time, boatXZ, mirror);
  const channel = surface(rays, 33, (r, j) => [
    THREE.MathUtils.lerp(r.inner - .12, r.outer + .12, j / 32), LEVEL,
  ], water);
  channel.name = 'Moat';
  let sampled = -1;
  channel.onBeforeRender = (renderer, world, camera, geometry, material, group) => {
    if (time.value - sampled < 1 / 24) return;
    sampled = time.value;
    mirror.getReflectionCamera(camera).layers.set(REFLECTION_LAYER);
    mirror.onBeforeRender(renderer, world, camera, geometry, material, group);
  };
  scene.add(
    channel,
    surface(rays, 2, (r, j) => [j * r.inner, -.134], stones, quay * 2),
    surface(rays, 2, (r, j) => [r.inner + j * .085, -.134 - j * .74], wall, 4),
    surface(rays, 2, (r, j) => [r.outer - .31 + j * .6, j ? BANK_HEIGHT : -.77], soil, 4),
    surface(rays, 2, (r, j) => [j ? 300 : r.outer + .29, BANK_HEIGHT], grass, 400),
  );

  // Stones, rushes and lily flowers follow the actual contour, clear of bridge approaches.
  const rock = new THREE.DodecahedronGeometry(1, 0);
  const colors = ['#756f60', '#a69576', '#817d68', '#71685f'];
  const rockBatch = new THREE.InstancedMesh(rock, new THREE.MeshStandardMaterial(), 280);
  const dummy = new THREE.Object3D();
  let count = 0;
  const [reeds, lilies, boat] = await Promise.all([realmModel('reeds'), realmModel('lilies'), realmModel('skiff')]);
  // Both plant models have one merged material. Keep the entire bank to two plant draws.
  const plants = (source: THREE.Object3D) => {
    const part = source.children[0] as THREE.Mesh;
    const batch = new THREE.InstancedMesh(part.geometry, part.material, 72);
    batch.count = 0;
    scene.add(batch);
    return batch;
  };
  const rushes = plants(reeds), flowers = plants(lilies);
  flowers.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  const pads: THREE.Object3D[] = [];
  for (let i = 0; i < 72; i++) {
    const a = (i + random() * .61) * TAU / 72;
    const r = shoreline(a, quay, bank);
    if (Math.min(Math.abs(r.x), Math.abs(r.z)) * r.inner < 2.35) continue;
    const inside = i % 3 === 0;
    const start = inside ? r.inner : r.outer;
    const direction = inside ? 1 : -1;
    for (let n = 0; n < 3; n++) {
      const d = start + direction * (.07 + random() * .4);
      const size = .18 + random() * .52;
      dummy.position.set(d * r.x + r.z * n * .42, LEVEL - .04, d * r.z - r.x * n * .42);
      dummy.rotation.set(random() * .35, a + random() * 2, random() * .21);
      dummy.scale.set(size, size * (.44 + random() * .55), size * .83);
      dummy.updateMatrix();
      rockBatch.setMatrixAt(count, dummy.matrix);
      rockBatch.setColorAt(count++, new THREE.Color(colors[i % colors.length]));
    }
    const plant = new THREE.Object3D();
    const d = start + direction * (inside ? 1.08 : .55);
    plant.position.set(r.x * d - r.z * .44, LEVEL, r.z * d + r.x * .44);
    plant.scale.setScalar(.7 + random() * .6);
    plant.rotation.y = a;
    if (inside) pads.push(plant);
    else {
      plant.updateMatrix();
      rushes.setMatrixAt(rushes.count++, plant.matrix);
    }
  }
  flowers.count = pads.length;
  rockBatch.count = count;
  rockBatch.castShadow = rockBatch.receiveShadow = true;
  rockBatch.layers.enable(REFLECTION_LAYER);
  scene.add(rockBatch);

  const fleet = boatXZ.map((_, i) => {
    const skiff = shadowed(boat.clone());
    skiff.name = 'Skiff' + i;
    skiff.scale.setScalar(.91);
    skiff.rotation.order = 'YXZ';
    skiff.traverse(part => part.layers.enable(REFLECTION_LAYER));
    scene.add(skiff);
    return skiff;
  });
  const update = (t: number) => {
    time.value = t;
    fleet.forEach((skiff, i) => {
      const phase = t * .19 + i * 2.1;
      const angle = i * Math.PI / 2 + (i % 2 ? .43 : -.44) + .156 * Math.sin(phase);
      const r = shoreline(angle, quay, bank);
      const radius = (r.inner + r.outer) / 2 + .24 * Math.sin(phase * 2);
      const x = r.x * radius, z = r.z * radius;
      boatXZ[i]!.set(x, z);
      skiff.position.set(x, LEVEL + .048 * Math.sin(1.7*x + .63*z - 1.61*t) - .025, z);
      skiff.rotation.set(.054 * Math.sin(2.1*t+i), i * Math.PI / 2 + 1.57 + .23*Math.cos(phase), .084*Math.sin(1.61*t+i));
    });
    pads.forEach((pad, i) => {
      const { x, z } = pad.position;
      pad.position.y = LEVEL + .035 + .046*Math.sin(1.7*x + .63*z - 1.61*t)
        + .029*Math.sin(-.92*x + 2.36*z + 1.94*t) + .015*Math.sin(3.8*x - 2.7*z - 2.72*t);
      pad.rotation.x = .053 * Math.sin(t * 2 + i);
      pad.updateMatrix();
      flowers.setMatrixAt(i, pad.matrix);
    });
    flowers.instanceMatrix.needsUpdate = true;
  };
  return Object.assign(update, {
    dispose() {
      flowers.dispose();
      rushes.dispose();
      rockBatch.dispose();
      mirror.dispose();
      mirror.geometry.dispose();
    },
  });
}
