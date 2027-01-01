// Origin: WinQuake/gl_screen.c
// The console height: how far the console is down, its slide, and drawing
// it or the notify lines

import {
  con_enginemenu,
  conCheckResize,
  conDrawConsole,
  conDrawNotify,
} from "../../console/console.ts";
import { host_timescale } from "../../host/frame_cvars.ts";
import { cl, cls } from "../../client/session.ts";
import { gameClientState } from "../../host/game_client.ts";
import { scrState } from "../screen_state.ts";
import { hostTiming } from "../../sim/frame_clock.ts";
import { conState } from "../../console/console_state.ts";
import { keyState } from "../../console/keys/key_state.ts";
import {
  key_console,
  key_game,
  key_message,
} from "../../platform/key_codes.ts";
import { ca_connected, SIGNONS } from "../../host/client_port.ts";
import { localServer, localServerLink } from "../../host/local_server.ts";
import { sysError } from "../../platform/sys.ts";
import { drawFill } from "../primitives.ts";
import { scr_conspeed, scr_loadconsole } from "./cvars.ts";
import { _vid } from "./view_size.ts";

/** @see WinQuake/gl_screen.c scr_conlines */
let scrConlines = 0; // lines of console to display

/** Seconds a game may be gone before it counts as stopped, not as starting again */
const STOPPED_SECONDS = 3;
let played = false; // a level has been up on this page
let goneSince = 0; // when the game was first seen gone; 0 while it is there

/**
 * Icaro: with the engine's own console and menu shut (con_enginemenu 0), a game
 * that ends (a server that failed, a level that couldn't load) would leave the
 * player in front of the full-screen console, with nothing to press. The page
 * says that it stopped instead, and offers to start again.
 */
function scrCheckStopped(there: boolean): void {
  if (con_enginemenu.value !== 0) return;
  if (there) played = true;
  if (
    there || !played || cls.state === ca_connected || localServer().active ||
    localServerLink()?.spawning === true
  ) {
    goneSince = 0;
  } else if (goneSince === 0) {
    goneSince = hostTiming.realtime;
  } else if (hostTiming.realtime - goneSince > STOPPED_SECONDS) {
    played = false;
    goneSince = 0;
    sysError("The game ended by itself");
  }
}

let clearconsole = 0;
let clearnotify = 0;

/**
 * (exported for tests)
 * @see WinQuake/gl_screen.c SCR_SetUpToDrawConsole
 */
export function scrSetUpToDrawConsole(): void {
  conCheckResize();

  if (scrState.scrDrawloading) {
    return; // never a console with loading plaque
  }

  // decide on the height of the console
  const forcedup = !cl.worldmodel || cls.signon !== SIGNONS;
  scrCheckStopped(!forcedup);
  if (
    forcedup === false && conState.conForcedUp && scr_loadconsole.value === 0
  ) {
    scrState.scrConCurrent = 0; // gone at once, not sliding off the level
  }
  conState.conForcedUp = forcedup;

  if (forcedup) {
    scrConlines = _vid.height; // full screen
    scrState.scrConCurrent = scrConlines;
  } else if (keyState.keyDest === key_console) {
    scrConlines = _vid.height / 2; // half screen
  } else {
    scrConlines = 0; // none visible
  }

  // johnfitz -- hostFrametime is scaled by host_timescale; undo that so the
  // console slides at the same speed at any timescale
  const timescale = host_timescale.value > 0 ? host_timescale.value : 1;

  if (scrConlines < scrState.scrConCurrent) {
    scrState.scrConCurrent -= scr_conspeed.value *
      hostTiming.hostFrametime /
      timescale; //johnfitz -- timescale
    if (scrConlines > scrState.scrConCurrent) {
      scrState.scrConCurrent = scrConlines;
    }
  } else if (scrConlines > scrState.scrConCurrent) {
    scrState.scrConCurrent += scr_conspeed.value *
      hostTiming.hostFrametime /
      timescale; //johnfitz -- timescale
    if (scrConlines < scrState.scrConCurrent) {
      scrState.scrConCurrent = scrConlines;
    }
  }

  if (clearconsole++ < _vid.numpages) {
    const client = gameClientState.client;
    if (client !== null) client.hudChanged();
  } else if (clearnotify++ < _vid.numpages) {
    // nothing
  } else {
    // con_notifylines = 0; -- handled via console module
  }
}

/**
 * Icaro: with no level up and the engine's own console shut (con_enginemenu
 * 0), as while a saved game loads, the screen is dark instead.
 * @see WinQuake/gl_screen.c SCR_DrawConsole
 */
export function scrDrawConsole() {
  if (conState.conForcedUp && con_enginemenu.value === 0) {
    drawFill(0, 0, _vid.width, _vid.height, 0);
    clearconsole = 0;
  } else if (scrState.scrConCurrent !== 0) {
    conDrawConsole(scrState.scrConCurrent, true);
    clearconsole = 0;
  } else {
    if (keyState.keyDest === key_game || keyState.keyDest === key_message) {
      conDrawNotify(); // only draw notify in game
    }
  }
}
