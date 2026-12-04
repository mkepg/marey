/**
 * The C runtime core (`runtime/c/marey.c`) against the reference runtime.
 *
 * Each test exports a scene as a C header with the exporter's own emitter
 * (`cHeader`), builds `runtime/c/marey_play.c` with it, runs it, and
 * requires the `frames` hash it prints to equal `hashFrames` of the frames
 * the TypeScript runtime samples for the same scene and plan, in Node, the
 * way `sceneFrameHashes.test.ts` computes it. On a mismatch the test reruns
 * the program with `--json` and names the first frame and object whose
 * snapshot differs, so a failure points at the divergence, not just at a
 * hash.
 *
 * Without a C compiler these tests skip with a message; `MAREY_REQUIRE_CC=1`
 * makes a missing compiler fail instead.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Container } from "pixi.js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { cHeader, hasPhysicsAnywhere } from "../../src/compiler/export/cHeader";
import { PHYSICS_SCENE, compileFixture, sampleInNode, type CompiledFixture } from "../../src/compiler/export/cHeader.fixtures";
import { hashFrames } from "../../src/compiler/export/frameHash";
import { planExport } from "../../src/compiler/export/exportContract";
import { compileSource } from "../../src/compiler/compileSource";
import { buildNode } from "../../src/compiler/renderer/builder";
import { sampleFrames, type FrameSnapshot } from "../../src/compiler/renderer/frameSampler";
import { createWorldForScene } from "../../src/compiler/renderer/physicsWorld";
import { SceneRuntime } from "../../src/compiler/renderer/sceneRuntime";
import type { IRSceneNode } from "../../src/compiler/sceneIR";
import { REPO_ROOT, RUNTIME_C_DIR, compileC, exeName, makeBuildDir, removeBuildDir, resolveCompiler } from "./cc.mjs";
import { spawnSync } from "node:child_process";

const found = resolveCompiler();
// Written straight to stderr: vitest hides console output from passing files,
// and a skip must be seen.
if (!found.cc) process.stderr.write(`[c-check] runtime core tests skipped: ${found.reason}\n`);

// ---------------------------------------------------------------------------
// Scenes. Inline rather than `.marey` files, so they stay out of the
// first-party corpus that the closed hash table and `marey check` cover.

/**
 * Every animated property, every easing, `from` with and without `delay`,
 * `loop`, `yoyo`, both together, a rotation that a yoyo brings back to
 * exactly -0 (`from: -0`), and colour channels that land exactly on .5: at
 * tick 60, `fader`'s blend from #ff0101 to #000000 is 127.5, 0.5 and 0.5.
 */
const PROPERTIES_SCENE = `scene {
  size: (400, 300)
  background: #000000
  duration: 3

  rectangle mover {
    position: (20, 30), size: (40, 20), color: #336699
    animate { property: position, to: (300, 200), duration: 1.3, easing: easeInOut }
    animate { property: scale, to: (2, 0.5), duration: 0.9, easing: easeOut, delay: 0.4 }
    animate { property: rotation, to: 135, duration: 2.1, easing: easeIn }
    animate { property: alpha, to: 0.25, duration: 0.7, easing: linear, yoyo: true, loop: true }
  }
  circle fader {
    position: (200, 150), radius: 12, color: #ff0101
    animate { property: color, to: #000000, duration: 1, easing: linear }
    animate { property: alpha, from: 0, to: 1, duration: 0.5, delay: 0.75, easing: easeOut }
    animate { property: scale, from: 0.2, to: 1.5, duration: 1.2, delay: 0.3, easing: spring, bounce: 0.6 }
  }
  polygon spinner {
    points: [(0, -10), (10, 8), (-10, 8)], position: (100, 100), color: #fbbf24, origin: (0.2, 0.9)
    animate { property: rotation, from: -0, to: -90, duration: 0.5, yoyo: true, easing: easeInOut }
    animate { property: position, from: (0, 0), to: (50, 60), duration: 0.4, delay: 1, loop: true, easing: linear }
  }
  line stroke {
    points: [(0, 0), (30, 10), (60, 0)], thickness: 4, position: (50, 250), color: #ffffff
    animate { property: color, from: #000000, to: #ff0101, duration: 2, easing: linear, yoyo: true }
    animate { property: scale, to: 3, duration: 1.1, easing: spring }
    animate { property: alpha, from: 0.2, to: 0.9, duration: 0.3, delay: 0.5, easing: spring, bounce: 0.9 }
  }
}
`;

