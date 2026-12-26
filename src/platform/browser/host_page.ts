// Origin: Icaro
// What the page around the game lays over it. A game embedded on itch.io is a
// frame 1280 wide in the middle of a page whose own buttons ("Follow", "Add to
// collection") are fixed in the window's top right corner. In a window that isn't
// much wider than the frame, they cover the frame's corner, where a HUD
// may well have something. The frame can't read the page, but it knows how wide the
// window is.

/** What of the window and the frame says whether itch.io's buttons are over the game */
export interface HostPageView {
  /** The frame's own host name */
  host: string;
  /** Whether the game is in a frame at all */
  framed: boolean;
  innerWidth: number;
  innerHeight: number;
  outerWidth: number;
  screenHeight: number;
}

// The buttons' column with its margins, the end of its lowest button (at most, for
// a page that is scrolled until the frame meets the window's top), and a scroll bar
const COLUMN = 320;
const REACH = 156;
const SCROLL_BAR = 16;

/** How many CSS pixels from the frame's top those buttons reach, or 0 */
export function hostPageTop(v: HostPageView): number {
  if (!v.framed || !/(^|\.)(itch\.zone|itch\.io|hwcdn\.net)$/.test(v.host)) {
    return 0;
  }
  // Full screen, the frame is all there is
  if (v.innerHeight >= v.screenHeight - 2) return 0;
  const page = v.outerWidth - SCROLL_BAR;
  const right = (page + v.innerWidth) / 2;
  return right > page - COLUMN ? REACH : 0;
}

/** The same, for the page this is */
export function hostPageTopNow(): number {
  if (typeof window === "undefined" || typeof location === "undefined") {
    return 0;
  }
  return hostPageTop({
    host: location.hostname,
    framed: window.self !== window.top,
    innerWidth: window.innerWidth,
    innerHeight: window.innerHeight,
    outerWidth: window.outerWidth,
    screenHeight: window.screen?.height ?? 0,
  });
}
