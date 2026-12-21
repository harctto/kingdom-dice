import { Quaternion, Vector3, type Object3D } from 'three';

// Local travel is +Z. Dimensions are measured in die widths.
const UP = new Vector3(0, 1, 0);
const AXLE = new Vector3(1, 0, 0);
const FORWARD = new Vector3(0, 0, 1);
const FACES = [UP, FORWARD, AXLE, new Vector3(-1, 0, 0), new Vector3(0, 0, -1), new Vector3(0, -1, 0)];
const QUARTER = Math.PI / 2;
const HALF = .52;
const ROUND = .105;
const EDGE = HALF - ROUND;
const STRIDE = 2 * EDGE + ROUND * QUARTER;

// A rounded cube pivots about a corner while the bevel rolls along the table.
// Integrating the height over the angle gives the no-slip travel of its centre.
const travel = (a: number) => EDGE * (Math.sin(a) + 1 - Math.cos(a)) + ROUND * a;
const height = (a: number) => EDGE * (Math.cos(a) + Math.sin(a)) + ROUND;

interface Impact {
  at: number;
  strength: number;
}

export function dieThrow(face: number, side: -1 | 1, size: number, floor: number, random = Math.random) {
  // Build backwards from the supplied top face. Each throw has a separate
  // approach, rebound and rhythm, but the last face never needs correcting.
  const turns = random() < .5 ? 3 : 4;
  const yaw = -side * (.16 + .24 * random());
  const aim = new Quaternion().setFromAxisAngle(UP, yaw);
  const label = new Quaternion().setFromUnitVectors(FACES[face - 1]!, UP);
  const endX = side * (1.06 + .33 * random());
  const endZ = .17 + .73 * random();
  const lift = 1.08 + .42 * random();
  const spin = 2.24 + random() * .94;
  const cant = side * (.24 + random() * .53);
  const runUp = 1.03 + .29 * random();
  const hop = .35 + .2 * random();
  const tip = .19 + .13 * random();
  const drop = .163 + (side > 0 ? .037 : 0) + .032 * random();
  const rebound = drop + .132 + .044 * random();
  const finish = .93 + .067 * random();
  const land = finish - .135 - .025 * random();
  const hits: Impact[] = [{ at: drop, strength: 1 }, { at: rebound, strength: .76 }];
  for (let i = 1; i < turns; i++) {
    const u = i / (turns - 1);
    // Successive edges take longer to cross as the die loses energy.
    hits.push({ at: rebound + (land - rebound) * (.72 * u + .28 * u * u), strength: .74 - .36 * u });
  }
  const rock = land + .62 * (finish - land);
  hits.push({ at: rock, strength: .22 }, { at: finish, strength: .105 });

  const rotation = new Quaternion();
  const pose = (die: Object3D, progress: number) => {
    let z = 0, y = HALF, angle = 0, tilt = 0;
    if (progress < drop) {
      const u = progress / drop;
      angle = -turns * QUARTER - spin * (1 - u);
      tilt = cant * (1 - u);
      z = -turns * STRIDE - runUp * (1 - u);
      y += (1 - u) * (lift + 1.18 * u);
    } else if (progress < rebound) {
      // A short ballistic hop carries the first full turn onto the next face.
      const u = (progress - drop) / (rebound - drop);
      angle = (u - turns) * QUARTER;
      z = (u - turns) * STRIDE;
      y += 4 * hop * u * (1 - u);
      tilt = -.18 * cant * Math.sin(Math.PI * u);
    } else if (progress < land) {
      let i = 1;
      while (progress >= hits[i + 1]!.at) i++;
      const u = (progress - hits[i]!.at) / (hits[i + 1]!.at - hits[i]!.at);
      // Slow near the balance point, then accelerate onto the next face.
      const a = u * QUARTER + (.044 + .055 * i / turns) * Math.sin(2 * Math.PI * u);
      angle = (i - turns) * QUARTER + a;
      z = (i - turns) * STRIDE + travel(a);
      y = height(a);
    } else if (progress < finish) {
      const first = progress < rock;
      const u = first ? (progress - land) / (rock - land) : (progress - rock) / (finish - rock);
      const a = tip * (first ? 1 : .3) * 4 * u * (1 - u);
      angle = first ? a : -a;
      z = Math.sign(angle) * travel(a);
      y = height(a);
    }
    die.quaternion.copy(aim)
      .multiply(rotation.setFromAxisAngle(FORWARD, tilt))
      .multiply(rotation.setFromAxisAngle(AXLE, angle))
      .multiply(label);
    die.position.set(0, y, z).applyQuaternion(aim);
    die.position.x += endX;
    die.position.z += endZ;
    die.position.multiplyScalar(size);
    die.position.y += floor;
  };
  return Object.assign(pose, { hits });
}

// Cross each contact once on the animation clock. When a tab resumes, discard
// stale contacts instead of playing the whole throw in a single frame.
export function diePlayback(motion: ReturnType<typeof dieThrow>, ms: number, impact: (strength: number) => void) {
  let next = 0;
  return (die: Object3D, progress: number) => {
    motion(die, progress);
    let latest: Impact | undefined;
    while (next < motion.hits.length && motion.hits[next]!.at <= progress) latest = motion.hits[next++];
    if (latest && (progress - latest.at) * ms <= 65) impact(latest.strength);
  };
}
