import { assertEquals } from "@std/assert";
import {
  hostPageTop,
  type HostPageView,
} from "../../../src/platform/browser/host_page.ts";

const laptop: HostPageView = {
  host: "html-classic.itch.zone",
  framed: true,
  innerWidth: 1280,
  innerHeight: 720,
  outerWidth: 1536,
  screenHeight: 864,
};

Deno.test("host page: itch.io's buttons cover the corner in a laptop's window", () => {
  assertEquals(hostPageTop(laptop) > 0, true);
  assertEquals(hostPageTop({ ...laptop, outerWidth: 1296 }) > 0, true);
});

Deno.test("host page: a wide window, a full screen and other pages are clear", () => {
  const wide = { ...laptop, outerWidth: 1936, screenHeight: 1080 };
  assertEquals(hostPageTop(wide), 0);
  const full = { ...laptop, innerWidth: 1536, innerHeight: 864 };
  assertEquals(hostPageTop(full), 0);
  assertEquals(hostPageTop({ ...laptop, framed: false }), 0);
  assertEquals(hostPageTop({ ...laptop, host: "example.com" }), 0);
  assertEquals(hostPageTop({ ...laptop, host: "notitch.io" }), 0);
});
