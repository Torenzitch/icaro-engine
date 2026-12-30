/// <reference lib="dom" />
// Origin: Icaro
// A game's films (web-only, no C source): a video over the whole page, before
// the game or at a point the game's own program picks. The page names them in
// a <meta> (page_settings.ts pageFilms). The launcher starts the opening one
// inside the press of Play, which is what lets it be heard, and the game loads
// behind it; the program starts the others with the web_film cvar, which
// apps/web/src/engine_start.ts ties to this. One <video> is used for all of
// them: iOS lets an element that has once played in a gesture play again.
//
// A film never stands between the player and the game: it can be skipped with
// its button, Escape, Space, Enter or a gamepad, or a click anywhere while the
// game has the mouse (there is no pointer to press the button with), and one
// that can't be loaded, or stops for long, is over.

/** A film that hasn't begun, or has stopped to load, for this long is over */
const FILM_WAIT_MS = 9000;
/** Presses this soon after it starts belong to what came before it */
const FILM_DEAF_MS = 700;

let filmVideo: HTMLVideoElement | null = null;
let filmRoot: HTMLElement | null = null;
let filmNow = "";
let filmChanged: ((name: string) => void) | null = null;
let filmStop: (() => void) | null = null;

/** The film that is on, or "" */
export function filmName(): string {
  return filmNow;
}

/** Calls fn with the film that is on, whenever that changes ("": none) */
export function filmOnChange(fn: ((name: string) => void) | null): void {
  filmChanged = fn;
}

function filmElement(doc: Document): HTMLVideoElement {
  if (filmVideo !== null) return filmVideo;
  const v = doc.createElement("video");
  v.playsInline = true;
  v.setAttribute("webkit-playsinline", "");
  v.disablePictureInPicture = true;
  v.preload = "auto";
  filmVideo = v;
  return v;
}

/** Starts fetching a film that is about to be wanted */
export function filmLoad(src: string, doc: Document = document): void {
  if (filmNow !== "") return;
  const v = filmElement(doc);
  if (v.getAttribute("src") !== src) v.src = src;
}

/**
 * Called in a gesture that starts the game without a film, so that a later one
 * can be heard (iOS)
 */
export function filmPrime(src: string, doc: Document = document): void {
  if (filmNow !== "") return;
  filmLoad(src, doc);
  const v = filmElement(doc);
  v.muted = true;
  v.play().then(() => {
    if (filmNow === "") v.pause();
  }, () => {});
}

/** What a film is, and how it is shown */
export interface FilmOpts {
  /** the name filmName gives while it is on */
  readonly name: string;
  readonly src: string;
  /** what is told in it, for a screen reader */
  readonly text: string;
  /** 0 to 1 */
  readonly volume: number;
}