/**
 * Sequences and parallel steps in nested groups: a sequence that waits for
 * its object's own animations, one whose first step opens on `from`, a
 * parallel step with a delayed member, a parallel step whose two
 * members animate one property, and steps that start from the value the
 * step before them finished on, on the same tick (rotation after the
 * rotations, colour after colour, scale after scale).
 */
const SEQUENCE_SCENE = `scene {
  size: (400, 300)
  background: #101010
  duration: 4

  group outer {
    position: (200, 150), rotation: 15, scale: (1.2, 0.8), alpha: 0.9
    animate { property: rotation, to: -30, duration: 1.5, easing: easeInOut, loop: true }
    animate { property: alpha, to: 0.5, duration: 0.6 }
    group inner {
      position: (20, -10)
      animate { property: position, to: (-20, 10), duration: 2, easing: easeOut, yoyo: true }
      circle dot {
        position: (0, 0), radius: 6, color: #38bdf8
        sequence {
          animate { property: alpha, from: 0, to: 1, duration: 0.3 }
          parallel {
            animate { property: position, to: (30, 0), duration: 0.6, easing: easeIn }
            animate { property: color, from: #00ff00, to: #0000ff, duration: 0.9, easing: linear }
            animate { property: scale, to: 2, duration: 0.2, delay: 0.1 }
          }
          animate { property: position, to: (0, 0), duration: 0.4, easing: spring, bounce: 0.25 }
          parallel {
            animate { property: rotation, to: 90, duration: 0.5 }
            animate { property: rotation, to: -90, duration: 0.3 }
          }
          animate { property: rotation, to: 30, duration: 0.25, easing: easeOut }
          animate { property: scale, to: 0.5, duration: 0.2, easing: linear }
          animate { property: scale, to: 1, duration: 0.3, easing: easeIn }
        }
      }
    }
    rectangle bar {
      position: (0, 40), size: (50, 8), color: #ff8800, origin: (0, 0.5)
      animate { property: scale, from: (0, 1), to: (1, 1), duration: 0.8, delay: 0.5, easing: easeOut }
      sequence {
        animate { property: color, to: #8800ff, duration: 0.5 }
        animate { property: color, to: #00ff88, duration: 0.3, easing: easeOut }
        animate { property: alpha, to: 0, duration: 0.5, delay: 0.2 }
      }
    }
  }
}
`;

/**
 * A settable colour (`--set accent=...`) and essential and decorative
 * animations of every reducible kind, so `--motion reduced` turns some into
 * `cut` and some into `hold` and keeps the rest.
 */
const VARIANT_SCENE = `let accent = #38bdf8

scene {
  size: (200, 150)
  background: #000000
  duration: 1.5

  circle c {
    position: (100, 75), radius: 10, color: accent
    animate { property: color, to: #ffffff, duration: 1 }
    animate { property: position, to: (150, 75), duration: 1.2, motion: essential }
  }
  rectangle r {
    position: (50, 50), size: (20, 20), color: accent
    animate { property: rotation, to: 180, duration: 1, loop: true }
    animate { property: scale, to: 2, duration: 0.6, yoyo: true }
    animate { property: position, from: (10, 10), to: (80, 120), duration: 0.8, delay: 0.3 }
    sequence {
      animate { property: alpha, to: 0.4, duration: 0.2 }
    }
  }
  group g {
    position: (150, 100)
    polygon p {
      points: [(0, 0), (12, 4), (2, 10)], color: #ff00ff
      sequence {
        animate { property: scale, from: 0.5, to: 1.5, duration: 0.4, easing: easeOut }
        animate { property: rotation, to: -45, duration: 0.3 }
      }
    }
  }
}
`;

// ---------------------------------------------------------------------------
// Building and running.

let cc = "";
let dir = "";
let libObjects: string[] = [];
let built = 0;

