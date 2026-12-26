// Origin: Icaro
// Batches of brush entities that stand still: the props of a map share a few
// materials (brush_meshes.ts BrushJoinedGroup), and one that has kept its pose
// for some draws has its triangles copied, in world space, into a buffer its
// material's others are in too. A room of a hundred props is then a few draws,
// where each prop was one or more: on a phone the draws are what a frame's time
// goes on.
//
// The buffers hold still: a prop that moves is drawn by itself again
// (brush_draw.ts rDrawBrushModel) until it settles, and only the index, which
// names the props shown, is rewritten as they come and go. What is out of the
// view stays in the index (INSTANCE_OUT), so turning round rewrites nothing.
//
// Not batched: an entity with liquids, sky or a texture that animates, a
// translucent, additive or tinted one, and one only reflections show.

import * as THREE from "three";
import { ENTALPHA_DEFAULT, ENTALPHA_ONE } from "../sim/limits.ts";
import {
  INSTANCE_ADDITIVE,
  INSTANCE_MIRROR_ONLY,
  INSTANCE_VIEWMODEL,
  type InstanceTable,
} from "../platform/ports/scene_port.ts";
import type { BrushJoinedGroup, BrushModelMeshes } from "./brush_meshes.ts";
import type { DrawCache } from "./draw_cache.ts";
import { rLightStylesAttribute } from "./lightmap.ts";
import { r_brushbatch } from "./shared/cvars.ts";
import { rSetStatic } from "./surface_state.ts";

/** The vertices a batch has room for; a model with more has one to itself. */
const BATCH_VERTICES = 24000;
/** Draws in one pose before an entity joins, and again once it has moved. */
const SETTLES = 4;
const SETTLES_AGAIN = 60;
/** The vertices copied in a view, so that a new room's don't all come at once. */
const PLACED_A_VIEW = 6000;
let _placed = 0;

const _euler = new THREE.Euler(0, 0, 0, "ZYX");
const _quaternion = new THREE.Quaternion();
const _position = new THREE.Vector3();
const _scale = new THREE.Vector3();
const _matrix = new THREE.Matrix4();
const _vertex = new THREE.Vector3();

