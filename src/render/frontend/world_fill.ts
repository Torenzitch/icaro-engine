// Origin: WinQuake/gl_rsurf.c
// The world's part of a pass's fill: what R_DrawWorld does before it draws, and
// R_MirrorChain. viewPassesDraw calls it before each Scene.draw. Core: nothing
// here imports three.

import type { Entity } from "../../sim/entity_types.ts";
import type { Model } from "../../sim/model/types.ts";
import type { Scene, SurfaceList } from "../../platform/ports/scene_port.ts";
import type {
  RenderFrame,
  RenderWorld,
} from "../../platform/ports/view_port.ts";
import { isXRActive } from "../../platform/vid_state.ts";
import { vectorCopy } from "../../sim/mathlib.ts";
import { rLitWaterActive } from "./lightmap.ts";
import { gl_texsort, r_novis, r_worldwalk, rOrigin } from "./refdef.ts";
import { isGlossTexture, r_gloss, r_mirroralpha } from "../shared/cvars.ts";
import { modelorg } from "./view_frustum.ts";
import {
  worldMarkLeaves,
  worldSift,
  type WorldVisState,
  worldWalk,
  worldWalkGloss,
} from "./world_vis.ts";

type Texture = NonNullable<NonNullable<Model["textures"]>[number]>;

/** What the fill reads and writes of the renderer's state (rState). */
export interface WorldFillState extends WorldVisState {
  readonly rWorldEntity: Entity | null;
  /** The world's "window02_1" texture, or -1. */
  readonly mirrortexturenum: number;
  /** r_speeds' count of brush surfaces. */
  cBrushPolys: number;
}

/**
 * True when a mirror pass should run. GLQuake runs it for r_mirroralpha != 1;
 * values above 1 mean nothing, so only < 1 counts. No pass under WebXR.
 */
export function mirrorGate(alpha: number, xrActive: boolean): boolean {
  return xrActive !== true && alpha < 1;
}

/**
 * Picks the mirror's plane, the last walked surface's (GLQuake's chain starts
 * with it), and keeps only the surfaces on it. GLQuake draws every surface of
 * the chain with that plane; here any others stay ordinary world surfaces.
 * @see WinQuake/gl_rsurf.c R_MirrorChain
 */
function mirrorPlaneFill(
  mirror: SurfaceList,
  worldmodel: Model,
  out: Float32Array,
): void {
  const surfaces = worldmodel.surfaces!; // the walk listed some
  const index = mirror.index;
  const planes = worldmodel.planes!;
  const plane = surfaces.plane[index[mirror.count - 1]];
  out[0] = planes.normal[plane * 3];
  out[1] = planes.normal[plane * 3 + 1];
  out[2] = planes.normal[plane * 3 + 2];
  out[3] = planes.dist[plane];

  let kept = 0;
  for (let i = 0; i < mirror.count; i++) {
    if (surfaces.plane[index[i]] === plane) index[kept++] = index[i];
  }
  mirror.count = kept;
}

/**
 * r_gloss: keeps the polished surfaces of the nearest floor under the eye, and
 * gives its plane.
 */
function glossPlaneFill(
  mirror: SurfaceList,
  worldmodel: Model,
  eye: Float32Array,
  out: Float32Array,
): void {
  const { index } = mirror;
  const plane = worldmodel.surfaces!.plane;
  const { normal, dist } = worldmodel.planes!;
  let best = -Infinity;
  for (let i = 0; i < mirror.count; i++) {
    const p = plane[index[i]];
    if (normal[p * 3 + 2] > 0.999 && dist[p] < eye[2] && dist[p] > best) {
      best = dist[p];
    }
  }
  let kept = 0;
  for (let i = 0; i < mirror.count; i++) {
    const p = plane[index[i]];
    if (normal[p * 3 + 2] > 0.999 && dist[p] === best) index[kept++] = index[i];
  }
  mirror.count = kept;
  out[0] = out[1] = 0;
  out[2] = 1;
  out[3] = best;
}

let _glossModel: Model | null = null;
const _gloss = new Set<Texture>();

/** The world's polished textures, found once a map. */
function glossTextures(worldmodel: Model): ReadonlySet<Texture> | null {
  if (_glossModel !== worldmodel) {
    _glossModel = worldmodel;
    _gloss.clear();
    for (const t of worldmodel.textures ?? []) {
      if (t && isGlossTexture(t.name)) _gloss.add(t);
    }
  }
  return _gloss.size > 0 ? _gloss : null;
}

/**
 * Fills the world's visibility and lists for the pass viewSetup has set up,
 * updates the dynamic light of the surfaces it reaches, and adds the static
 * entities it reaches to frame's visedicts. A view that doesn't draw the world
 * (CSQC's VF_DRAWWORLD 0) gets empty lists and leaves the marks as they are.
 * `pvsOrigin` is where the view leaf was found, for a leaf by a liquid's fat
 * PVS: the camera, except in a portal's pass, whose camera is behind the far
 * wall.
 * @see WinQuake/gl_rsurf.c R_DrawWorld
 */
export function worldFill(
  scene: Pick<Scene, "tables">,
  state: WorldFillState,
  frame: RenderFrame,
  world: RenderWorld | null,
  pvsOrigin: Float32Array = rOrigin,
): void {
  const view = scene.tables.view;
  const table = scene.tables.world;
  table.sky.count = 0;
  table.mirror.count = 0;
  // RenderWorld.worldmodel is a getter: read it once
  const worldmodel = world !== null ? world.worldmodel : null;
  if (view.drawworld === false || worldmodel === null) return;

  if (
    worldMarkLeaves(
      worldmodel,
      state,
      pvsOrigin,
      r_novis.value !== 0,
      table.surfaceVisible,
    )
  ) table.visibleChanged = true;

  // frontInit creates the world entity before any frame
  state.rWorldEntity!.model = worldmodel;
  state.rWorldEntity!.frame = 0;
  vectorCopy(view.origin, modelorg);

  const reflects = gl_texsort.value !== 0 &&
    mirrorGate(r_mirroralpha.value, isXRActive());
  const textures = worldmodel.textures;
  // (real mirrors and polish share the pass: with the first on, no polish)
  const gloss = r_gloss.value > 0 && reflects === false && !isXRActive() ?
    glossTextures(worldmodel) :
    null;
  worldWalkGloss(gloss);
  const litWater = rLitWaterActive(worldmodel);
  state.cBrushPolys += r_worldwalk.value === 0 && !reflects ?
    worldSift(worldmodel, state, frame, table, litWater) :
    worldWalk(
      worldmodel,
      state,
      frame,
      table,
      reflects && textures ? textures[state.mirrortexturenum] ?? null : null,
      litWater,
    );
  if (gloss !== null && table.mirror.count > 0) {
    glossPlaneFill(table.mirror, worldmodel, view.origin, view.mirrorPlane);
  } else if (table.mirror.count > 0) {
    mirrorPlaneFill(table.mirror, worldmodel, view.mirrorPlane);
  }
}