beforeAll(() => {
  if (!found.cc) return;
  cc = found.cc;
  dir = makeBuildDir("runtime");
  libObjects = ["marey.c", "marey_math.c", "marey_hash.c", "marey_play.c", "marey_raster.c", "marey_earcut.c", "marey_png.c"].map((file) =>
    compileC(cc, {
      sources: [join(RUNTIME_C_DIR, file)],
      output: join(dir, file.replace(/\.c$/, ".o")),
      objectOnly: true,
    }),
  );
}, 60_000);

afterAll(() => {
  if (dir) removeBuildDir(dir);
});

/** Builds `marey_play` with one scene header through `marey_play_scene.c`, as a user would. */
function buildPlayer(header: string, identifier: string): string {
  const n = built++;
  const sub = join(dir, `p${n}`);
  mkdirSync(sub);
  writeFileSync(join(sub, `${identifier}.h`), header);
  return compileC(cc, {
    sources: [join(RUNTIME_C_DIR, "marey_play_scene.c"), ...libObjects],
    output: join(sub, exeName("marey_play")),
    includes: [sub],
    extraFlags: [`-DMAREY_SCENE_HEADER="${identifier}.h"`, `-DMAREY_SCENE=${identifier}`],
  });
}

/** Builds `marey_play` with several scene headers in one program, `s0`, `s1`, … */
function buildCorpusPlayer(headers: string[]): string {
  const sub = join(dir, `corpus${built++}`);
  mkdirSync(sub);
  const lines = ['#include "marey.h"'];
  headers.forEach((h, i) => {
    writeFileSync(join(sub, `s${i}.h`), h);
    lines.push(`#include "s${i}.h"`);
  });
  lines.push(
    "extern const marey_scene *const marey_play_scenes[];",
    "extern const uint32_t marey_play_scene_count;",
    `const marey_scene *const marey_play_scenes[] = { ${headers.map((_, i) => `&s${i}`).join(", ")} };`,
    `const uint32_t marey_play_scene_count = ${headers.length};`,
    "",
  );
  const tu = join(sub, "scenes.c");
  writeFileSync(tu, lines.join("\n"));
  return compileC(cc, { sources: [tu, ...libObjects], output: join(sub, exeName("marey_play")), includes: [sub] });
}

interface Run {
  status: number;
  stdout: string;
  stderr: string;
}

function run(exe: string, args: string[] = []): Run {
  const r = spawnSync(exe, args, { encoding: "utf8", windowsHide: true, maxBuffer: 1 << 30 });
  if (r.error) throw r.error;
  return { status: r.status ?? -1, stdout: r.stdout, stderr: r.stderr };
}

interface Played {
  name: string;
  hash: string;
  objects: number;
  evaluated: number;
  replayed: number;
}

function parseLines(stdout: string): Played[] {
  return stdout
    .trim()
    .split(/\r?\n/)
    .map((line) => {
      const m = /^(\S+) {2}frames ([0-9a-f]{8}) {2}objects (\d+) {2}evaluated (\d+) {2}replayed (\d+)$/.exec(line);
      if (!m) throw new Error(`unexpected marey_play output: ${line}`);
      return { name: m[1], hash: m[2], objects: +m[3], evaluated: +m[4], replayed: +m[5] };
    });
}

function planArgs(fps?: number, frames?: number): string[] {
  return [...(fps === undefined ? [] : ["--fps", String(fps)]), ...(frames === undefined ? [] : ["--frames", String(frames)])];
}

/**
 * Where the C frames first part from the reference: the first frame, object
 * and field that differ, with both values. Snapshots, not hashes, so a
 * failure names the divergence.
 */
