import { describe, it, expect, vi, afterEach } from "vitest";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, type Browser } from "playwright-core";
import { routeAction, assertSameFrameCount, exportScene, openExportSession, runExport, EXPORT_LAUNCH_ARGS } from "./exportDriver";

afterEach(() => vi.restoreAllMocks());

const ROOT = join(tmpdir(), "marey-export-page");

const BOUNDED = `scene {
  size: (80, 60)
  duration: 1
  circle c { position: (40, 30), radius: 5, color: #ffffff }
}`;

const UNBOUNDED = `scene {
  size: (80, 60)
  circle c { position: (40, 30), radius: 5, color: #ffffff }
}`;

/** A page root holding an index.html, so exportScene gets past its build check. */
function builtPageRoot(): string {
  const dir = mkdtempSync(join(tmpdir(), "marey-page-"));
  writeFileSync(join(dir, "index.html"), "<!doctype html>");
  return dir;
}

describe("EXPORT_LAUNCH_ARGS", () => {
  it("forces SwiftShader with the flags the visual checks use", () => {
    expect(EXPORT_LAUNCH_ARGS).toEqual(["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--use-gl=angle"]);
  });
});

describe("routeAction", () => {
  it("serves / as index.html", () => {
    expect(routeAction("GET", "/", ROOT)).toEqual({
      kind: "file",
      path: join(ROOT, "index.html"),
      contentType: "text/html",
    });
  });

  it.each([
    ["/assets/index-abc.js", "text/javascript"],
    ["/assets/harfbuzz-abc.wasm", "application/wasm"],
    ["/fonts/JetBrainsMono-Regular.ttf", "font/ttf"],
    ["/THIRD-PARTY-LICENSES.txt", "text/plain"],
  ])("serves %s as %s from the page root", (pathname, contentType) => {
    expect(routeAction("GET", pathname, ROOT)).toEqual({
      kind: "file",
      path: join(ROOT, pathname.slice(1)),
      contentType,
    });
  });

  it("refuses a path that would leave the page root", () => {
    expect(routeAction("GET", "/%2e%2e/secret.txt", ROOT)).toEqual({ kind: "status", status: 404 });
  });

  it("reads a frame's index from its URL", () => {
    expect(routeAction("POST", "/frame/17", ROOT)).toEqual({ kind: "frame", index: 17 });
  });

  it("refuses a frame URL that carries no index", () => {
    expect(routeAction("POST", "/frame/x", ROOT)).toEqual({ kind: "status", status: 400 });
  });

  it("refuses a POST anywhere but the frame path", () => {
    expect(routeAction("POST", "/index.html", ROOT)).toEqual({ kind: "status", status: 405 });
  });

  it("aborts a listed path, before serving or receiving it", () => {
    const abortPaths = ["/fonts/JetBrainsMono-Regular.ttf", "/frame/3"];
    expect(routeAction("GET", "/fonts/JetBrainsMono-Regular.ttf", ROOT, abortPaths)).toEqual({ kind: "abort" });
    expect(routeAction("POST", "/frame/3", ROOT, abortPaths)).toEqual({ kind: "abort" });
    expect(routeAction("GET", "/", ROOT, abortPaths).kind).toBe("file");
  });
});

describe("assertSameFrameCount", () => {
  it("names both counts when the page and the plan disagree", () => {
    expect(() => assertSameFrameCount(29, 30)).toThrow(
      "[export] The export page produced 29 frames, but Node planned 30.",
    );
  });

  it("accepts equal counts", () => {
    expect(() => assertSameFrameCount(30, 30)).not.toThrow();
  });
});

