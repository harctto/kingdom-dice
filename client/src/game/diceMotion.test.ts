import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Object3D, Vector3 } from 'three';
import { diePlayback, dieThrow } from './diceMotion.ts';

function randomStream() {
  let state = 409;
  return () => (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 4294967296;
}

test('All 36 pairs land with the supplied results without crossing the floor or the other die', () => {
  const random = randomStream();
  const faceNormals = [[0, 1, 0], [0, 0, 1], [1, 0, 0], [-1, 0, 0], [0, 0, -1], [0, -1, 0]];
  const size = .94, floor = .124;
  for (let pair = 0; pair < 36; pair++) {
    for (const side of [-1, 1] as const) {
      const face = side === -1 ? pair % 6 : Math.floor(pair / 6);
      const pose = dieThrow(face + 1, side, size, floor, random);
      const die = new Object3D();
      for (let i = 0; i <= 120; i++) {
        pose(die, i / 120);
        assert.ok(side * die.position.x >= size);
        assert.ok(die.position.y >= floor + .5199 * size);
        assert.ok(Math.abs(die.quaternion.length() - 1) < 1e-6);
      }
      const result = new Vector3().fromArray(faceNormals[face]!).applyQuaternion(die.quaternion);
      assert.ok(result.y > .999999);
      assert.ok(Math.abs(die.position.y - (floor + .52 * size)) < 1e-6);
    }
  }
});

test('Playback can drop frames without changing the pose or final result', () => {
  const pose = dieThrow(5, 1, 1, 0, randomStream());
  const regular = new Object3D(), skipped = new Object3D();
  for (let i = 0; i <= 100; i++) {
    pose(regular, i / 100);
    if (i % 25 === 0) {
      pose(skipped, i / 100);
      assert.deepEqual(skipped.position, regular.position);
      assert.deepEqual(skipped.quaternion.toArray(), regular.quaternion.toArray());
    }
  }
});

test('Both dice turn over at least three edges, with each sound at a face contact', () => {
  const random = randomStream();
  for (const ms of [850, 3400]) {
    for (const side of [-1, 1] as const) {
      for (let face = 1; face <= 6; face++) {
        const die = new Object3D();
        const motion = dieThrow(face, side, 1, 0, random);
        const heard: number[] = [];
        const play = diePlayback(motion, ms, strength => heard.push(strength));
        const land = motion.hits.length - 3;
        assert.ok(land >= 3);
        let previous = die.clone();
        motion.hits.forEach(({ at, strength }, i) => {
          play(die, at - .0001);
          assert.equal(heard.length, i);
          play(die, at);
          play(die, at);
          assert.equal(heard.length, i + 1);
          assert.equal(heard[i], strength);
          assert.ok(Math.abs(die.position.y - .52) < 1e-6);
          if (i > 0 && i <= land) {
            assert.ok(Math.abs(previous.quaternion.angleTo(die.quaternion) - Math.PI / 2) < 1e-6);
            assert.ok(previous.position.distanceTo(die.position) > .97);
          }
          previous = die.clone();
        });
        assert.deepEqual(heard, motion.hits.map(hit => hit.strength));
      }
    }
  }
});

test('Low frame rates trigger each strike once and resuming does not replay a backlog', () => {
  for (const ms of [850, 3400]) {
    const motion = dieThrow(4, -1, 1, 0, randomStream());
    const die = new Object3D();
    const heard: number[] = [];
    const play = diePlayback(motion, ms, strength => heard.push(strength));
    for (let frame = 0; frame <= ms * .03; frame++) play(die, frame / (ms * .03));
    play(die, 1);
    assert.deepEqual(heard, motion.hits.map(hit => hit.strength));
    const resumed: number[] = [];
    const skip = diePlayback(motion, ms, strength => resumed.push(strength));
    skip(die, 0);
    skip(die, motion.hits[3]!.at);
    assert.deepEqual(resumed, [motion.hits[3]!.strength]);
  }
});