function firstDifference(want: ReadonlyArray<FrameSnapshot>, cJson: string): string {
  const got = JSON.parse(cJson) as FrameSnapshot[];
  const wantParsed = JSON.parse(JSON.stringify(want)) as FrameSnapshot[];
  if (got.length !== wantParsed.length) return `frame count: want ${wantParsed.length}, got ${got.length}`;
  for (let f = 0; f < wantParsed.length; f++) {
    const a = wantParsed[f];
    const b = got[f];
    if (a.index !== b.index || a.tick !== b.tick) return `frame ${f}: index/tick differ`;
    for (let o = 0; o < a.objects.length; o++) {
      const x = a.objects[o] as unknown as Record<string, unknown>;
      const y = (b.objects[o] ?? {}) as unknown as Record<string, unknown>;
      for (const key of Object.keys(x)) {
        if (x[key] !== y[key]) {
          return `frame ${f} (tick ${a.tick}), object ${String(x.id)}, ${key}: want ${String(x[key])}, got ${String(y[key])}`;
        }
      }
    }
  }
  return "no snapshot differs, but the hashes do";
}

/** The C hash of one scene, checked against the reference frames; returns what C printed. */
function expectSame(
  fixture: CompiledFixture,
  options: { fps?: number; frames?: number; identifier?: string; reference?: FrameSnapshot[] } = {},
): Played {
  const identifier = options.identifier ?? "scene_under_test";
  const reference = options.reference ?? sampleInNode(fixture);
  // The header takes the reference frames for its tracks, as the export does.
  const header = cHeader(fixture.ir, fixture.plan, identifier, reference);
  const exe = buildPlayer(header, identifier);
  const args = planArgs(options.fps, options.frames);
  const r = run(exe, args);
  expect(r.stderr).toBe("");
  expect(r.status).toBe(0);
  const [played] = parseLines(r.stdout);
  const want = hashFrames(reference);
  if (played.hash !== want) {
    const json = run(exe, [...args, "--json"]).stdout;
    expect.fail(`C hash ${played.hash}, reference ${want}: ${firstDifference(reference, json)}`);
  }
  return played;
}

/** `fixture` re-planned at another frame rate and length, as `marey export --fps --duration` would. */
function replanned(fixture: CompiledFixture, fps: number, durationSeconds?: number): CompiledFixture {
  const planned = planExport(fixture.ir, { fps, durationSeconds });
  if (!planned.ok) throw new Error(planned.diagnostics.map((d) => d.message).join(" | "));
  return { ir: fixture.ir, plan: planned.plan };
}

// ---------------------------------------------------------------------------

