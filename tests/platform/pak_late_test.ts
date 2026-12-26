// A game's late pak (src/platform/pak_late.ts): its files are known at once,
// readable as their bytes arrive, and a download that breaks goes on; and a
// pak shipped as gzip (src/platform/pak_prefetch.ts).

import {
  PAK_LATE_HEADS,
  pakLateForget,
  pakLateReader,
  pakLateStart,
  pakLateWait,
  pakLateWantWhole,
} from "../../src/platform/pak_late.ts";
import { pakReadBody } from "../../src/platform/pak_prefetch.ts";
import { PakFileSystem } from "../../src/fs/virtual_fs.ts";

function assert(ok: boolean, what: string): void {
  if (!ok) throw new Error(what);
}

const text = (s: string) => new TextEncoder().encode(s);

/** A pak, its directory straight after the header, its files in order */
function pakOf(files: [string, Uint8Array][]): Uint8Array {
  const dir = 64 * files.length;
  const size = files.reduce((n, f) => n + f[1].length, 12 + dir);
  const out = new Uint8Array(size);
  const view = new DataView(out.buffer);
  out.set(text("PACK"));
  view.setInt32(4, 12, true);
  view.setInt32(8, dir, true);
  let at = 12 + dir;
  files.forEach(([name, data], i) => {
    out.set(text(name), 12 + 64 * i);
    view.setInt32(12 + 64 * i + 56, at, true);
    view.setInt32(12 + 64 * i + 60, data.length, true);
    out.set(data, at);
    at += data.length;
  });
  return out;
}

const picture = new Uint8Array(3000).fill(7);
const sound = new Uint8Array(500).fill(9);
const at = 12 + 64 * 3 + 6 + 40; // where the picture starts
const heads = new Uint8Array(46);
new DataView(heads.buffer).setUint32(0, at, true);
new DataView(heads.buffer).setUint16(4, 40, true);
heads.set(picture.subarray(0, 40), 6);
const late = pakOf([
  [PAK_LATE_HEADS, heads],
  ["textures/far.jpg", picture],
  ["sound/far.wav", sound],
]);

/** Stands in for fetch: parts says how many bytes each request gives */
function serve(parts: number[], ranged: boolean): { asked: string[] } {
  const asked: string[] = [];
  globalThis.fetch = ((_url: string, init?: RequestInit) => {
    const range = new Headers(init?.headers).get("range") ?? "";
    asked.push(range);
    const from = ranged && range !== "" ? parseInt(range.slice(6)) : 0;
    const n = parts.length > 0 ? parts.shift()! : late.length;
    if (n < 0) return Promise.reject(new Error("no network"));
    const body = late.slice(from, Math.min(late.length, from + n));
    return Promise.resolve(
      new Response(body, {
        status: from > 0 ? 206 : 200,
        headers: { "content-length": String(late.length - from) },
      }),
    );
  }) as typeof fetch;
  return { asked };
}

const realFetch = globalThis.fetch;
const realTimeout = globalThis.setTimeout;

for (const ranged of [true, false]) {
  Deno.test(`late pak: goes on after a break, ranges ${ranged}`, async () => {
    globalThis.setTimeout = ((fn: () => void) =>
      realTimeout(fn, 1)) as unknown as typeof setTimeout;
    try {
      pakLateForget();
      const { asked } = serve(
        ranged ? [300, -1, 900] : [300, -1, 1500],
        ranged,
      );
      const reader = pakLateReader("x/late.pak");
      const bytes = await reader.read(at + 3000, 500);
      assert(bytes.every((b) => b === 9) && bytes.length === 500, "the sound");
      assert(asked[0] === "" && asked[1] === "bytes=300-", asked.join());
      pakLateWantWhole();
      await pakLateWait(1000);
      let failed = false;
      await reader.read(late.length, 1).catch(() => failed = true);
      assert(failed, "past the end is refused");
      pakLateStart("x/late.pak"); // once
      const n = asked.length;
      await reader.read(0, 12);
      assert(asked.length === n, "asked again");
    } finally {
      globalThis.fetch = realFetch;
      globalThis.setTimeout = realTimeout;
      pakLateForget();
    }
  });
}

Deno.test("late pak: mounted by its listing, its files late until read", async () => {
  try {
    let open: (r: Response) => void = () => {};
    const asked: string[] = [];
    pakLateForget();
    globalThis.fetch = (() =>
      new Promise((go) => open = go)) as unknown as typeof fetch;
    const fs = new PakFileSystem({
      fetchFn: (url) => {
        asked.push(url);
        return Promise.resolve(
          url.endsWith(".json") ?
            new Response('{"allPaks":true,"files":[],"late":"late.pak"}') :
            new Response("", { status: 404 }),
        );
      },
    });
    fs.setLatePaks(pakLateReader);
    const mounting = fs.addGameDirectory("http://x/game");
    while (asked.length === 0) await new Promise((go) => setTimeout(go, 1));
    await new Promise((go) => setTimeout(go, 5));
    let feed!: ReadableStreamDefaultController<Uint8Array>;
    open(
      new Response(new ReadableStream({ start: (c) => (feed = c, undefined) })),
    );
    await new Promise((go) => setTimeout(go, 5));
    feed.enqueue(late.slice(0, at));
    await mounting;
    assert(fs.fileExists("textures/far.jpg") > 0, "known");
    assert(fs.isLate("textures/far.jpg"), "late");
    assert(fs.findFile("textures/far.jpg") === null, "not here yet");
    const head = await fs.readHead("textures/far.jpg", 1024);
    assert(head?.length === 40 && head[0] === 7, "its head is");
    const got = fs.ensureFile("textures/far.jpg");
    feed.enqueue(late.slice(at, at + 3000));
    assert(await got, "arrives");
    assert(fs.findFile("textures/far.jpg")!.data.length === 3000, "whole");
    assert(!fs.isLate("textures/far.jpg"), "no longer late");
    assert(fs.isLate("sound/far.wav"), "the sound still is");
    feed.enqueue(late.slice(at + 3000));
    feed.close();
    assert(await fs.ensureFile("sound/far.wav"), "the sound arrives");
  } finally {
    globalThis.fetch = realFetch;
    pakLateForget();
  }
});

Deno.test("a pak shipped as gzip is unpacked, with its progress", async () => {
  const zipped = new Blob([late.slice()]).stream()
    .pipeThrough(new CompressionStream("gzip"));
  const bytes = await new Response(zipped).arrayBuffer();
  let last = 0;
  for (const progress of [undefined, (f: number) => last = f]) {
    const got = new Uint8Array(
      await pakReadBody(new Response(bytes.slice(0)), progress as undefined),
    );
    assert(got.length === late.length && got[at] === 7, "unpacked");
  }
  assert(last === 1, "progress ends");
});
