import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { NAME_MAX } from '../shared/constants.ts';
import { BOT_NAME_POOL, pickBotName } from './botNames.ts';

describe('bot names', () => {
  it('every pool name looks like a real username: short enough, no "bot" in it, no markup characters', () => {
    for (const n of BOT_NAME_POOL) {
      assert.ok(n.length >= 2 && n.length <= NAME_MAX, `${n} has bad length ${n.length}`);
      assert.ok(!/bot/i.test(n), `${n} contains "bot"`);
      assert.ok(!/[<>]/.test(n), `${n} contains markup characters`);
      assert.equal(n, n.trim());
    }
  });

  it('the pool has no duplicates (case-insensitive) and is big enough for many rooms', () => {
    const keys = new Set(BOT_NAME_POOL.map((n) => n.toLowerCase()));
    assert.equal(keys.size, BOT_NAME_POOL.length);
    assert.ok(BOT_NAME_POOL.length >= 40);
  });

  it('never returns a name that is already taken (ignoring case), picking at random from the rest', () => {
    const taken = ['kai', 'MINTZ', 'Aom'];
    for (let i = 0; i < BOT_NAME_POOL.length; i++) {
      const n = pickBotName(taken, () => i % 5);
      assert.ok(!taken.map((t) => t.toLowerCase()).includes(n.toLowerCase()), `${n} was taken`);
    }
    // ตัวสุ่มต่างกัน → ได้ชื่อต่างกัน (สุ่มจริง ไม่ใช่เรียงตามลำดับ)
    assert.notEqual(pickBotName([], () => 0), pickBotName([], (n) => n - 1));
  });

  it('keeps names unique when asked repeatedly for the same room, even with a real player using a pool name', () => {
    for (let round = 0; round < 200; round++) {
      const seats: string[] = ['Kai']; // ผู้เล่นจริงใช้ชื่อซ้ำกับชุดชื่อ
      for (let i = 0; i < 3; i++) seats.push(pickBotName(seats));
      assert.equal(new Set(seats.map((s) => s.toLowerCase())).size, 4, seats.join(','));
    }
  });

  it('still returns a unique, valid name when the whole pool is taken', () => {
    const taken: string[] = [...BOT_NAME_POOL];
    for (let i = 0; i < 20; i++) {
      const n = pickBotName(taken);
      assert.ok(n.length >= 1 && n.length <= NAME_MAX, `${n} has bad length`);
      assert.ok(!taken.map((t) => t.toLowerCase()).includes(n.toLowerCase()), `${n} duplicated`);
      taken.push(n);
    }
  });
});