describe.skipIf(!found.cc)("the C runtime core against the reference runtime", () => {
  it("every animated property, every easing, from with delay, loop, yoyo to -0 and colour on .5", () => {
    const fixture = compileFixture(PROPERTIES_SCENE);
    // The fixture holds what it claims: the yoyo returns to exactly -0, and
    // the colour blend lands on .5 at tick 60, so a truncation would differ.
    const frames = sampleInNode(fixture);
    const spinner = (f: FrameSnapshot) => f.objects.find((o) => o.id === "scene.spinner")!;
    expect(Object.is(spinner(frames[frames.length - 1]).rotation, -0)).toBe(true);
    const fader = frames[15].objects.find((o) => o.id === "scene.fader")!;
    expect(frames[15].tick).toBe(60);
    expect(fader.color).toBe((128 << 16) | (1 << 8) | 1);
    const played = expectSame(fixture, { reference: frames });
    expect(played).toMatchObject({ objects: 4, evaluated: 4, replayed: 0 });
  }, 60_000);

  it("sequence and parallel steps, in nested groups", () => {
    const played = expectSame(compileFixture(SEQUENCE_SCENE));
    expect(played).toMatchObject({ objects: 4, evaluated: 4, replayed: 0 });
  }, 60_000);

  it("plays a scene without physics at any frame rate that divides 120 and for any length", () => {
    for (const source of [PROPERTIES_SCENE, SEQUENCE_SCENE]) {
      const fixture = compileFixture(source);
      for (const [fps, seconds] of [[24, undefined], [60, undefined], [60, 2.5], [120, 1], [1, 4]] as const) {
        const other = replanned(fixture, fps, seconds);
        // The header is written at the scene's own plan; the player is asked for another.
        expectSame({ ir: fixture.ir, plan: fixture.plan }, {
          fps,
          frames: other.plan.frameCount,
          reference: sampleInNode(other),
        });
      }
    }
  }, 120_000);

  it("the reduced-motion variant", () => {
    for (const source of [VARIANT_SCENE, SEQUENCE_SCENE, PROPERTIES_SCENE]) {
      const fixture = compileFixture(source, { motion: "reduced" });
      const header = cHeader(fixture.ir, fixture.plan, "reduced");
      // The variant is what the header holds: cut and hold curves appear.
      if (source === VARIANT_SCENE) {
        expect(header).toContain("MAREY_EASE_CUT");
        expect(header).toContain("MAREY_EASE_HOLD");
      }
      expectSame(fixture);
    }
  }, 60_000);

  it("a --set variant", () => {
    const fixture = compileFixture(VARIANT_SCENE, { values: { accent: "#ff8800" } });
    expect(cHeader(fixture.ir, fixture.plan, "set")).toContain("0xff8800");
    expectSame(fixture);
    // And it differs from the default, so the value reached the hash.
    expect(hashFrames(sampleInNode(fixture))).not.toBe(hashFrames(sampleInNode(compileFixture(VARIANT_SCENE))));
  }, 60_000);

  it("a scene named main, printf or exit builds and plays", () => {
    const fixture = compileFixture(SEQUENCE_SCENE);
    for (const identifier of ["main", "printf", "exit"]) {
      expect(expectSame(fixture, { identifier }).name).toBe(identifier);
    }
  }, 60_000);

  it("replays physics objects from tracks and evaluates their children in their local frame", () => {
    // PHYSICS_SCENE's `crate` is a group with physics whose children animate
    // (one inside a nested group); `shelf` is a static group with one
    // physics child. The tracks are the frames the reference runtime
    // sampled, as the export samples them.
    const fixture = compileFixture(PHYSICS_SCENE);
    const frames = sampleInNode(fixture);
    const played = expectSame(fixture, { reference: frames });
    expect(played).toMatchObject({ objects: 10, evaluated: 5, replayed: 5 });
  }, 60_000);

  it("refuses to play a physics scene at another frame rate or length", () => {
    const fixture = compileFixture(PHYSICS_SCENE);
    const frames = sampleInNode(fixture);
    const exe = buildPlayer(cHeader(fixture.ir, fixture.plan, "physics", frames), "physics");
    const plan = fixture.plan;
    for (const args of [
      ["--fps", "60"],
      ["--fps", "24"],
      ["--frames", String(plan.frameCount - 1)],
      ["--frames", String(plan.frameCount + 1)],
      ["--fps", "60", "--frames", String(plan.frameCount * 2)],
    ]) {
      const r = run(exe, args);
      expect(r.status, args.join(" ")).toBe(2);
      expect(r.stdout).toBe("");
      expect(r.stderr).toContain("refused (5): a scene with physics plays only at the frame rate and frame count it was exported with");
    }
    // Its own plan, named explicitly, plays.
    expect(run(exe, ["--fps", String(plan.fps), "--frames", String(plan.frameCount)]).status).toBe(0);
  }, 60_000);

  it("refuses a frame rate that does not divide 120, and a zero frame count", () => {
    const fixture = compileFixture(SEQUENCE_SCENE);
    const exe = buildPlayer(cHeader(fixture.ir, fixture.plan, "timeline"), "timeline");
    for (const fps of ["7", "25", "0", "240"]) {
      const r = run(exe, ["--fps", fps]);
      expect(r.status, fps).toBe(2);
      expect(r.stderr).toContain("refused (3): the frame rate must be a positive divisor of 120");
    }
    const r = run(exe, ["--frames", "0"]);
    expect(r.status).toBe(2);
    expect(r.stderr).toContain("refused (4)");
  }, 60_000);
});

// ---------------------------------------------------------------------------
// The draw list, against the PixiJS tree the reference runtime drives.

