// Origin: Icaro
// A game's late pak (web-only, no C source): what a game can start without.
// Its page begins with the paks the first room needs, and this one arrives
// while that is played (or while the opening film is on), each file usable as
// soon as its bytes are here. The launcher starts it once the first paks are in
// (apps/web/src/launcher.ts), so that it never slows them; the page's file
// system mounts it (virtual_fs.ts, a listing's `late`), and a server's doesn't:
// nothing a server reads may be in it.
//
// It is a pak whose directory comes first, straight after the header, and then
// PAK_LATE_HEADS: the first bytes of its images, whose sizes the renderer wants
// before it builds a map. The files follow in the order they are wanted.

import type { PakReader } from "../fs/pak_format.ts";

/**
 * The entry with the images' first bytes: for each a little-endian u32 (where
 * the image starts in the pak), a u16 (how many bytes) and the bytes.
 */
export const PAK_LATE_HEADS = "late.heads";

/** The longest wait between two tries at a broken download */
const RETRY_MAX_MS = 10000;

/** A download that has gone this long without a byte is broken off */
const STALLED_MS = 20000;

interface Wanted {
  readonly pos: number;
  readonly len: number;
  readonly go: (bytes: Uint8Array) => void;
  readonly fail: (why: Error) => void;
}

interface LateDownload {
  bytes: Uint8Array;
  got: number;
  /** the whole pak's size, or 0 while it isn't known */
  size: number;
  over: boolean;
  wanted: Wanted[];
  readonly done: Promise<void>;
}

const downloads = new Map<string, LateDownload>();
// a game that is gone on with needs all of it before it starts
let whole = false;

function give(d: LateDownload): void {
  const left: Wanted[] = [];
  for (const w of d.wanted) {
    if (w.pos + w.len <= d.got) w.go(d.bytes.subarray(w.pos, w.pos + w.len));
    else if (d.over) w.fail(new Error("past the end of the late pak"));
    else left.push(w);
  }
  d.wanted = left;
}

function take(d: LateDownload, chunk: Uint8Array): void {
  const need = d.got + chunk.length;
  if (need > d.bytes.length) {
    // (what was handed out before keeps the old buffer: its bytes are the same)
    const grown = new Uint8Array(Math.max(need, d.size, d.bytes.length * 2));
    grown.set(d.bytes.subarray(0, d.got));
    d.bytes = grown;
  }
  d.bytes.set(chunk, d.got);
  d.got = need;
  give(d);
}

// One request, from where the last one stopped. True once all of it is here.
async function request(url: string, d: LateDownload): Promise<boolean> {
  // a phone that changes networks can leave a request open with nothing coming
  const stop = new AbortController();
  let timer = setTimeout(() => stop.abort(), STALLED_MS);
  try {
    return await receive(url, d, stop.signal, () => {
      clearTimeout(timer);
      timer = setTimeout(() => stop.abort(), STALLED_MS);
    });
  } finally {
    clearTimeout(timer);
  }
}

async function receive(
  url: string,
  d: LateDownload,
  signal: AbortSignal,
  alive: () => void,
): Promise<boolean> {
  const response = await fetch(
    url,
    d.got > 0 ? { signal, headers: { Range: `bytes=${d.got}-` } } : { signal },
  );
  if (!response.ok || response.body === null) {
    throw new Error("HTTP " + response.status);
  }
  // a server that ignores the range sends it from the start again
  let skip = response.status === 206 ? 0 : d.got;
  const coded = response.headers.get("content-encoding");
  const length = Number(response.headers.get("content-length"));
  if (d.size === 0 && length > 0 && (coded === null || coded === "identity")) {
    d.size = response.status === 206 ? d.got + length : length;
  }
  const reader = response.body.getReader();
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    alive();
    if (skip >= value.length) skip -= value.length;
    else {
      take(d, skip > 0 ? value.subarray(skip) : value);
      skip = 0;
    }
  }
  return d.size === 0 || d.got >= d.size;
}

/** Starts the download of url, once. It is tried until it is all here. */
export function pakLateStart(url: string): void {
  if (downloads.has(url)) return;
  const d: LateDownload = {
    bytes: new Uint8Array(0),
    got: 0,
    size: 0,
    over: false,
    wanted: [],
    done: Promise.resolve().then(async () => {
      for (let wait = 1000;; wait = Math.min(wait * 2, RETRY_MAX_MS)) {
        const had = d.got;
        try {
          if (await request(url, d)) break;
        } catch {
          // the network went: from there on, in a moment
        }
        if (d.got > had) wait = 1000;
        await new Promise((go) => setTimeout(go, wait));
      }
      d.over = true;
      give(d);
    }),
  };
  downloads.set(url, d);
}

/**
 * Reads url's bytes as they arrive, starting its download if nothing has. An
 * image's first bytes are answered from the heads, once those are given.
 */
export function pakLateReader(
  url: string,
): PakReader & { heads: (table: Uint8Array) => void } {
  pakLateStart(url);
  const d = downloads.get(url)!;
  const heads = new Map<number, Uint8Array>();
  const read = (pos: number, len: number): Promise<Uint8Array> => {
    const head = heads.get(pos);
    // (a head may be shorter than was asked: it holds what gives the size)
    if (head !== undefined && len <= 1024 && pos + len > d.got) {
      return Promise.resolve(head.subarray(0, len));
    }
    return new Promise((go, fail) => {
      d.wanted.push({ pos, len, go, fail });
      give(d);
    });
  };
  return {
    read,
    readSync: null,
    heads: (table) => {
      const view = new DataView(table.buffer, table.byteOffset, table.length);
      for (let i = 0; i + 6 <= table.length;) {
        const n = view.getUint16(i + 4, true);
        heads.set(view.getUint32(i, true), table.subarray(i + 6, i + 6 + n));
        i += 6 + n;
      }
    },
  };
}

/** Has pakLateWait wait for all of every late pak: the game starts midway. */
export function pakLateWantWhole(): void {
  whole = true;
}

/** Resolves when the game can start; after ms at the most. */
export async function pakLateWait(ms: number): Promise<void> {
  if (!whole) return;
  const all = [...downloads.values()].map((d) => d.done);
  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([
    Promise.all(all),
    new Promise((go) => timer = setTimeout(go, ms)),
  ]);
  clearTimeout(timer);
}

/** Forgets every download (tests). */
export function pakLateForget(): void {
  downloads.clear();
  whole = false;
}
