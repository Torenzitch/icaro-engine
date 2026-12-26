/// <reference lib="dom" />
// Origin: Icaro
// touch_tap: a finger that came and went without moving is a press of FIRE

import { touchPort } from "../../ports/touch_port.ts";
import { touch_tap } from "./touch_cvars.ts";
import { haptic } from "./touch_dom.ts";

const TAP_PX = 14; // further than this from where it landed, it is a drag
const TAP_MS = 350; // on the view, longer than this is a thumb at rest
const VIEW_FROM = 0.25; // of the width, from either side: where a tap is on the view

interface Finger {
  x: number;
  y: number;
  t: number;
  dragged: boolean;
}
const fingers = new Map<number, Finger>();

export function tapDown(e: PointerEvent): void {
  fingers.set(e.pointerId, {
    x: e.clientX,
    y: e.clientY,
    t: e.timeStamp,
    dragged: false,
  });
}

export function tapMove(e: PointerEvent): void {
  const f = fingers.get(e.pointerId);
  if (f === undefined) return;
  if (Math.hypot(e.clientX - f.x, e.clientY - f.y) > TAP_PX) f.dragged = true;
}

function press(): void {
  touchPort.inAttack.state |= 2; // down for the next move, and up again
  haptic(12);
}

/** The finger lifted off FIRE (touch_tap 1 and 2) */
export function tapButton(id: number): void {
  if (fingers.get(id)?.dragged === false) press();
}

/** A finger is gone, and with e null it was lost. view: it held the stick or the view */
export function tapLift(
  id: number,
  e: PointerEvent | null,
  view: boolean,
): void {
  const f = fingers.get(id);
  fingers.delete(id);
  if (f === undefined || e === null || !view || touch_tap.value !== 2) return;
  if (f.dragged || e.timeStamp - f.t > TAP_MS) return;
  if (Math.abs(f.x / window.innerWidth - 0.5) > 0.5 - VIEW_FROM) return;
  press();
}
