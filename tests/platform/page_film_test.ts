/// <reference lib="dom" />
import { assertEquals } from "@std/assert";
import { PAGE_FILM_META, pageFilm } from "../../src/platform/page_settings.ts";

function page(content: string | null): Document {
  return {
    querySelector: (selector: string) =>
      content !== null && selector === `meta[name="${PAGE_FILM_META}"]` ?
        { getAttribute: () => content } :
        null,
  } as unknown as Document;
}

Deno.test("page_settings: a page's films are found by name", () => {
  const open = { src: "static/film/open.mp4", text: "A film." };
  const doc = page(JSON.stringify({ open }));
  assertEquals(pageFilm("open", doc), open);
  assertEquals(pageFilm("end1", doc), null);
  assertEquals(pageFilm("toString", doc), null);
  assertEquals(pageFilm("open", page(null)), null);
});
