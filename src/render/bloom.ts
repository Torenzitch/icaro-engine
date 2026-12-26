// Origin: Icaro
// r_bloom: bright parts of the view glow. The view is halved five times
// (post_process.ts's target, the first step keeping only what is bright), then
// added back up from the smallest with a tent filter, and gamma.ts mixes the
// result into the picture. Off by default: no original engine has it.

import * as THREE from "three";
import { NodeMaterial, RenderTarget } from "three/webgpu";
import {
  Fn,
  max,
  positionLocal,
  smoothstep,
  texture,
  uniform,
  uv,
  vec2,
  vec3,
  vec4,
} from "three/tsl";
import { vidState } from "../platform/vid_state.ts";

/** How strong the glow is; 0 is off and costs nothing. */
export const r_bloom = {
  name: "r_bloom",
  string: "0",
  value: 0,
  archive: true,
};
/** How bright (linear, 0 to 1) a pixel must be to start to glow. */
export const r_bloom_threshold = {
  name: "r_bloom_threshold",
  string: "0.55",
  value: 0.55,
  archive: true,
};
/** 1 smooths the jagged edges of the view (FXAA). */
export const r_fxaa = {
  name: "r_fxaa",
  string: "0",
  value: 0,
  archive: true,
};

/** How much darker the corners of the view are, 0 to 1. */
export const r_vignette = {
  name: "r_vignette",
  string: "0",
  value: 0,
  archive: true,
};

/**
 * How much the view is graded as a photograph is, 0 to 1: a soft curve, a
 * little blue in the shadows and gold in the lights, and richer colour.
 */
export const r_grade = {
  name: "r_grade",
  string: "0",
  value: 0,
  archive: true,
};

const LEVELS = 5;

function makePass(kind: "bright" | "down" | "up") {
  const source = texture(new THREE.Texture(), uv().flipY());
  const texel = uniform(new THREE.Vector2());
  const threshold = uniform(0.5);
  const material = new NodeMaterial();
  material.depthTest = false;
  material.depthWrite = false;
  material.toneMapped = false;
  material.fog = false;
  if (kind === "up") {
    material.transparent = true;
    material.blending = THREE.CustomBlending;
    material.blendEquation = THREE.AddEquation;
    material.blendSrc = THREE.OneFactor;
    material.blendDst = THREE.OneFactor;
  }
  material.vertexNode = vec4(positionLocal.xy, 0.0, 1.0);
  material.fragmentNode = Fn(() => {
    const at = uv().flipY();
    const tap = (x: number, y: number) =>
      source.sample(at.add(texel.mul(vec2(x, y)))).rgb;
    if (kind === "up") {
      const sum = tap(-1, -1).add(tap(1, -1)).add(tap(-1, 1)).add(tap(1, 1))
        .add(tap(0, -1).add(tap(0, 1)).add(tap(-1, 0)).add(tap(1, 0)).mul(2))
        .add(tap(0, 0).mul(4)).div(16);
      return vec4(sum, 1.0);
    }
    const sum = tap(-1, -1).add(tap(1, -1)).add(tap(-1, 1)).add(tap(1, 1))
      .div(4).toVar();
    if (kind === "bright") {
      const top = max(sum.r, max(sum.g, sum.b));
      sum.mulAssign(smoothstep(threshold, threshold.add(0.4), top));
    }
    return vec4(max(sum, vec3(0.0)), 1.0);
  })();
  return { material, source, texel, threshold };
}

type Pass = ReturnType<typeof makePass>;

interface Bloom {
  scene: THREE.Scene;
  camera: THREE.OrthographicCamera;
  mesh: THREE.Mesh;
  bright: Pass;
  down: Pass[];
  up: Pass[];
}

let bloom: Bloom | null = null;
let targets: RenderTarget[] = [];

function create(): Bloom {
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  mesh.frustumCulled = false;
  const scene = new THREE.Scene();
  scene.add(mesh);
  // a pass for each step, as each has a texture of its own bound
  const down: Pass[] = [], up: Pass[] = [];
  for (let i = 1; i < LEVELS; i++) {
    down.push(makePass("down"));
    up.push(makePass("up"));
  }
  return {
    scene,
    camera: new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1),
    mesh,
    bright: makePass("bright"),
    down,
    up,
  };
}

function resize(width: number, height: number): void {
  const w = Math.max(1, width >> 1), h = Math.max(1, height >> 1);
  if (targets.length > 0 && targets[0].width === w && targets[0].height === h) {
    return;
  }
  rBloomContextRestored();
  for (let i = 0; i < LEVELS; i++) {
    targets.push(
      new RenderTarget(Math.max(1, w >> i), Math.max(1, h >> i), {
        type: THREE.HalfFloatType,
        format: THREE.RGBAFormat,
        colorSpace: THREE.ColorManagement.workingColorSpace as THREE.ColorSpace,
        depthBuffer: false,
        stencilBuffer: false,
        generateMipmaps: false,
        minFilter: THREE.LinearFilter,
        magFilter: THREE.LinearFilter,
      }),
    );
  }
}

/** Draws the view's glow and gives its texture, or null while r_bloom is 0. */
export function rBloom(view: THREE.Texture): THREE.Texture | null {
  const r = vidState.renderer;
  const image = view.image as { width: number; height: number };
  if (!(r_bloom.value > 0) || r === null || !(image.width > 1)) return null;
  if (bloom === null) bloom = create();
  resize(image.width, image.height);

  const b = bloom;
  const autoClear = r.autoClear;
  const draw = (
    pass: Pass,
    source: THREE.Texture,
    w: number,
    h: number,
    to: RenderTarget,
  ) => {
    pass.source.value = source;
    pass.texel.value.set(1 / w, 1 / h);
    b.mesh.material = pass.material;
    r.setRenderTarget(to);
    r.render(b.scene, b.camera);
  };
  r.autoClear = false;
  b.bright.threshold.value = r_bloom_threshold.value;
  draw(b.bright, view, image.width, image.height, targets[0]);
  for (let i = 1; i < LEVELS; i++) {
    const s = targets[i - 1];
    draw(b.down[i - 1], s.texture, s.width, s.height, targets[i]);
  }
  for (let i = LEVELS - 1; i > 0; i--) {
    const s = targets[i];
    draw(b.up[i - 1], s.texture, s.width, s.height, targets[i - 1]);
  }
  r.setRenderTarget(null);
  r.autoClear = autoClear;
  return targets[0].texture;
}

/** Frees the targets: another size, or after a GPU context restore. */
export function rBloomContextRestored(): void {
  for (const t of targets) t.dispose();
  targets = [];
}
