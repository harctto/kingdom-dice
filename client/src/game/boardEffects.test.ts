import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Scene, Vector3 } from 'three';
import { BoardEffects } from './boardEffects.ts';
import { TILE_H } from './layout.ts';

test('The dungeon gate sounds once on contact and stays behind on release', () => {
  const scene = new Scene();
  const fx = new BoardEffects(scene);
  const player = new Vector3(-10, TILE_H, 10);
  let sounds = 0;
  const strike = () => { sounds++; };
  fx.prison(0, player, true, true, strike);
  const start = performance.now();
  const gate = scene.getObjectByName('Dungeon-0')!;
  assert.ok(gate.position.y > player.y);
  fx.update(start + 165);
  assert.equal(sounds, 0);
  fx.update(start + 400);
  fx.update(start + 900);
  assert.equal(sounds, 1);
  assert.ok(Math.abs(gate.position.y - TILE_H) < .001);
  fx.prison(0, player, true, false, strike);
  assert.equal(sounds, 1);
  fx.prison(0, player, false, true, strike);
  assert.equal(sounds, 2);
  player.x = 4;
  assert.equal(gate.position.x, -10);
  fx.update(performance.now() + 2000);
  assert.equal(scene.children.length, 0);
  fx.dispose();
});

test('Restoring jail and skipping past a release do not leave a cage or play a delayed clang', () => {
  const scene = new Scene();
  const fx = new BoardEffects(scene);
  const p = new Vector3(0, TILE_H, 0);
  const silent = () => assert.fail('unexpected gate sound');
  fx.prison(2, p, true, false, silent);
  assert.equal(scene.getObjectByName('Dungeon-2')?.position.y, TILE_H);
  fx.prison(2, p, false, false, silent);
  fx.prison(2, p, true, true, silent);
  fx.prison(2, p, false, false, silent);
  fx.update(performance.now() + 2000);
  assert.equal(scene.children.length, 0);
  fx.dispose();
});

test('Round effects and transfers expire without touching player positions', () => {
  const scene = new Scene();
  const fx = new BoardEffects(scene);
  const positions = [new Vector3(1, TILE_H, 1), new Vector3(4, TILE_H, -3)];
  const before = positions.map(p => p.clone());
  const at = (id: number) => positions[id]!;
  for (const id of ['festival', 'boom', 'bandits', 'drought'] as const) {
    fx.cue({ t: 'roundEvent', id, until: 6 }, at);
    fx.cue({ t: 'tradeDone', from: 0, to: 1 }, at);
    fx.update(performance.now() + 315);
    assert.ok(scene.children.length > 0);
    fx.update(performance.now() + 2600);
    assert.equal(scene.children.length, 0);
  }
  assert.deepEqual(positions, before);
  fx.dispose();
});
