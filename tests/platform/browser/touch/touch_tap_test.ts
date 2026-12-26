// @ts-nocheck: the fake page is untyped
import { assertEqual } from "../../../support/assert.ts";
import { byId, withTouchControls } from "../../../support/touch_input.ts";
import { touchPort } from "../../../../src/platform/ports/touch_port.ts";

const pressed = () => {
  const s = touchPort.inAttack.state;
  touchPort.inAttack.state = 0;
  return (s & 3) !== 0;
};

Deno.test("touch_tap 0: FIRE as it was, a tap on the view is nothing", () =>
  withTouchControls({}, ({ touched }) => {
    pressed();
    touched.downOn(1, "touch-fire");
    assertEqual(pressed(), true);
    touched.up(1);
    pressed();
    touched.down(2, 340, 200);
    touched.up(2);
    assertEqual(pressed(), false);
  }));

Deno.test("touch_tap 1: FIRE on the lift, and not after a drag", () =>
  withTouchControls({ touch_tap: "1" }, ({ touch, touched }) => {
    pressed();
    touched.downOn(1, "touch-fire");
    assertEqual(pressed(), false, "not yet");
    touched.up(1);
    assertEqual(pressed(), true, "as it lifts");
    const [x, y] = touched.centre("touch-fire");
    touched.downOn(1, "touch-fire");
    touched.move(1, x - 60, y);
    touched.up(1);
    assertEqual(pressed(), false, "dragged");
    assertEqual(touch.touchGetLookDelta().yaw > 0, true, "it looked");
    touched.downOn(1, "touch-fire");
    touched.cancel(1);
    assertEqual(pressed(), false, "taken away");
    touched.down(2, 340, 200);
    touched.up(2);
    assertEqual(pressed(), false, "the view is only for looking");
  }));

Deno.test("touch_tap 2: a tap on the view is FIRE, a thumb on the stick isn't", () =>
  withTouchControls({ touch_tap: "2" }, ({ touched }) => {
    pressed();
    touched.down(1, 340, 200); // the look area
    touched.up(1);
    assertEqual(pressed(), true);
    touched.down(1, 240, 200); // the stick's side, by the middle
    touched.up(1);
    assertEqual(pressed(), true);
    touched.down(1, 100, 380); // where the thumb rests
    touched.up(1);
    assertEqual(pressed(), false);
    touched.down(1, 340, 200);
    touched.move(1, 380, 200);
    touched.up(1);
    assertEqual(pressed(), false, "a drag");
  }));

Deno.test("touch_jump 0 hides JUMP", () =>
  withTouchControls({ touch_jump: "0" }, ({ body, touch }) => {
    touch.touchFrame();
    assertEqual(byId(body, "touch-jump").style.display, "none");
  }));
