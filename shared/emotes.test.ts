import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { BOT_EMOTE_MIN, botReaction } from './emotes.ts';

describe('botReaction', () => {
  const always = () => 0; // ผ่านโอกาสเสมอ เลือกตัวแรก
  const never = (n: number) => n - 1;
  const bots = (ids: number[]) => (id: number) => ids.includes(id);

  it('a bot that collects big rent cheers', () => {
    const r = botReaction([{ t: 'pay', from: 0, to: 1, amount: BOT_EMOTE_MIN, reason: 'rent' }], bots([1]), always);
    assert.deepEqual(r, { by: 1, e: 'hunter_rich' });
  });

  it('a bot that pays big rent is sad', () => {
    const r = botReaction([{ t: 'pay', from: 2, to: 0, amount: 400, reason: 'rent' }], bots([2]), always);
    assert.deepEqual(r, { by: 2, e: 'hunter_pay' });
  });

  it('small payments, humans only, or a failed chance roll send nothing', () => {
    assert.equal(botReaction([{ t: 'pay', from: 0, to: 1, amount: BOT_EMOTE_MIN - 1, reason: 'rent' }], bots([1]), always), null);
    assert.equal(botReaction([{ t: 'pay', from: 0, to: 1, amount: 500, reason: 'rent' }], bots([]), always), null);
    assert.equal(botReaction([{ t: 'pay', from: 0, to: 1, amount: 500, reason: 'rent' }], bots([1]), never), null);
  });

  it('another bot reacts when someone goes bankrupt', () => {
    const r = botReaction([{ t: 'bankrupt', player: 0, to: 3 }], bots([0, 3]), always);
    assert.deepEqual(r, { by: 3, e: 'knight_gg' });
  });
});