/** Shows a film over the page. One already on is over first. */
export function filmPlay(opts: FilmOpts, doc: Document = document): void {
  filmStop?.();
  const v = filmElement(doc);
  const root = doc.createElement("div");
  root.id = "film";
  root.setAttribute("role", "dialog");
  root.setAttribute("aria-label", "A short film");
  root.style.cssText =
    "position:fixed;inset:0;z-index:100000;background:#000;touch-action:none";
  v.style.cssText =
    "position:absolute;inset:0;width:100%;height:100%;object-fit:contain";
  v.setAttribute("aria-label", opts.text);
  const skip = doc.createElement("button");
  skip.type = "button";
  skip.textContent = "Skip \u203a\u203a";
  skip.className = "film-skip";
  skip.style.cssText = "position:absolute;" +
    "right:max(16px,env(safe-area-inset-right));" +
    "bottom:max(16px,env(safe-area-inset-bottom));" +
    "min-width:96px;min-height:48px;padding:0 20px;font:18px serif;" +
    "color:#fff;background:#000d;border:2px solid #f3e4c8;" +
    "border-radius:26px;cursor:pointer";
  root.append(v, skip);
  doc.body.append(root);
  filmRoot = root;
  filmNow = opts.name;

  const began = performance.now();
  let lastMoved = began;
  let lastTime = -1;
  let padUp = false;
  let away = false;
  const heard = () => performance.now() - began >= FILM_DEAF_MS;

  const end = () => {
    if (filmStop !== end) return;
    filmStop = null;
    clearInterval(watch);
    v.removeEventListener("ended", end);
    v.removeEventListener("error", end);
    doc.removeEventListener("visibilitychange", hide);
    for (const t of KEYS) globalThis.removeEventListener(t, key, true);
    for (const t of PRESSES) globalThis.removeEventListener(t, press, true);
    v.pause();
    root.remove();
    filmRoot = null;
    filmNow = "";
    filmChanged?.("");
  };
  // the game's own input listens on the window: while a film is on it hears nothing
  const key = (e: Event) => {
    if (!(e instanceof KeyboardEvent)) return;
    if (e.key === "Tab" || e.metaKey || e.ctrlKey || e.altKey) return;
    if (/^F\d+$/.test(e.key)) return;
    e.stopImmediatePropagation();
    e.preventDefault();
    if (e.type !== "keydown" || e.repeat || heard() === false) return;
    if (e.key === "Escape" || e.key === "Enter" || e.key === " ") end();
  };
  // a locked mouse's presses go to the game's canvas, wherever the button is.
  // Its releases go on: something may have been held down as the film began
  const press = (e: Event) => {
    if (doc.pointerLockElement === null) return;
    e.stopImmediatePropagation();
    if (e.type === "mousedown" && heard()) end();
  };
  const hide = () => {
    away = doc.visibilityState === "hidden";
    if (away) v.pause();
    else v.play().catch(end);
  };
  const KEYS = ["keydown", "keyup", "keypress"];
  const PRESSES = ["pointerdown", "mousedown"];
  const watch = setInterval(() => {
    const now = performance.now();
    const says = doc.pointerLockElement === null ?
      "Skip \u203a\u203a" :
      "Click to skip \u203a\u203a";
    if (skip.textContent !== says) skip.textContent = says;
    if (away || v.currentTime !== lastTime) {
      lastTime = v.currentTime;
      lastMoved = now;
    } else if (now - lastMoved > FILM_WAIT_MS) return end();
    // A, B or Start, once they have been let go of
    let held = false;
    for (const pad of navigator.getGamepads?.() ?? []) {
      if (pad !== null && [0, 1, 9].some((i) => pad.buttons[i]?.pressed)) {
        held = true;
      }
    }
    if (held === false) padUp = true;
    else if (padUp && heard()) end();
  }, 50);
  filmStop = end;

  for (const t of KEYS) globalThis.addEventListener(t, key, true);
  for (const t of PRESSES) globalThis.addEventListener(t, press, true);
  for (
    const t of [
      "pointerdown",
      "pointerup",
      "pointermove",
      "mousedown",
      "mouseup",
      "click",
      "touchstart",
      "touchmove",
      "touchend",
      "wheel",
    ]
  ) root.addEventListener(t, (e) => e.stopPropagation(), { passive: true });
  skip.addEventListener("click", () => {
    if (heard()) end();
  });
  v.addEventListener("ended", end);
  v.addEventListener("error", end);
  doc.addEventListener("visibilitychange", hide);

  filmChanged?.(opts.name);
  v.muted = false;
  v.volume = Math.min(1, Math.max(0, opts.volume));
  if (v.getAttribute("src") !== opts.src || v.error !== null) v.src = opts.src;
  else v.currentTime = 0;
  v.play().catch((e: unknown) => {
    if (filmStop !== end) return;
    // not allowed to be heard: it can still be read
    if (e instanceof DOMException && e.name === "NotAllowedError") {
      v.muted = true;
      v.play().catch(end);
    } else if (!(e instanceof DOMException && e.name === "AbortError")) end();
  });
}

/** Ends the film that is on, if any */
export function filmEnd(): void {
  filmStop?.();
}

/** The film's element on the page, for tests */
export function filmShown(): HTMLElement | null {
  return filmRoot;
}