describe("exportScene before the browser", () => {
  it("refuses an unbounded scene without launching a browser", async () => {
    const launch = vi.spyOn(chromium, "launch").mockRejectedValue(new Error("launched"));
    await expect(
      exportScene({ source: UNBOUNDED, format: "png", fps: 30, durationSeconds: null, pageRoot: builtPageRoot() }),
    ).rejects.toThrow("[EXPORT_UNBOUNDED_SCENE]");
    expect(launch).not.toHaveBeenCalled();
  });

  it("refuses a scene that does not compile, with its position, without launching a browser", async () => {
    const launch = vi.spyOn(chromium, "launch").mockRejectedValue(new Error("launched"));
    await expect(
      exportScene({ source: "scene {", format: "png", fps: 30, durationSeconds: null, pageRoot: builtPageRoot() }),
    ).rejects.toThrow(/^\d+:\d+: /);
    expect(launch).not.toHaveBeenCalled();
  });

  it("refuses when the export page is not built, without launching a browser", async () => {
    const launch = vi.spyOn(chromium, "launch").mockRejectedValue(new Error("launched"));
    const empty = mkdtempSync(join(tmpdir(), "marey-page-"));
    await expect(
      exportScene({ source: BOUNDED, format: "png", fps: 30, durationSeconds: null, pageRoot: empty }),
    ).rejects.toThrow("[export] The export page is not built");
    expect(launch).not.toHaveBeenCalled();
  });

  it("launches with EXPORT_LAUNCH_ARGS and maps a missing executable to EXPORT_BROWSER_MISSING", async () => {
    const launch = vi
      .spyOn(chromium, "launch")
      .mockRejectedValue(new Error("browserType.launch: Executable doesn't exist at /nowhere"));
    await expect(
      exportScene({ source: BOUNDED, format: "png", fps: 30, durationSeconds: null, pageRoot: builtPageRoot() }),
    ).rejects.toThrow(/^\[EXPORT_BROWSER_MISSING\] .*playwright-core@1\.62\.1/);
    expect(launch).toHaveBeenCalledWith({ args: [...EXPORT_LAUNCH_ARGS] });
  });
});

/** A browser whose pages record each request and answer with `result`, counting pages opened and closed. */
function fakeBrowser(result: unknown): {
  requests: unknown[];
  browser: unknown;
  pages: { opened: number; closed: number };
  closed: () => number;
} {
  const requests: unknown[] = [];
  const pages = { opened: 0, closed: 0 };
  let browserClosed = 0;
  const newPage = async () => {
    pages.opened++;
    return {
      route: async () => {},
      goto: async () => {},
      waitForFunction: async () => {},
      evaluate: async (_fn: unknown, request: unknown) => {
        requests.push(request);
        return result;
      },
      close: async () => {
        pages.closed++;
      },
    };
  };
  const close = async () => {
    browserClosed++;
  };
  return { requests, browser: { newPage, close }, pages, closed: () => browserClosed };
}

describe("exportScene with --format c", () => {
  const counts = { objects: 1, animations: 0, steps: 0, tracks: 0, bakedFrames: 0 };
  const pageResult = {
    ok: true, fps: 30, frameCount: 30, width: 80, height: 60, hash: "0badf00d",
    fileBase64: null, text: "/* é */\n", counts,
  };

  it("sends the identifier to the page, and returns the header as UTF-8 with its counts", async () => {
    const fake = fakeBrowser(pageResult);
    vi.spyOn(chromium, "launch").mockResolvedValue(fake.browser as Browser);
    const result = await exportScene({
      source: BOUNDED, format: "c", fps: 30, durationSeconds: null, identifier: "logo", pageRoot: builtPageRoot(),
    });
    expect(fake.requests).toEqual([{ source: BOUNDED, format: "c", fps: 30, identifier: "logo" }]);
    expect(Buffer.from(result.file!).toString("utf8")).toBe("/* é */\n");
    expect(result.counts).toEqual(counts);
  });

  it("refuses --format c without an identifier, before launching a browser", async () => {
    const launch = vi.spyOn(chromium, "launch").mockRejectedValue(new Error("launched"));
    await expect(
      exportScene({ source: BOUNDED, format: "c", fps: 30, durationSeconds: null, pageRoot: builtPageRoot() }),
    ).rejects.toThrow("[export] A C header needs a scene identifier.");
    expect(launch).not.toHaveBeenCalled();
  });

  it("reports no counts for the other formats", async () => {
    const fake = fakeBrowser({ ...pageResult, text: "{}", counts: undefined });
    vi.spyOn(chromium, "launch").mockResolvedValue(fake.browser as Browser);
    const result = await exportScene({ source: BOUNDED, format: "lottie", fps: 30, durationSeconds: null, pageRoot: builtPageRoot() });
    expect(fake.requests).toEqual([{ source: BOUNDED, format: "lottie", fps: 30 }]);
    expect(result.counts).toBeNull();
  });
});