const DRAW_SCENE = `scene {
  size: (400, 300)
  background: #000000
  duration: 2

  group outer {
    position: (200, 150), rotation: 25, scale: (1.5, 0.75), alpha: 0.8
    animate { property: rotation, to: -40, duration: 2, easing: easeInOut }
    group inner {
      position: (30, -20), rotation: -10, scale: 0.5, alpha: 0.5
      rectangle r { position: (5, 6), size: (40, 10), color: #ff0000, origin: (0, 1), rotation: 30, scale: (2, 0.5) }
      polygon p { position: (-4, 2), points: [(3, -10), (12, 7), (-9, 9)], color: #00ff00, origin: (0.25, 0.8), alpha: 0.7 }
    }
    circle c {
      position: (-40, 10), radius: 9, color: #0000ff, origin: (1, 0)
      animate { property: scale, to: (0.5, 2), duration: 1 }
    }
    line l { position: (12, 30), points: [(0, 0), (20, 15), (40, -5)], thickness: 3, color: #ffffff, origin: (0.5, 0) }
  }
  rectangle back { position: (10, 10), size: (5, 5), color: #808080, layer: -1 }
}
`;

const DRAW_DRIVER = fileURLToPath(new URL("./drivers/draw_driver.c", import.meta.url));

describe.skipIf(!found.cc)("the C runtime core's draw list", () => {
  it("gives each drawn object's world transform, composed alpha and colour, in paint order", () => {
    const fixture = compileFixture(DRAW_SCENE);
    const sub = join(dir, `draw${built++}`);
    mkdirSync(sub);
    writeFileSync(join(sub, "draw_scene.h"), cHeader(fixture.ir, fixture.plan, "draw_scene"));
    const exe = compileC(cc, {
      sources: [DRAW_DRIVER, join(RUNTIME_C_DIR, "marey_play_scene.c"), libObjects[0], libObjects[1]],
      output: join(sub, exeName("draw_driver")),
      includes: [sub],
      extraFlags: ['-DMAREY_SCENE_HEADER="draw_scene.h"', "-DMAREY_SCENE=draw_scene"],
    });

    for (const frameCount of [1, 16, 31]) {
      const ticks = (frameCount - 1) * fixture.plan.ticksPerFrame;
      // The reference: the PixiJS tree after the sampler's loop, read as the
      // renderer reads it, every shape's wrapper and its global transform.
      const root = new Container();
      for (const node of fixture.ir.children) root.addChild(buildNode(node));
      const runtime = new SceneRuntime(createWorldForScene(fixture.ir), root);
      sampleFrames(runtime, root, { ...fixture.plan, frameCount });
      const want: Array<{ id: string; m: number[]; alpha: number; color: number }> = [];
      const visit = (c: Container): void => {
        const layout = c.__mareyLayout;
        if (c.__mareyId !== undefined && layout && layout.currentColor !== undefined) {
          const g = c.getGlobalTransform();
          want.push({ id: c.__mareyId, m: [g.a, g.b, g.c, g.d, g.tx, g.ty], alpha: c.getGlobalAlpha(), color: layout.currentColor });
        }
        for (const child of c.children) visit(child as Container);
      };
      visit(root);
      runtime.destroy();

      const r = run(exe, [String(ticks), String(fixture.plan.fps)]);
      expect(r.status).toBe(0);
      const ids = Object.values(fixture.ir.registry);
      const order = layoutOrder(fixture.ir);
      const got = r.stdout.trim().split(/\r?\n/).map((line) => {
        const f = line.split(" ");
        return { id: order[+f[0]], m: f.slice(2, 8).map(Number), alpha: Number(f[8]), color: Number(f[9]) };
      });
      expect(ids.length).toBe(order.length);
      expect(got.map((g) => g.id)).toEqual(want.map((w) => w.id));
      want.forEach((w, i) => {
        const g = got[i];
        // Not bit for bit: the C composes through detMath's sine and cosine,
        // the browser through Math.sin and Math.cos, which the core may not call.
        g.m.forEach((v, k) => expect(Math.abs(v - w.m[k]), `${w.id} m[${k}] at ${ticks}`).toBeLessThan(1e-9 * Math.max(1, Math.abs(w.m[k]))));
        // getGlobalAlpha multiplies from the object up, the draw list from the
        // scene down, so the last bit may differ.
        expect(Math.abs(g.alpha - w.alpha), w.id).toBeLessThan(1e-15);
        expect(g.color, w.id).toBe(w.color);
      });
    }
  }, 60_000);

  it("sizes static storage from the header's count macros", () => {
    const fixture = compileFixture(SEQUENCE_SCENE);
    const sub = join(dir, `static${built++}`);
    mkdirSync(sub);
    writeFileSync(join(sub, "demo.h"), cHeader(fixture.ir, fixture.plan, "demo"));
    const tu = join(sub, "static.c");
    writeFileSync(
      tu,
      [
        '#include "demo.h"',
        "static marey_storage_cell storage[MAREY_STORAGE_CELLS(DEMO_OBJECT_COUNT, DEMO_ANIMATION_COUNT)];",
        "int main(void) {",
        "  marey_player player;",
        "  if (sizeof storage < marey_storage_size(&demo)) return 1;",
        "  if (marey_init(&player, &demo, storage, sizeof storage, 30, 1) != MAREY_OK) return 2;",
        "  marey_tick(&player);",
        "  return 0;",
        "}",
        "",
      ].join("\n"),
    );
    const exe = compileC(cc, { sources: [tu, libObjects[0], libObjects[1]], output: join(sub, exeName("static")), includes: [sub] });
    expect(run(exe).status).toBe(0);
  }, 60_000);

  it("refuses a null player, a null scene and null storage, each with its own status", () => {
    const fixture = compileFixture(SEQUENCE_SCENE);
    const sub = join(dir, `nulls${built++}`);
    mkdirSync(sub);
    writeFileSync(join(sub, "demo.h"), cHeader(fixture.ir, fixture.plan, "demo"));
    const tu = join(sub, "nulls.c");
    // Each call names its own expected status, so a refusal that answered
    // with another code fails as surely as one that let the call through.
    writeFileSync(
      tu,
      [
        "#include <stdio.h>",
        '#include "demo.h"',
        "static marey_storage_cell storage[MAREY_STORAGE_CELLS(DEMO_OBJECT_COUNT, DEMO_ANIMATION_COUNT)];",
        "int main(void) {",
        "  marey_player player;",
        '  printf("%d %d %d %d\\n",',
        "         (int)marey_init(NULL, &demo, storage, sizeof storage, 30, 1),",
        "         (int)marey_init(&player, NULL, storage, sizeof storage, 30, 1),",
        "         (int)marey_init(&player, &demo, NULL, sizeof storage, 30, 1),",
        "         (int)marey_init(&player, &demo, storage, sizeof storage, 30, 1));",
        "  return 0;",
        "}",
        "",
      ].join("\n"),
    );
    const exe = compileC(cc, { sources: [tu, libObjects[0], libObjects[1]], output: join(sub, exeName("nulls")), includes: [sub] });
    const r = run(exe);
    expect(r.status, r.stderr).toBe(0);
    // MAREY_ERR_ARGUMENT, MAREY_ERR_ARGUMENT, MAREY_ERR_STORAGE, MAREY_OK.
    expect(r.stdout.trim()).toBe("1 1 2 0");
  }, 60_000);

  it("refuses storage that is not aligned for a marey_storage_cell, with its own status", () => {
    const fixture = compileFixture(SEQUENCE_SCENE);
    const sub = join(dir, `aligned${built++}`);
    mkdirSync(sub);
    writeFileSync(join(sub, "demo.h"), cHeader(fixture.ir, fixture.plan, "demo"));
    const tu = join(sub, "aligned.c");
    // One byte in is misaligned for any cell, and the array's spare cell
    // keeps the size large enough, so only the alignment can refuse it.
    writeFileSync(
      tu,
      [
        "#include <stdio.h>",
        '#include "demo.h"',
        "static marey_storage_cell storage[MAREY_STORAGE_CELLS(DEMO_OBJECT_COUNT, DEMO_ANIMATION_COUNT) + 1];",
        "int main(void) {",
        "  marey_player player;",
        "  unsigned char *bytes = (unsigned char *)storage;",
        "  marey_status off = marey_init(&player, &demo, bytes + 1, sizeof storage - 1, 30, 1);",
        "  marey_status on = marey_init(&player, &demo, bytes + sizeof(marey_storage_cell), sizeof storage - sizeof(marey_storage_cell), 30, 1);",
        '  printf("%d %d %s\\n", (int)off, (int)on, marey_status_text(off));',
        "  return 0;",
        "}",
        "",
      ].join("\n"),
    );
    const exe = compileC(cc, { sources: [tu, libObjects[0], libObjects[1]], output: join(sub, exeName("aligned")), includes: [sub] });
    const r = run(exe);
    expect(r.status, r.stderr).toBe(0);
    // MAREY_ERR_ALIGNMENT one byte in; MAREY_OK one whole cell in.
    expect(r.stdout.trim()).toBe("6 0 the storage is not aligned for a marey_storage_cell");
  }, 60_000);

  it("marey_play refuses --png-frames or --size without --png, and a size past 65535", () => {
    const fixture = compileFixture(SEQUENCE_SCENE);
    const exe = buildPlayer(cHeader(fixture.ir, fixture.plan, "timeline"), "timeline");
    for (const args of [["--png-frames", "0"], ["--size", "64x64"]]) {
      const r = run(exe, args);
      expect(r.status, args.join(" ")).toBe(1);
      expect(r.stdout).toBe("");
      expect(r.stderr.trim()).toBe("marey_play: --png-frames and --size need --png DIR");
    }
    const r = run(exe, ["--png", join(dir, "never-written"), "--size", "65536x64"]);
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("usage: marey_play");
  }, 60_000);
});

