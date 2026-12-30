import { describe, expect, it } from "vitest";
import { parseCliArgs } from "../src/cli.js";
import { FOLDABLE_PRESETS, resolvePresets } from "../src/presets.js";

describe("foldable presets", () => {
  it("exposes all 6 canonical foldable postures", () => {
    expect(FOLDABLE_PRESETS.map((p) => p.id)).toEqual([
      "z-fold-cover",
      "z-fold-book",
      "pixel-fold-book",
      "z-fold-tabletop",
      "z-flip-flex",
      "z-flip-cover",
    ]);
  });

  it("filters presets by ID and rejects unknown IDs", () => {
    const picked = resolvePresets(["z-fold-cover", "z-fold-book"]);
    expect(picked).toHaveLength(2);
    expect(picked[0]?.width).toBe(344);
    expect(picked[1]?.hinge?.orientation).toBe("vertical");

    expect(() => resolvePresets(["iphone-mini"])).toThrow(/Unknown foldable preset/);
  });
});

describe("parseCliArgs", () => {
  it("loads the packaged ticket without a web server", () => {
    expect(parseCliArgs(["--demo", "fixed"]).url).toMatch(/ticket[.]html[?]fixed$/);
    expect(() => parseCliArgs(["--demo", "before", "localhost"])).toThrow("--demo");
    expect(() => parseCliArgs(["--studio", "--demo", "fixed"])).toThrow("--demo");
  });

  it.each([
    ["--demo", "bad"],
    ["--out", "--json"],
    ["--presets", ",,"],
    ["--wait", "-1"],
    ["--timeout", "oops"],
    ["--wait", "Infinity"],
  ])("rejects invalid %s values like %s", (flag, arg) => {
    expect(() => parseCliArgs([flag, arg])).toThrow(flag);
  });

  it("parses positional URL and flags cleanly", () => {
    const args = parseCliArgs([
      "http://localhost:4321",
      "--presets",
      "z-fold-cover,z-flip-cover",
      "--check-transition",
      "--fail-on",
      "warn",
      "--out",
      "./tmp-out",
    ]);
    expect(args.url).toBe("http://localhost:4321");
    expect(args.presetIds).toEqual(["z-fold-cover", "z-flip-cover"]);
    expect(args.checkTransition).toBe(true);
    expect(args.failOn).toBe("warn");
    expect(args.outDir).toBe("./tmp-out");
  });
});