describe("openExportSession", () => {
  const pageResult = {
    ok: true, fps: 30, frameCount: 30, width: 80, height: 60, hash: "0badf00d",
    fileBase64: null, text: "/* header */\n", counts: { objects: 1, animations: 0, steps: 0, tracks: 0, bakedFrames: 0 },
  };

  it("runs several exports through one browser launch, each on a fresh page it closes", async () => {
    const fake = fakeBrowser(pageResult);
    const launch = vi.spyOn(chromium, "launch").mockResolvedValue(fake.browser as Browser);
    const session = await openExportSession(builtPageRoot());
    const a = await session.exportScene({ source: BOUNDED, format: "c", fps: 30, durationSeconds: 1, identifier: "a" });
    const b = await session.exportScene({ source: BOUNDED, format: "c", fps: 30, durationSeconds: null, identifier: "b" });
    await session.close();
    expect(launch).toHaveBeenCalledTimes(1);
    expect(launch).toHaveBeenCalledWith({ args: [...EXPORT_LAUNCH_ARGS] });
    expect(fake.requests).toEqual([
      { source: BOUNDED, format: "c", fps: 30, durationSeconds: 1, identifier: "a" },
      { source: BOUNDED, format: "c", fps: 30, identifier: "b" },
    ]);
    expect(fake.pages).toEqual({ opened: 2, closed: 2 });
    expect(fake.closed()).toBe(1);
    expect([a.hash, b.hash]).toEqual(["0badf00d", "0badf00d"]);
    expect(Buffer.from(a.file!).toString("utf8")).toBe("/* header */\n");
  });

  it("refuses what exportScene refuses, before opening a page", async () => {
    const fake = fakeBrowser(pageResult);
    vi.spyOn(chromium, "launch").mockResolvedValue(fake.browser as Browser);
    const session = await openExportSession(builtPageRoot());
    await expect(
      session.exportScene({ source: UNBOUNDED, format: "c", fps: 30, durationSeconds: null, identifier: "u" }),
    ).rejects.toThrow("[EXPORT_UNBOUNDED_SCENE]");
    await expect(session.exportScene({ source: BOUNDED, format: "c", fps: 30, durationSeconds: null })).rejects.toThrow(
      "[export] A C header needs a scene identifier.",
    );
    await session.close();
    expect(fake.pages.opened).toBe(0);
  });

  it("refuses an unbuilt export page without launching a browser", async () => {
    const launch = vi.spyOn(chromium, "launch").mockRejectedValue(new Error("launched"));
    await expect(openExportSession(mkdtempSync(join(tmpdir(), "marey-page-")))).rejects.toThrow(
      "[export] The export page is not built",
    );
    expect(launch).not.toHaveBeenCalled();
  });
});

describe("runExport", () => {
  it("prints the usage error and exits 1 without a file", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await runExport(["--format", "png"])).toBe(1);
    expect(String(err.mock.calls[0][0])).toContain("Usage: marey export");
  });

  it("prints 'file: message' and exits 1 when the export fails", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const dir = mkdtempSync(join(tmpdir(), "marey-scene-"));
    const file = join(dir, "open.marey");
    writeFileSync(file, UNBOUNDED);
    expect(await runExport([file, "--format", "png", "--out", join(dir, "out")])).toBe(1);
    expect(String(err.mock.calls[0][0])).toMatch(new RegExp(`^${file.replace(/[\\.]/g, "\\$&")}: \\[EXPORT_UNBOUNDED_SCENE\\]`));
  });
});
