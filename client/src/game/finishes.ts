import * as THREE from 'three';

// One transparent decal for the whole lawn. Keep the centre clear for rolling dice.
export function courtInlay(size: number): THREE.Mesh {
  const c = document.createElement('canvas');
  c.width = c.height = 1024;
  const x = c.getContext('2d')!;
  x.translate(512, 512);
  const circle = (r: number) => {
    x.beginPath();
    x.arc(0, 0, r, 0, Math.PI * 2);
  };
  const gold = '#f6d689';
  const shadow = '#37251c';
  // Shaded perimeter and narrow inlaid brass edging.
  for (let i = 0; i < 4; i++) {
    const edge = x.createLinearGradient(0, -512, 0, -470);
    edge.addColorStop(0, '#0c1917aa');
    edge.addColorStop(1, '#0c191700');
    x.fillStyle = edge;
    x.fillRect(-512, -512, 1024, 42);
    x.rotate(Math.PI / 2);
  }
  x.strokeStyle = '#eacc8188';
  x.lineWidth = 3;
  x.strokeRect(-500, -500, 1000, 1000);
  // Staggered flagstones leading to the bridges and to the four guilds.
  const stone = ['#dec798be', '#e6dabaac', '#b9b194bf', '#cebe9fc9'];
  for (let i = 0; i < 8; i++) {
    const diagonal = i % 2 === 1;
    const rows = diagonal ? 10 : 9;
    for (let j = 0; j < rows; j++) {
      const stagger = j % 2 === 0;
      const count = stagger ? 2 : 3;
      const width = diagonal ? 64 : 90;
      for (let k = 0; k < count; k++) {
        const left = k === 0 ? 0 : (k - (stagger ? 0 : .5)) / 2;
        const right = k === count - 1 ? 1 : left + (k === 0 && !stagger ? .25 : .5);
        x.beginPath();
        x.roundRect((left - .5) * width + 1, -272 - j * 28, (right - left) * width - 2, 25, 4);
        x.fillStyle = stone[(k + 3 * j + i) % stone.length]!;
        x.fill();
        x.strokeStyle = '#251f1f44';
        x.lineWidth = 1.5;
        x.stroke();
      }
    }
    x.rotate(Math.PI / 4);
  }
  // A tessellated stone rim and a deep teal rolling surface.
  for (let i = 0; i < 48; i++) {
    x.beginPath();
    x.arc(0, 0, 272, .005, Math.PI / 24 - .005);
    x.arc(0, 0, 244, Math.PI / 24 - .005, .005, true);
    x.closePath();
    x.fillStyle = stone[i % 4]!;
    x.fill();
    x.rotate(Math.PI / 24);
  }
  const felt = x.createRadialGradient(0, 0, 0, 0, 0, 244);
  felt.addColorStop(0, '#16596a');
  felt.addColorStop(.7, '#0a4658');
  felt.addColorStop(.72, '#103148');
  felt.addColorStop(1, '#112439');
  x.fillStyle = felt;
  circle(244);
  x.fill();
  for (const [radius, width] of [[241, 10], [222, 3], [172, 5], [153, 2]] as const) {
    circle(radius);
    x.strokeStyle = shadow;
    x.lineWidth = width + 3;
    x.stroke();
    x.strokeStyle = gold;
    x.lineWidth = width;
    x.stroke();
  }
  for (let i = 0; i < 48; i++) {
    x.fillStyle = gold;
    if (i % 6 === 0) {
      const tip = i % 12 === 0 ? 306 : 269;
      for (const side of [-1, 1]) {
        x.beginPath();
        x.moveTo(0, -175);
        x.lineTo(side * 26, -218);
        x.lineTo(0, -tip);
        x.closePath();
        x.fillStyle = side === 1 ? '#ba873e' : gold;
        x.fill();
        x.lineWidth = 2;
        x.strokeStyle = shadow;
        x.stroke();
      }
    } else {
      x.fillRect(-2, -211, 4, 18);
    }
    x.rotate(Math.PI / 24);
  }
  // Crown, echoed by the title screen.
  x.fillStyle = '#e0b45d78';
  x.strokeStyle = shadow;
  x.lineWidth = 3;
  const crown = new Path2D('M-87 -42 L-42 -6 L0 -75 L42 -6 L87 -42 L69 38 H-69 Z M-68 49 H68 V65 H-68 Z');
  x.stroke(crown);
  x.fill(crown);
  for (const [cx, cy] of [[-88, -48], [0, -79], [88, -48]] as const) {
    x.beginPath();
    x.arc(cx, cy, 9, 0, Math.PI * 2);
    x.fill();
  }
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(size, size),
    new THREE.MeshStandardMaterial({ map, roughness: 0.8, transparent: true, opacity: 0.83, depthWrite: false }));
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = 0.124;
  mesh.receiveShadow = true;
  mesh.renderOrder = -2;
  return mesh;
}

// Soft contact shadows remain attached to miniature bases in the sun and shade.
let contact: THREE.Mesh | undefined;
export function groundShade(width: number, depth = width): THREE.Mesh {
  if (!contact) {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const x = c.getContext('2d')!;
    const grad = x.createRadialGradient(32, 32, 0, 32, 32, 32);
    grad.addColorStop(0, '#100b06cf');
    grad.addColorStop(0.55, '#100b0699');
    grad.addColorStop(1, '#100b0600');
    x.fillStyle = grad;
    x.fillRect(0, 0, 64, 64);
    contact = new THREE.Mesh(new THREE.PlaneGeometry(), new THREE.MeshBasicMaterial({
      map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false,
    }));
    contact.rotation.x = -Math.PI / 2;
    contact.position.y = 0.014;
    contact.renderOrder = -1;
  }
  const shade = contact.clone();
  shade.scale.set(width, depth, 1);
  return shade;
}

export function tokenBase(color: string): THREE.Group {
  const base = new THREE.Group();
  const brass = new THREE.MeshStandardMaterial({ color: '#dcab50', metalness: 0.54, roughness: 0.32 });
  const enamel = new THREE.MeshStandardMaterial({ color, roughness: 0.28, metalness: 0.15 });
  const rim = new THREE.Mesh(new THREE.CylinderGeometry(0.43, 0.46, 0.075, 32), brass);
  rim.position.y = 0.044;
  const top = new THREE.Mesh(new THREE.CylinderGeometry(0.37, 0.4, 0.045, 32), enamel);
  top.position.y = 0.098;
  base.add(groundShade(1.36), rim, top);
  return base;
}
