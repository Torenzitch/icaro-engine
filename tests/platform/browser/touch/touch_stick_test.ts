// @ts-nocheck: the fake page is untyped
import { assert, assertEqual, assertNear } from "../../../support/assert.ts";
import { byId, withTouchControls } from "../../../support/touch_input.ts";

// On a 640x480 page at touch_size 1 the stick's radius is 60, and its side of
// the screen is left of x 288

Deno.test("stick: floating stays where the thumb landed, and rests as a hint", () =>
  withTouchControls({ touch_stick: "0" }, ({ body, touch, touched }) => {
    const base = byId(body, "touch-stick");
    touched.down(1, 150, 300);
    touched.move(1, 150, 200);
    assertNear(touch.touchGetMoveInput().forward, 1, 1e-9, "full forward");
    assertEqual(touch.touchGetMoveInput().run, true, "running");
    assertEqual(base.style.transform, "translate(90px,240px)", "base stays");
    // 80 px back is still above where the thumb landed
    touched.move(1, 150, 280);
    assertEqual(touch.touchGetMoveInput().forward > 0, true, "still forward");
    touched.up(1);
    assertEqual(touch.touchGetMoveInput().forward, 0, "stopped");
    assertEqual(base.style.transform, "translate(48px,288px)", "rests");
    assert(Number(base.style.opacity) > 0, "faintly");
  }));

Deno.test("stick: trailing follows past the rim, so a reversal answers at once", () =>
  withTouchControls({ touch_stick: "1" }, ({ body, touch, touched }) => {
    touched.down(1, 150, 300);
    touched.move(1, 150, 200);
    assertEqual(
      byId(body, "touch-stick").style.transform,
      "translate(90px,200px)",
      "the base followed, the thumb on its rim",
    );
    touched.move(1, 150, 280);
    assertEqual(touch.touchGetMoveInput().forward < 0, true, "backward");
  }));

Deno.test("stick: fixed stays at its place wherever the thumb lands", () =>
  withTouchControls({ touch_stick: "2" }, ({ body, touch, touched }) => {
    const base = byId(body, "touch-stick");
    const at = base.style.transform;
    assertEqual(at, "translate(48px,288px)", "shown at rest");
    assertEqual(Number(base.style.opacity) > 0, true, "faintly");
    // Its centre is (108, 348): a thumb above it moves at once
    touched.down(1, 108, 280);
    assertNear(touch.touchGetMoveInput().forward, 1, 1e-9, "full forward");
    touched.move(1, 250, 348);
    assertNear(touch.touchGetMoveInput().right, 1, 1e-9, "full right");
    assertEqual(base.style.transform, at, "the base stays");
  }));

Deno.test("stick: touch_stick_straight walks straight near ahead and back, with no step beyond", () =>
  withTouchControls(
    { touch_stick: "0", touch_stick_straight: "12" },
    ({ touch, touched }) => {
      const at = (degrees) => {
        const a = degrees * Math.PI / 180;
        touched.move(1, 150 + 60 * Math.sin(a), 300 - 60 * Math.cos(a));
        const { forward, right } = touch.touchGetMoveInput();
        return { forward, right };
      };
      touched.down(1, 150, 300);
      for (const [degrees, forward] of [[0, 1], [10, 1], [-11, 1], [170, -1]]) {
        const got = at(degrees);
        assertNear(got.right, 0, 1e-9, `straight at ${degrees}`);
        assertNear(got.forward, forward, 1e-9, `full speed at ${degrees}`);
      }
      assertEqual(at(13).right > 0 && at(13).right < 0.05, true, "eases in");
      assertEqual(at(-45).right < -0.5, true, "a diagonal is one");
      assertNear(at(90).right, 1, 1e-9, "sideways is sideways");
      assertNear(at(90).forward, 0, 1e-9, "and nothing else");
    },
  ));