/** Object ids in `marey_scene.objects` order: depth first in IR order, as the header writes them. */
function layoutOrder(ir: IRSceneNode): string[] {
  const out: string[] = [];
  const visit = (n: IRSceneNode["children"][number]): void => {
    out.push(n.id);
    for (const c of n.children) visit(c);
  };
  for (const n of ir.children) visit(n);
  return out;
}

// ---------------------------------------------------------------------------
// The first-party corpus: every tracked scene the closed hash table hashes
// that has no physics.

const TABLE_FILE = join(REPO_ROOT, "src", "compiler", "renderer", "sceneFrameHashes.test.ts");
const TABLE_DIR = join(REPO_ROOT, "src", "compiler", "renderer");

/** The closed table's hashed entries, as absolute paths and hashes. */
function closedTable(): Array<{ path: string; hash: string }> {
  const text = readFileSync(TABLE_FILE, "utf8");
  return [...text.matchAll(/^\s*"([^"]+\.marey)": "([0-9a-f]{8})",$/gm)].map((m) => ({
    path: resolve(TABLE_DIR, m[1]),
    hash: m[2],
  }));
}

function hasPhysics(ir: IRSceneNode): boolean {
  return Object.values(ir.registry).some((n) => hasPhysicsAnywhere(n.props));
}

