import test from 'node:test';
import assert from 'node:assert/strict';
import { Scene } from 'three';
import { TrackExtras } from '../src/world/entities.js';
import { LANE_X } from '../src/world/toon.js';

function ride(pick) {
  const extras = new TrackExtras(new Scene());
  extras.spawnStarLine(1, -4.2, 2);
  extras.spawnStarLine(1, -12.6, 2);
  const rewards = [];
  for (let step = 1; step <= 45; step++) {
    const lane = pick[Math.round(step / 10) - 1] ? 1 : 2;
    extras.update(.02, step*.02, 21, 0, LANE_X[lane], 0, {
      targetLane: lane,
      onStar: (x, y, pair) => rewards.push(pair),
    });
  }
  return rewards;
}

test('each complete line grants one flight', () => {
  assert.deepEqual(ride([true, true, true, true]), [false, true, false, true]);
});
test('a missed star cannot be replaced by one from another line', () => {
  assert.deepEqual(ride([false, true, true, false]), [false, false]);
  assert.deepEqual(ride([true, false, false, true]), [false, false]);
});