/** One buffer of settled entities' triangles, one draw. */
export class BrushBatch
  extends THREE.Mesh<THREE.BufferGeometry, THREE.Material> {
  /** for tools/browser/perf.js's census */
  readonly isWorldBatch = true;
  readonly #capacity: number;
  /** each slot's first vertex, and after the last one the vertex count */
  readonly #first: number[] = [0];
  /** by slot: in this view, and in the index */
  readonly #wanted: number[] = [];
  readonly #shown: number[] = [];
  readonly #index: THREE.BufferAttribute;

  constructor(vertices: number, material: THREE.Material) {
    super(new THREE.BufferGeometry(), material);
    this.#capacity = vertices;
    const { geometry } = this;
    const add = (name: string, attribute: THREE.BufferAttribute) =>
      geometry.setAttribute(name, attribute);
    add(
      "position",
      new THREE.BufferAttribute(new Float32Array(vertices * 3), 3),
    );
    add("uv", new THREE.BufferAttribute(new Float32Array(vertices * 2), 2));
    add("uv1", new THREE.BufferAttribute(new Float32Array(vertices * 2), 2));
    add("lmStyles", rLightStylesAttribute(new Uint8Array(vertices * 4)));
    add(
      "layerPage",
      new THREE.BufferAttribute(new Int16Array(vertices * 2), 2, true),
    );
    this.#index = new THREE.BufferAttribute(new Uint32Array(vertices), 1);
    geometry.setIndex(this.#index);
    geometry.setDrawRange(0, 0);
    this.frustumCulled = false;
    this.visible = false;
  }

  /** Whether `vertices` more fit. */
  fits(vertices: number): boolean {
    return this.#first[this.#first.length - 1] + vertices <= this.#capacity;
  }

  /** Copies a group in, in the pose `matrix`, and returns its slot. */
  addGroup(group: THREE.BufferGeometry, matrix: THREE.Matrix4): number {
    const slot = this.#wanted.length;
    const first = this.#first[slot];
    for (const name of ["uv", "uv1", "lmStyles", "layerPage"]) {
      const from = group.attributes[name] as THREE.BufferAttribute;
      const to = this.geometry.attributes[name] as THREE.BufferAttribute;
      to.array.set(from.array, first * to.itemSize);
      to.addUpdateRange(first * to.itemSize, from.array.length);
      to.needsUpdate = true;
    }
    this.#first.push(first + group.attributes.position.count);
    this.#wanted.push(0);
    this.#shown.push(0);
    this.place(slot, group, matrix);
    return slot;
  }

  /** Moves a slot's group to the pose `matrix`. */
  place(
    slot: number,
    group: THREE.BufferGeometry,
    matrix: THREE.Matrix4,
  ): void {
    const from = group.attributes.position.array;
    const to = this.geometry.attributes.position as THREE.BufferAttribute;
    const start = this.#first[slot] * 3;
    for (let i = 0; i < from.length; i += 3) {
      _vertex.set(from[i], from[i + 1], from[i + 2]).applyMatrix4(matrix)
        .toArray(to.array, start + i);
    }
    to.addUpdateRange(start, from.length);
    to.needsUpdate = true;
  }

  /** A new view: nothing is in it yet. */
  begin(): void {
    this.visible = false;
    this.#wanted.fill(0);
  }

  show(slot: number): void {
    this.#wanted[slot] = 1;
    this.visible = true;
  }

  override onBeforeRender(): void {
    const wanted = this.#wanted, shown = this.#shown;
    let same = true;
    for (let i = 0; i < wanted.length; i++) {
      if (shown[i] === wanted[i]) continue;
      shown[i] = wanted[i];
      same = false;
    }
    if (same) return;
    const index = this.#index.array;
    let at = 0;
    for (let i = 0; i < shown.length; i++) {
      if (shown[i] === 0) continue;
      for (let v = this.#first[i]; v < this.#first[i + 1]; v++) index[at++] = v;
    }
    this.geometry.setDrawRange(0, at);
    this.#index.clearUpdateRanges();
    this.#index.addUpdateRange(0, at);
    this.#index.needsUpdate = true;
  }
}

/** What a render key's record keeps of its place in the batches. */
export class BrushSettled {
  meshes: BrushModelMeshes | null = null;
  /** origin, angles and scale at the last draw, and the draws since it moved */
  readonly pose = new Float32Array(7).fill(NaN);
  still = 0;
  settles = SETTLES;
  /** one of each a joined group, once it has settled the first time */
  batches: BrushBatch[] = [];
  slots: number[] = [];
  /** the batches hold it in `pose` */
  placed = false;
}

const _batches = new Map<THREE.Material, BrushBatch[]>();

function batchFor(
  material: THREE.Material,
  vertices: number,
  scene: THREE.Scene,
): BrushBatch {
  let batches = _batches.get(material);
  if (batches === undefined) _batches.set(material, batches = []);
  let batch = batches.find((b) => b.fits(vertices));
  if (batch === undefined) {
    batch = rSetStatic<BrushBatch>(
      new BrushBatch(Math.max(BATCH_VERTICES, vertices), material),
    );
    batches.push(batch);
  }
  if (batch.parent !== scene) scene.add(batch);
  return batch;
}

/** Whether row `row` can be in a batch, whatever its pose. */
function batchable(
  t: InstanceTable,
  row: number,
  cache: DrawCache,
  meshes: BrushModelMeshes,
): boolean {
  const alpha = t.alpha[row];
  return r_brushbatch.value !== 0 &&
    (alpha === ENTALPHA_DEFAULT || alpha === ENTALPHA_ONE) &&
    t.colormod[row] === 0 && cache.entalphaApplied === false &&
    (t.flags[row] &
        (INSTANCE_ADDITIVE | INSTANCE_MIRROR_ONLY | INSTANCE_VIEWMODEL)) ===
      0 &&
    meshes.joined.length !== 0 && meshes.solid.length === 0 &&
    meshes.liquids.length === 0 && meshes.sky.length === 0;
}

/**
 * Shows the brush entity of row `row` in its batches, and returns true, or
 * false when it has to be drawn by itself: it can't be batched, or hasn't stood
 * still for long enough.
 */
export function brushBatchDraw(
  t: InstanceTable,
  row: number,
  cache: DrawCache,
  meshes: BrushModelMeshes | null,
  materialOf: (group: BrushJoinedGroup) => THREE.Material,
  scene: THREE.Scene | null,
): boolean {
  if (scene === null || meshes === null) return false;
  if (batchable(t, row, cache, meshes) === false) return false;

  let own = cache.brushSettled;
  if (own === null || own.meshes !== meshes) {
    own = cache.brushSettled = new BrushSettled();
    own.meshes = meshes;
  }
  const { pose } = own;
  const o3 = row * 3;
  let moved = pose[6] !== t.scale[row];
  for (let i = 0; i < 3; i++) {
    if (pose[i] !== t.origin[o3 + i]) moved = true;
    if (pose[i + 3] !== t.angles[o3 + i]) moved = true;
    pose[i] = t.origin[o3 + i];
    pose[i + 3] = t.angles[o3 + i];
  }
  pose[6] = t.scale[row];
  if (moved) {
    if (own.placed) own.settles = SETTLES_AGAIN;
    own.placed = false;
    own.still = 0;
    return false;
  }

  if (own.placed === false) {
    if (++own.still < own.settles || _placed >= PLACED_A_VIEW) return false;
    // as rDrawBrushModel turns it: "stupid quake bug", about its origin
    _euler.set(
      pose[5] * (Math.PI / 180),
      pose[3] * (Math.PI / 180),
      pose[4] * (Math.PI / 180),
    );
    _matrix.compose(
      _position.set(pose[0], pose[1], pose[2]),
      _quaternion.setFromEuler(_euler),
      _scale.setScalar(pose[6]),
    );
    for (let g = 0; g < meshes.joined.length; g++) {
      const group = meshes.joined[g];
      _placed += group.geometry.attributes.position.count;
      if (g < own.slots.length) {
        own.batches[g].place(own.slots[g], group.geometry, _matrix);
        continue;
      }
      const batch = batchFor(
        materialOf(group),
        group.geometry.attributes.position.count,
        scene,
      );
      own.batches.push(batch);
      own.slots.push(batch.addGroup(group.geometry, _matrix));
    }
    own.placed = true;
  }

  for (let g = 0; g < own.slots.length; g++) own.batches[g].show(own.slots[g]);
  return true;
}

/** A new view: the batches are empty until its entities are drawn. */
export function brushBatchBegin(): void {
  _placed = 0;
  for (const batches of _batches.values()) {
    for (const batch of batches) batch.begin();
  }
}

/** clearWorld: frees every batch. The materials are brush_draw.ts's. */
export function brushBatchDispose(): void {
  for (const batches of _batches.values()) {
    for (const batch of batches) {
      batch.removeFromParent();
      batch.geometry.dispose();
    }
  }
  _batches.clear();
}