describe.skipIf(!found.cc)("the C runtime core on the first-party corpus", () => {
  it("matches the closed table on every hashed scene without physics, at 30 fps for 4 s", () => {
    const entries = closedTable();
    expect(entries.length).toBeGreaterThan(100);
    const scenes: Array<{ path: string; hash: string; header: string }> = [];
    for (const { path, hash } of entries) {
      const out = compileSource(readFileSync(path, "utf8"));
      if (!out.ir) throw new Error(`${path} no longer compiles`);
      if (hasPhysics(out.ir)) continue;
      const planned = planExport(out.ir, { fps: 30, durationSeconds: 4 });
      if (!planned.ok) throw new Error(`${path}: ${planned.diagnostics.map((d) => d.message).join("; ")}`);
      scenes.push({ path, hash, header: cHeader(out.ir, planned.plan, `s${scenes.length}`) });
    }
    const exe = buildCorpusPlayer(scenes.map((s) => s.header));
    const r = run(exe);
    expect(r.stderr).toBe("");
    const played = parseLines(r.stdout);
    expect(played).toHaveLength(scenes.length);
    const mismatches = scenes
      .map((s, i) => ({ scene: s.path.slice(REPO_ROOT.length + 1).replace(/\\/g, "/"), want: s.hash, got: played[i].hash }))
      .filter((m) => m.want !== m.got);
    process.stderr.write(`[c-check] corpus: ${scenes.length - mismatches.length} of ${scenes.length} scenes without physics match the closed table\n`);
    expect(mismatches).toEqual([]);
    expect(played.every((p) => p.replayed === 0)).toBe(true);
  }, 300_000);
});

