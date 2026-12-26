// Origin: Icaro
// What a page built for a game says of itself in its <meta> tags, which
// tools/client-build/ writes (join.js, and game_settings.js from the game's
// icaro.json). These come from the page alone, never a pak: a pak a player or a link adds must
// not name the site, nor choose a lobby that is used without asking.

/** The <meta name> of the game directory the page starts (join.js). */
export const PAGE_GAME_META = "icaro-game";

/** The <meta name> of the game's name. */
export const PAGE_NAME_META = "icaro-name";

/** The <meta name> of the game's own lobby, a wss: address. */
export const PAGE_LOBBY_META = "icaro-lobby";

/**
 * The <meta name> of a page built for a single-player game, icaro.json's
 * players.max of 1 (tools/client-build/game_settings.js). It offers no rooms.
 */
export const PAGE_SOLO_META = "icaro-solo";

/**
 * The <meta name> of a page packaged for itch.io (tools/client-build/itch.js),
 * holding the address of the game's itch page, icaro.json's url. It has no
 * service worker, and itch's games share one origin.
 */
export const PAGE_ITCH_META = "icaro-itch";

/**
 * The <meta name> of a page whose game has a late pak (platform/pak_late.ts):
 * its file name, beside the game's others.
 */
export const PAGE_LATE_META = "icaro-late";

/**
 * The <meta name> of a page whose start screen asks one thing before the game
 * starts, such as how hard it is to be. It holds JSON, a PageChoice.
 */
export const PAGE_CHOICE_META = "icaro-choice";

/** What a page's start screen asks (PAGE_CHOICE_META) */
export interface PageChoice {
  /** The settings key the answer is kept under: a program's saved cvar */
  readonly key: string;
  /** What is being asked, for a screen reader */
  readonly label: string;
  /** The value that stands until the player picks */
  readonly first: string;
  readonly options: readonly {
    readonly value: string;
    readonly name: string;
    readonly note: string;
  }[];
}

/** What the page asks before the game starts, or null when it asks nothing. */
export function pageChoice(
  doc: Document | undefined = globalThis.document,
): PageChoice | null {
  const text = pageSetting(PAGE_CHOICE_META, doc);
  return text === null ? null : JSON.parse(text);
}

/**
 * The <meta name> of a page whose game has films (browser/film.ts). It holds
 * JSON: each film's name, and its PageFilm. The one named "open" is shown when
 * a game is started from the start screen.
 */
export const PAGE_FILM_META = "icaro-film";

/** One of a game's films (PAGE_FILM_META) */
export interface PageFilm {
  readonly src: string;
  /** What is told in it, for a screen reader */
  readonly text: string;
}

/** The page's film of that name, or null */
export function pageFilm(
  name: string,
  doc: Document | undefined = globalThis.document,
): PageFilm | null {
  const text = pageSetting(PAGE_FILM_META, doc);
  if (text === null) return null;
  const films: Record<string, PageFilm> = JSON.parse(text);
  return Object.hasOwn(films, name) ? films[name] : null;
}

/**
 * The <meta name> of a page with its own words for a game that stopped
 * (browser/error_display.ts). It holds JSON, a PageStop.
 */
export const PAGE_STOP_META = "icaro-stop";

/** What a page says when its game stops (PAGE_STOP_META) */
export interface PageStop {
  readonly title: string;
  readonly text: string;
  /** The button that loads the page again */
  readonly button: string;
  /** What opens the error's details */
  readonly more: string;
}

/** The page's own words for a game that stopped, or null for the engine's. */
export function pageStop(
  doc: Document | undefined = globalThis.document,
): PageStop | null {
  const text = pageSetting(PAGE_STOP_META, doc);
  return text === null ? null : JSON.parse(text);
}

/** The content of the page's <meta name="name">, or null without one. */
export function pageSetting(
  name: string,
  doc: Document | undefined = globalThis.document,
): string | null {
  // a test's stand-in document may have no querySelector
  const meta = doc?.querySelector?.('meta[name="' + name + '"]');
  const content = meta?.getAttribute("content") ?? "";
  return content === "" ? null : content;
}

/**
 * The game's page on itch.io, whose frame shows this one, or null on a page not
 * packaged for itch.io
 */
export function pageItchURL(
  doc: Document | undefined = globalThis.document,
): string | null {
  return pageSetting(PAGE_ITCH_META, doc);
}

/** Whether the page is packaged for itch.io, where no player's data is kept */
export function pageOnItch(
  doc: Document | undefined = globalThis.document,
): boolean {
  return pageItchURL(doc) !== null;
}

/**
 * Whether rooms can be offered: not on a single-player game's page, whatever
 * its lobby, and not on an itch.io page with no lobby of its own, whose
 * default, /mp on the page's host, is itch's CDN. A ?room= link still joins:
 * someone chose it, and the room's server decides who fits.
 */
export function pageHasRooms(
  doc: Document | undefined = globalThis.document,
): boolean {
  if (pageSetting(PAGE_SOLO_META, doc) !== null) return false;
  return pageOnItch(doc) === false ||
    pageSetting(PAGE_LOBBY_META, doc) !== null;
}
