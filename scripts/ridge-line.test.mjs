import assert from 'node:assert/strict';
import test from 'node:test';
import { Vector3 } from 'three';
import { WORLDS } from '../src/data/worlds.js';
import { ridgeLine } from '../src/world/atmosphere.js';

// 镜头位于环形山脊内部。向外翻折的三角面会使同一片坡面相互覆盖，平移时闪烁。
for (const { name, theme } of WORLDS) {
  test(`${name}：山脊的每个三角面均朝向内侧`, () => {
    const { geometry } = ridgeLine(theme);
    const { position } = geometry.attributes;
    const indices = geometry.index.array;
    const a = new Vector3(), b = new Vector3(), c = new Vector3();
    assert.ok(indices.length > 0);
    for (let i = 0; i < indices.length; i += 3) {
      a.fromBufferAttribute(position, indices[i]);
      b.fromBufferAttribute(position, indices[i + 1]);
      c.fromBufferAttribute(position, indices[i + 2]);
      const normal = b.sub(a).cross(c.sub(a));
      assert.ok(normal.dot(a) < 0, `山脊三角面 ${i / 3} 翻转或退化`);
    }
  });
}
