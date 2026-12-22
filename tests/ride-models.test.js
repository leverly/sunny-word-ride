import test from 'node:test';
import assert from 'node:assert/strict';
import { Group, MeshBasicMaterial } from 'three';
import { buildNeckerchief } from '../src/world/rideFit.js';
import { RainbowTrail } from '../src/world/rainbowTrail.js';
import { StarFlight, wings } from '../src/world/starFlight.js';
import { makeProp } from '../src/world/props.js';
import { buildPet } from '../src/world/pets.js';
import { getPetCfg } from '../src/data/customization.js';

test('两位玩家的翅膀共享静态模型，收放姿态与计时各自独立', () => {
  const flight = new StarFlight();
  const other = new StarFlight();
  const token = wings(.52);
  const rider = { bikeBody: new Group(), riderGroup: new Group() };
  rider.riderGroup.position.y = 1;
  flight.collectPair();
  flight.update(.2, 1, rider, false);
  assert.equal(flight.pair.parent, rider.bikeBody);
  assert.equal(flight.pair.visible, true);
  assert.equal(other.pair.visible, false);
  const [left, right] = flight.pair.children;
  assert.equal(left.geometry, token.children[0].geometry);
  assert.equal(left.geometry, other.pair.children[0].geometry);
  assert.equal(left.rotation.z, -right.rotation.z);
  assert.equal(token.children[0].rotation.z, 0);
  flight.update(.1, 2, rider, true);
  const angle = left.rotation.z;
  flight.update(.1, 3, rider, true);
  assert.equal(angle, left.rotation.z);
  flight.update(2, 5, rider, false);
  assert.equal(flight.pair.visible, false);
});

test('围巾固定在领口且尾端随风摆动', () => {
  const scarf = buildNeckerchief(new MeshBasicMaterial());
  const pos = scarf.mesh.geometry.attributes.position;
  const anchor = pos.array.slice(0, 15);
  const tip = pos.array.slice(-15);
  scarf.update(3, 1, -.28);
  assert.deepEqual(pos.array.slice(0, 15), anchor);
  assert.notDeepEqual(pos.array.slice(-15), tip);
  assert.ok(pos.array.every(Number.isFinite));
});

test('松树和蘑菇屋各合批为一件模型', () => {
  for (const kind of ['pine', 'mushroomPost']) {
    const prop = makeProp(kind);
    assert.equal(prop.children.length, 1);
    assert.ok(prop.children[0].geometry.attributes.position.array.every(Number.isFinite));
  }
});

test('小星星默认睁眼，欢呼表情独立于普通眨眼', () => {
  const pet = buildPet(getPetCfg('star'));
  assert.equal(pet.smileEyes.visible, false);
  assert.equal(pet.blinkEyes.length, 2);
});

test('跳跃彩带沿两侧延伸，落地后淡出，重开不会残留', () => {
  const trail = new RainbowTrail(new Group());
  const rider = { jumpY: 2, jumpVy: 8, hoverHeight: 0, lean: -.3 };
  trail.update(.016, rider, 18, false);
  assert.equal(trail.mesh.visible, true);
  const pos = trail.mesh.geometry.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    assert.ok(Math.abs(pos.getX(i)) > .18);
    assert.ok(pos.getY(i) > 0);
    assert.ok(pos.getZ(i) < 4);
  }
  rider.jumpY = rider.jumpVy = 0;
  for (let i = 0; i < 30; i++) trail.update(1/60, rider, 18, false);
  assert.equal(trail.mesh.visible, false);
  trail.update(.016, rider, 18, true);
  assert.equal(trail.mesh.visible, true);
  trail.reset();
  assert.equal(trail.mesh.visible, false);
});
