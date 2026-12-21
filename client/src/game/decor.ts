// Island, moat and four roads. All model origins in the library are at ground level.
import * as THREE from 'three';
import { BANK_HEIGHT, buildRiver, REFLECTION_LAYER } from './river.ts';
import { realmModel } from './assets.ts';
import { HALF, SEAT_STYLE } from './layout.ts';

function lcg(seed: number): () => number {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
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
  base.addColorStop(0, '#38724a');
  base.addColorStop(1, '#427e49');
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
  return new THREE.MeshStandardMaterial({ map: tex, bumpMap: tex, bumpScale: 0.65, roughness: 1 });
}

/** ลานหินปูพื้น (cobblestone): ก้อนหินโค้งมน มีเงาขอบ ไฮไลต์ และรอยด่าง */
function stoneMaterial(repeat: number): THREE.MeshStandardMaterial {
  const S = 1024;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const x = c.getContext('2d')!;
  const r = lcg(11);
  x.fillStyle = '#554e47'; // ร่องปูนระหว่างก้อนหิน
  x.fillRect(0, 0, S, S);
  const cell = 128;
  for (let row = 0; row < S / cell; row++) {
    const off = (row & 1) * (cell / 2);
    for (let col = -1; col <= S / cell; col++) {
      const sh = 45 + r() * 12;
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


// One pair of hinged wings per butterfly. Their flight stays over the flower beds.
function gardenFlight(scene: THREE.Scene) {
  const outline = new THREE.Shape();
  outline.moveTo(0, 0);
  outline.bezierCurveTo(.21, -.27, .26, -.035, .125, .022);
  outline.bezierCurveTo(.21, .18, .04, .2, 0, .032);
  outline.closePath();
  const wing = new THREE.ShapeGeometry(outline, 5).rotateX(Math.PI / 2);
  const material = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
  const wings = new THREE.InstancedMesh(wing, material, 16);
  wings.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  const obj = new THREE.Object3D();
  const colors = ['#ffe25d', '#b6f5ff', '#ff8751', '#fff1af'];
  for (let i = 0; i < wings.count; i++) wings.setColorAt(i, new THREE.Color(colors[(i >> 1) % 4]));
  scene.add(wings);
  return (t: number) => {
    for (let i = 0; i < 8; i++) {
      const a = Math.floor(i / 2) * Math.PI / 2, phase = i * 2.37 + t * (.88 + (i % 3) * .1);
      const x = (i % 2 ? 1 : -1) * (5.22 + 1.54 * Math.sin(phase));
      const z = 7.94 + .46 * Math.sin(phase * 2);
      obj.position.set(x*Math.cos(a) + z*Math.sin(a), .9 + .24*Math.cos(phase*3), z*Math.cos(a) - x*Math.sin(a));
      for (let j = 0; j < 2; j++) {
        const side = j ? 1 : -1;
        obj.rotation.set(0, a + phase, j * Math.PI - side * (.62 + .63*Math.sin(t*22+i)), 'YXZ');
        obj.updateMatrix();
        wings.setMatrixAt(2*i+j, obj.matrix);
      }
    }
    wings.instanceMatrix.needsUpdate = true;
  };
}

export async function buildDecor(scene: THREE.Scene) {
  const rnd = lcg(241);
  const sky = skyDome();
  sky.layers.enable(REFLECTION_LAYER);
  scene.add(sky);
  for (const obj of scene.children) if (obj instanceof THREE.Light) obj.layers.enable(REFLECTION_LAYER);
  scene.fog = new THREE.Fog('#bddce5', 68, 153);
  const quay = HALF + 1.9;
  const bank = quay + 6.6;
  const floor = (w: number, d: number, y: number, mat: THREE.Material, x = 0, z = 0) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w,d), mat);
    m.rotation.x = -Math.PI / 2;
    m.position.set(x,y,z);
    m.receiveShadow = true;
    scene.add(m);
  };
  const updateRiver = await buildRiver(scene, quay, bank, grassMaterial(41), stoneMaterial(6), lcg(83));
  const road = dirtMaterial(12);
  const batches = new Map<string, THREE.Matrix4[]>();
  const put = (id: string, x: number, y: number, z: number, angle = 0, scale = 1) => {
    const list = batches.get(id) ?? [];
    list.push(new THREE.Matrix4().makeRotationY(angle)
      .scale(new THREE.Vector3(scale, scale, scale)).setPosition(x,y,z));
    batches.set(id, list);
  };

  // Orient each side in its own local frame. Keep the four gates and bridge mouths clear.
  SEAT_STYLE.forEach(({color}, i) => {
    const a = i * Math.PI / 2, sin = Math.round(Math.sin(a)), cos = Math.round(Math.cos(a));
    const side = (id: string, x: number, z: number, y: number, scale = 1, turn = 0) =>
      put(id, x*cos + z*sin, y, z*cos - x*sin, a + turn, scale);
    side('bridge',0,(bank+quay)/2,-.202);
    side('turret_' + color,quay-.65,quay-.65,-.13,1.33);
    floor(sin ? 69 : 3.3,sin ? 3.3 : 69,BANK_HEIGHT + .015,road,sin*(bank+34.5),cos*(bank+34.5));
    for (const s of [-1,1]) {
      for(let j=0; j<5; j++) side('wall',s*(2.92+j*2.028),quay-.3,-.13,1.02);
      side('lamp',s*1.68,quay-.69,-.13,.94);
      side('lamp',s*1.75,bank+.31,BANK_HEIGHT,1.1);
      for (let k=0; k<4; k++) side('roses',s*(3.2+k*2.22),quay-.99,-.13,.77);
      for (let k=0; k<6; k++) side(k%3===1?'maple':'oak',s*(3.53+k*2.91),bank+1.22+rnd(),BANK_HEIGHT,.68+rnd()*.52,rnd()*3);
      side('home_'+color,s*5.17,bank+5.4,BANK_HEIGHT,2.03,Math.PI+s*.32);
      side('turret_'+color,s*11.67,bank+6.2,BANK_HEIGHT,2);
      // Low parterres around the guilds. Leave the rail axes and roll zone open.
      for (const along of [4.13, 5.44, 6.75]) side('roses',s*along,8.49,.124,.89);
      side('lamp',s*3.27,8.28,.124,.59);
    }
    side('fir',7.96,5.09,.12,.5);
    side('oak',5.11,7.48,.12,.51);
    side('roses',5.47,4.91,.12,.85,Math.PI*.25);
    side('keep_'+color,0,bank+17,BANK_HEIGHT,3.9,Math.PI);
  });

  for(let i=0; i<226; i++){
    const a = rnd() * Math.PI * 2;
    const r = 31 + rnd() * 41;
    const x = Math.cos(a)*r, z = Math.sin(a)*r;
    if (Math.min(Math.abs(x),Math.abs(z)) < 4 || Math.max(Math.abs(x),Math.abs(z)) < bank + 6) continue;
    put(i%7 === 0 ? 'maple' : i%4 === 0 ? 'oak' : 'fir',x,BANK_HEIGHT,z,rnd()*6,1.05+rnd()*1.4);
  }
  for (let i=0; i<40; i++) {
    const a = 2*Math.PI*i/40, r = 66 + rnd()*25;
    put('peak',Math.cos(a)*r,BANK_HEIGHT,Math.sin(a)*r,a,5+rnd()*9);
  }
  // One draw per finish for a whole batch, preserving the library materials.
  await Promise.all([...batches].map(async ([name, placements]) => {
    const source = await realmModel(name);
    source.updateMatrixWorld(true);
    source.traverse(part => {
      if (!(part instanceof THREE.Mesh)) return;
      const batch = new THREE.InstancedMesh(part.geometry,part.material,placements.length);
      placements.forEach((matrix,i) => batch.setMatrixAt(i,matrix.clone().multiply(part.matrixWorld)));
      batch.castShadow = name !== 'peak';
      batch.receiveShadow = true;
      if (!['peak', 'roses'].includes(name)) batch.layers.enable(REFLECTION_LAYER);
      scene.add(batch);
    });
  }));
  const cloud = await realmModel('cloud');
  const clouds = Array.from({length:12}, (_,i) => {
    const o = cloud.clone();
    const a = i * Math.PI / 6;
    o.scale.setScalar(3+rnd()*3);
    o.position.set(Math.cos(a)*69,22+rnd()*8,Math.sin(a)*69);
    o.userData.drift=.25+rnd()*.3;
    scene.add(o);
    return o;
  });
  const butterflies = gardenFlight(scene);
  const update = (t: number, dt: number) => {
    butterflies(t);
    updateRiver(t);
    for (const c of clouds) {
      c.position.x += (c.userData.drift as number) * dt;
      if (c.position.x > 110) c.position.x = -110;
    }
  };
  return Object.assign(update, { dispose: updateRiver.dispose });
}
