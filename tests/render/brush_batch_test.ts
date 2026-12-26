// Entities that stand still share a draw (src/render/brush_batch.ts).

import { assert, assertEquals } from "@std/assert";
import * as THREE from "three";
import { BrushBatch } from "../../src/render/brush_batch.ts";

function triangles(count: number, z: number): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  const set = (name: string, size: number, data: Float32Array | Int16Array) =>
    geometry.setAttribute(name, new THREE.BufferAttribute(data, size));
  const n = count * 3;
  const position = new Float32Array(n * 3);
  for (let v = 0; v < n; v++) position.set([v, 1, z], v * 3);
  set("position", 3, position);
  set("uv", 2, new Float32Array(n * 2).fill(z));
  set("uv1", 2, new Float32Array(n * 2));
  geometry.setAttribute(
    "lmStyles",
    new THREE.BufferAttribute(new Uint8Array(n * 4), 4),
  );
  set("layerPage", 2, new Int16Array(n * 2).fill(z));
  return geometry;
}

Deno.test("a brush batch draws the slots shown this view, in the world's space", () => {
  const batch = new BrushBatch(30, new THREE.MeshBasicMaterial());
  const at = (x: number) => new THREE.Matrix4().makeTranslation(x, 0, 0);
  const a = batch.addGroup(triangles(1, 5), at(100));
  const b = batch.addGroup(triangles(2, 6), at(200));
  assertEquals([a, b], [0, 1]);
  const { position, uv, layerPage } = batch.geometry.attributes;
  assertEquals([position.getX(1), position.getY(1), position.getZ(1)], [
    101,
    1,
    5,
  ]);
  assertEquals([position.getX(3), uv.getX(3)], [200, 6]);
  assertEquals((layerPage as THREE.BufferAttribute).array[2 * 3], 6);
  assert(batch.fits(21));
  assert(batch.fits(22) === false);

  const drawn = () => {
    batch.onBeforeRender();
    const { index, drawRange } = batch.geometry;
    return [...index!.array.slice(0, drawRange.count)];
  };
  batch.begin();
  assertEquals(batch.visible, false);
  batch.show(b);
  assertEquals(batch.visible, true);
  assertEquals(drawn(), [3, 4, 5, 6, 7, 8]);
  batch.show(a);
  assertEquals(drawn(), [0, 1, 2, 3, 4, 5, 6, 7, 8]);
  // the same ones again: the index isn't uploaded
  const { version } = batch.geometry.index!;
  batch.begin();
  batch.show(a);
  batch.show(b);
  drawn();
  assertEquals(batch.geometry.index!.version, version);
  batch.begin();
  batch.show(a);
  assertEquals(drawn(), [0, 1, 2]);

  batch.place(a, triangles(1, 5), at(300));
  assertEquals(position.getX(0), 300);
  assertEquals(position.getX(3), 200);
});
