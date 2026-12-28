import { describe, it, expect, beforeAll } from "vitest";
import { PHASE_PRODUCTION_SERVER } from "next/constants";
import loadConfig from "next/dist/server/config";
import { ImageOptimizerCache } from "next/dist/server/image-optimizer";
import type { NextConfigRuntime } from "next/dist/server/config-shared";
import nextConfig from "../../next.config";

// Runs the app's real config through the same two steps the server takes for
// /_next/image: loadConfig() normalises it (it fills images.localPatterns with
// Next's own default, `**` with no query string, when the app sets none), then
// ImageOptimizerCache.validateParams() decides on the url. w=64 and q=75 are
// valid in Next's default image config, so the url check alone decides.
//
// The directory is this one, not the repo root: loadConfig() loads the .env*
// files of the directory it is given into process.env, and this folder has
// none. The normalised `images` config is the same for both.
const CONFIG_DIR = __dirname;

let normalized: NextConfigRuntime;

beforeAll(async () => {
  normalized = await loadConfig(PHASE_PRODUCTION_SERVER, CONFIG_DIR, {
    customConfig: nextConfig,
  });
});

function checkLocalUrl(url: string) {
  return ImageOptimizerCache.validateParams(
    { headers: {} } as never,
    { url, w: "64", q: "75" },
    normalized,
    false,
  );
}

describe("next.config images.localPatterns", () => {
  it("allows /logo.png", () => {
    const result = checkLocalUrl("/logo.png");
    expect(result).not.toHaveProperty("errorMessage");
    expect(result).toMatchObject({ href: "/logo.png", isAbsolute: false });
  });

  // Passes on the old config too: Next's default pattern already carries
  // search: "". It guards a future pattern that leaves `search` unset, which
  // would accept any query string.
  it("refuses /logo.png with a query string (guard, green before the fix)", () => {
    expect(checkLocalUrl("/logo.png?v=1")).toEqual({
      errorMessage: '"url" parameter is not allowed',
    });
  });

  const refused = [
    "/api/bookings",
    "/api/auth/providers",
    "/login",
    "/bookings",
    "/favicon.ico",
    // Paths a widened pathname pattern (/*.png, /**/*.png, /logo*) would let
    // through: another image, a nested .png, and look-alikes of /logo.png.
    "/other.png",
    "/api/bookings/x.png",
    "/logo.png.bak",
    "/logo2.png",
  ];
  for (const url of refused) {
    it(`refuses ${url}`, () => {
      expect(checkLocalUrl(url)).toEqual({
        errorMessage: '"url" parameter is not allowed',
      });
    });
  }
});
