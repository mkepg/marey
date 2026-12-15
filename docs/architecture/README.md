# Shared agent guidance

This directory is the single source of project guidance for every coding agent
working in this repository.

## Required reading order

1. Read this document in full before doing any work.
2. Read `docs/engineering-lessons.md` in full before doing any work.
3. Before changing a subsystem, read every applicable topic document from the
   directory map below.
4. Before starting a roadmap phase, read the prior phase's execution notes and
   the authoritative specs identified in `roadmap-and-process.md`.
5. For browser-visible behavior, read
   `tools/visual-check/README.md` before running a visual check. The
   procedure and scripts there are tool-neutral.

Do not rely on an agent-specific forwarding file as the source of project
truth. Update the documents in this directory.

## Commands

```bash
npm run dev          # Vite dev server
npm run build        # tsc -b && vite build — typecheck is part of the build
npm test             # vitest run (single pass)
npm run test:watch   # vitest watch

npx tsc -b --noEmit                          # typecheck alone
npx vitest run src/compiler/renderer/clock.test.ts       # one file
npx vitest run -t "advances two ticks"                   # one test by name
```

The test suite is headless by design and **cannot see a canvas**. For anything
that needs one — does a scene actually render, does the ticker stop, does a
scene replay identically across a page reload — follow the browser procedure in
`tools/visual-check/README.md`.

```bash
npx playwright install chromium            # once, if you have not already
npx vite --port 5199 --strictPort          # leave this running
node tools/visual-check/check.mjs \
  --scene tools/visual-check/scenes/pile.marey \
  --at 300,1500,4000 --settle 9000 --out .visual-check/pile
node tools/visual-check/smoke.mjs # if captures come back blank
```

Use `--strictPort`: without it Vite walks forward to the next free port when
5199 is taken, while `check.mjs` still defaults to 5199. A stale server from an
earlier run then absorbs every capture and the check reports a confident pass
without exercising your code at all. That has happened twice. The check itself
found a determinism bug the whole headless suite missed (that story and the
rest of the determinism account are in `docs/determinism.md`), and that
README records two traps worth knowing before writing any browser check of
your own.

TypeScript is strict with `noUnusedLocals`, `noUnusedParameters`, and
`verbatimModuleSyntax` (type-only imports need the `type` keyword).

## What this is

Marey is a declarative scene DSL that compiles to a PixiJS scene graph, with
a browser IDE (Monaco editor, live preview, terminal) around it. You write a
`scene { ... }` block of shapes with `animate`, `physics`, and `sequence`
blocks; it renders and plays.

The project is being taken in a **motion-graphics** direction — a small,
readable, diffable text format for 2D motion — rather than a game/simulation
direction. That decision shapes what gets built and what gets cut. See
`docs/specs/` before proposing physics or animation features.

**Marey has never been released publicly. There are no external users and no
third-party `.marey` files anywhere.** Every `.marey` file that exists is
first-party and lives in this repository — the default scene, the language
reference's examples, the `eval/` corpora, and the visual-check fixtures.
So *backward compatibility is not a design constraint*: a breaking syntax
change costs a migration of first-party files and nothing else, and "this
would break shipped scenes" is not an argument against a language change.
Weigh proposals on which language is better to live with once distribution
starts (roadmap Phase 5B), not on what is cheapest to migrate to. This is
also why Phase 3A landed `let`/`handoff`/`fit`/`layer` with no compatibility
aliases rather than a deprecation window — see roadmap decision R1.

## Architecture and directory map

`lex → parse → typeCheck → buildIR → render`. Entry point is
`src/compiler/index.ts`, but compilation actually runs in
`src/compiler/compiler.worker.ts` (a Web Worker) so the editor stays
responsive. The worker returns the Scene IR as a JSON string; the main thread
parses it and hands it to the renderer.

`src/compiler/sceneIR.ts` is the contract between compiler and renderer.
Everything is `readonly` and frozen. Durations here are in **seconds**. It
also owns `TICK_HZ` and `secondsToTicks` — its first behavioural (function)
export, not just types — so the type checker and the renderer share exactly
one seconds-to-ticks conversion instead of the type checker reaching
backwards into `renderer/clock.ts`, which now just re-exports both.

- **`src/compiler/lexer/`, `parser/`, `typeChecker/`, and
  `determinism.test.ts`** — read `parser-and-metaprogramming.md`.
- **`src/compiler/renderer/`, `sceneIR.ts`, and renderer-related validation** —
  read `renderer.md`.
- **`src/compiler/languageContract.ts` and its compiler/editor consumers** —
  read `language-contract.md`.
- **`src/lib/share.ts`** — read `share-links.md`.
- **`src/player/`** (`<marey-player>`, shipped as `marey-lang/player`) —
  read `docs/specs/2026-10-30-marey-phase-9a-embeddable-player-design.md`
  and `renderer.md`'s `mountScene.ts` paragraph. The controller's rules (the
  generation guards, the pending seek, `resumeAt`, and reconciling input made
  while a mount is pending) are documented where they live, in
  `controller.ts`. `boundary.test.ts` keeps PixiJS out of everything but the
  lazily loaded `render.ts`; `tools/visual-check/player-check.mjs` is the
  browser check.
- **`action.yml`, `action/`, `examples/starter/` and
  `.github/workflows/action.yml`** (the GitHub Action) — read
  `docs/specs/2026-11-12-marey-phase-9b-github-action-design.md`.
  `action/run.mjs` is plain ESM on Node built-ins with no build step, and the
  workflow runs the action against `examples/starter/` on every pull request.
- **`runtime/c/`, `src/compiler/export/cHeader.ts` and `tools/c-check/`**
  (the portable C runtime and `marey export --format c`) — read
  `c-runtime.md`, and `renderer.md` for the TypeScript it ports.
- **`site/` and `vite-plugins/site.ts`** (the documentation site: the course,
  guides, gallery and rendered reference at `/learn/`, `/guides/`, `/gallery/`
  and `/reference/`) — read `site.md`. `tools/visual-check/site-check.mjs` is
  its browser check.
- **`docs/` and `docs/LANGUAGE.md`** — read
  `roadmap-and-process.md`. `docs/LANGUAGE.md` and `docs/determinism.md` are
  also rendered on the site, so their fences follow the site's rules too
  (`site.md`).

When a change crosses boundaries, read all matching documents. These files are
the only home for this guidance — there is no agent-specific copy. A
path-scoped `scoped rule files` split was tried in `b59d70a` and reverted in
`4c70781`: it gave one client lazy loading that others have no equivalent for, so the
two agents ended up reading different guidance. One set everyone reads beats a
smaller one only some agents get.

## Hosting

The playground is served by Cloudflare Pages at `https://marey.pages.dev/`.
Cloudflare builds `main` with `npm run build` and serves `dist/`, so **pushing
to `main` deploys the site**. `.node-version` pins the build's Node to CI's.
`public/_headers` marks `/assets/*` immutable: Vite content-hashes those
files, so a repeat visit needs no revalidation round trips for them.

It moved from Netlify on 2026-10-10. Measured from the Philippines in cold
headless loads, Netlify's Singapore edge delivered the same build at
15–30 kB/s, so first paint came 74–85 s after navigation. Cloudflare's Hong
Kong edge served it with first paint at 0.6–0.9 s. `netlify.toml` only keeps
the old address working: it redirects every path to the same path on
`marey.pages.dev`, and a share link's fragment survives the redirect.

`netlify.toml` has no `[build]` block, so if builds are on in the Netlify
dashboard, Netlify still runs its dashboard build on every push to `main`, only
to serve a redirect. Not needed while those builds are off. If they are turned
back on, make Netlify forward without building: move the rule into
`deploy/netlify-forward/_redirects` (`/*  https://marey.pages.dev/:splat  301!`)
and give `netlify.toml` a `[build]` block that publishes that folder, with an
`echo` as its command and
`ignore = "git diff --quiet $CACHED_COMMIT_REF $COMMIT_REF -- netlify.toml deploy/netlify-forward"`.
Exit 0 from `ignore` skips the deploy, so only a change to the forwarding
files deploys. Check Netlify's current credit rules for skipped builds before
relying on them costing nothing.

**The preview does not wait for the editor.** Monaco is about 900 kB of the
page's gzipped JavaScript. `useMonaco` loads it with a dynamic import
(`src/hooks/monacoSetup.ts` is the only runtime importer, which
`monacoBoundary.test.ts` enforces), and the editor pane shows the source as
plain text until it arrives. `prepareRenderer()` starts Pixi at boot so its
WebGL chunk downloads beside the first compile rather than after it. On a
slow-4G profile (1.6 Mbps, 150 ms) against a local production build, this
took the preview's first drawn frame from 6.9–7.8 s to 3.5–3.9 s and first
paint from 5.0–5.4 s to 1.5 s; the editor arrives at about the same time as
before (5.9–6.3 s, now 6.2–6.5 s). Importing only the Monaco features the
playground uses was measured too and dropped: it saved 13% of Monaco by
importing its internal paths, which break on upgrades.

## Process

`docs/engineering-lessons.md` is the cross-phase record of *process*
mistakes and the patterns behind them. **Read it before starting work.** It
accumulates, every entry cites concrete evidence, and it exists because the
same few mistakes keep recurring: reports that overstate their own work,
green suites that guard less than they appear to, hand-synced lists growing
back, and `git status` misreporting modification on this machine because
`core.autocrlf` is on with no `.gitattributes`. Add to it when you make a
mistake worth someone else avoiding.

The authoritative roadmap is
`docs/specs/2026-09-09-marey-engineering-roadmap-design.md`.
It replaced the adoption-oriented roadmap on 2026-09-09: Marey now optimises
for a **complete, provable engineering artifact with a declarable finish
line**, and acquisition work moved past that line. Read its §1 before
proposing anything the old roadmap justified by adoption.

**10A — `from`, spring easing and portable trigonometry is merged into `main`
(`b06ea5c`); evidence in `eval/RESULTS-PHASE-10A.md`.** It is the first of
four sub-phases, 10A–10D, that build the rest of roadmap §13. It adds `from`
on `animate`, `easing: spring` with `bounce`, `src/compiler/detMath.ts` and four
diagnostics (`TYPE_PARALLEL_ONE_PHYSICS`, `TYPE_BOUNCE_WITHOUT_SPRING`,
`TYPE_HANDOFF_SPRING`, `TYPE_SPRING_SCALE_PHYSICS`). Design:
`docs/specs/2026-11-27-marey-phase-10a-from-spring-and-determinism-design.md`;
plan: `docs/plans/2026-11-27-phase-10a-from-spring-and-determinism.md`.
`roadmap-and-process.md`'s Phase 10A bullet carries the same status.

**10B — layout, measured first, is merged into `main` (`6163c48`); evidence
in `eval/RESULTS-PHASE-10B-MEASUREMENT.md`.** R11 required authorability
evidence before any layout primitive. Four blind model authors wrote nine
layout briefs each, and all 36 scenes passed every clause of a geometry
checker (`eval/layout/`) that was validated on 41 reference scenes first.
Under the rule fixed before the round, no primitive is built and the language
is unchanged. Design: `docs/specs/2026-11-27-marey-phase-10b-layout-design.md`;
plan: `docs/plans/2026-11-27-phase-10b-1-layout-measurement.md`.

**10C — derived artifacts is merged into `main` (`d9aba3a`); evidence in
`eval/RESULTS-PHASE-10C.md`.** It is the third of the four 10A–10D sub-phases. One
source yields variants as compile options: string and colour values for
top-level `let`s (`--set`, `--values`), `text`'s `maxWidth`, a reduced-motion
variant (`motion` on `animate`, `--motion reduced`) and `marey describe`, with
`<marey-player motion>` and an accessible name and description in the player.
Its new diagnostics are `VALUE_UNKNOWN`, `VALUE_NOT_SETTABLE`, `VALUE_KIND`,
`VALUE_FILE` and `TYPE_TEXT_UNMEASURABLE`. Design:
`docs/specs/2026-11-27-marey-phase-10c-derived-artifacts-design.md`; plan:
`docs/plans/2026-11-27-phase-10c-derived-artifacts.md`.
`roadmap-and-process.md`'s Phase 10C bullet carries the same status.

**10D — a portable C runtime is merged into `main` (`b4ee80e`); evidence in
`eval/RESULTS-PHASE-10D.md`.** It is the last of the four 10A–10D sub-phases.
`marey export --format c` writes a scene as a C99 header of constant data, and
`runtime/c/` plays it: a core that allocates nothing and calls only `sqrt`,
`fmod`, `floor` and `fabs` from libm, all exactly rounded, a desktop
player that prints the `frames` hash, and a
reference rasteriser that writes PNG frames. On every tracked scene the C
hash equals the export's, bit for bit (`npm run check:c`, in CI). Objects the
physics world moves are replayed from per-frame tracks, not simulated, and
text is left to the host to draw. `runtime/c/` ships in the package. Design:
`docs/specs/2026-12-03-marey-phase-10d-portable-c-runtime-design.md`; plan:
`docs/plans/2026-12-03-phase-10d-portable-c-runtime.md`; notes:
`c-runtime.md`. `roadmap-and-process.md`'s Phase 10D bullet carries the same
status. 10A–10D ship together as `marey-lang@0.8.0`, published on npm on
2026-12-04 (the registry lists 150 files).

**Lottie authoring comparison (past the finish line) is recorded on branch
`lottie-authoring`, not yet merged into `main`; evidence in
`eval/RESULTS-LOTTIE-AUTHORING.md`.** Eight blind authors wrote sixteen briefs
each, four in Marey and four in raw Lottie JSON, and one pixel judge in
lottie-web scored every file. Both arms passed 44 of 48 core scenes, so under
the rule fixed before the round there is no clear difference (Fisher's exact
p = 1); no gap feature became a language candidate. Each arm's four core
failures sit on one brief with one cause: arm L's C1 text is not drawn by the
judge's canvas renderer, and arm M's C10 ball drifts sideways in Marey's
physics. Design:
`docs/specs/2026-12-06-marey-lottie-authoring-comparison-design.md`; plan:
`docs/plans/2026-12-06-lottie-authoring-comparison.md`.

**9A — the embeddable player is merged into `main`** (fast-forward,
2026-11-06). It adds `<marey-player>`, a custom element
shipped as `marey-lang/player`: it plays a `.marey` scene from a `src` or an
inline script, releases its WebGL context when out of view and restores the
exact frame on return, and shows the frame `marey export` samples at the same
tick (checked by hash in Chromium). It sits past the finish line; nothing in it
was owed. It is published on npm as `marey-lang@0.6.0` (2026-11-06; the
registry lists 127 files, and the jsDelivr URL in the README's embed snippet
resolves). Evidence is in
`eval/RESULTS-PHASE-9A.md`. Design:
`docs/specs/2026-10-30-marey-phase-9a-embeddable-player-design.md`; plan:
`docs/plans/2026-10-30-phase-9a-embeddable-player.md`.
`roadmap-and-process.md`'s Phase 9A bullet carries the same status.

**9B (GitHub Action and Gate C) merged into `main` on 2026-11-13 (fast-forward to `c1808c9`); Gate C measured on the PR #2 runs; evidence in `eval/RESULTS-PHASE-9B.md`.** Design:
`docs/specs/2026-11-12-marey-phase-9b-github-action-design.md`; plan:
`docs/plans/2026-11-12-phase-9b-github-action.md`. It adds
`action.yml` and `action/` at the repository root, `marey check --reporter
github`, `examples/starter/` and `.github/workflows/action.yml`. It ships as
`marey-lang@0.7.0`, published on npm on 2026-11-20 (the registry lists 127
files). 0.7.0 also carries fitted
Lottie keyframes, merged into `main` on 2026-11-13
(`docs/specs/2026-11-13-marey-lottie-fitted-keyframes-design.md`).

**9C (documentation site and gallery) merged into `main` on 2026-11-19 (merge
commit `64af52f`), pushed and deployed to `https://marey.pages.dev/`;
evidence in `eval/RESULTS-PHASE-9C.md`, section 4 measured on the deployed
site.** Design: `docs/specs/2026-11-13-marey-phase-9c-docs-site-and-gallery-design.md`;
plan: `docs/plans/2026-11-13-phase-9c-docs-site-and-gallery.md`. It adds a
static site beside the playground: 14 lessons with live samples, error
samples and exercises, six guides, a reference generated from `LANGUAGE.md`,
and a 22-entry gallery, built by `vite-plugins/site.ts` from `site/` (see
`site.md`), with `tools/visual-check/site-check.mjs` as its browser check.
`roadmap-and-process.md`'s Phase 9C bullet carries the same status.

**8 — physics authoring syntax is merged into `main`** (2026-10-11, `2caf55c`),
and with it the roadmap's finish line is declared. It adds
`world { gravity, bounds }`, `lockPosition`, `lockRotation` and `spin`, with
named diagnostics for every misuse, the editor and reference support, and the
Ledges example. It is published on npm as `marey-lang@0.5.1` (2026-10-11);
0.5.0 went out without its library and export page and is deprecated. Evidence is in `eval/RESULTS-PHASE-8.md`;
`eval/RESULTS-FINISH-LINE.md` checks roadmap §12's six items. Design:
`docs/specs/2026-10-11-marey-phase-8-physics-authoring-syntax-design.md`; plan:
`docs/plans/2026-10-11-phase-8-physics-authoring-syntax.md`.
`roadmap-and-process.md`'s Phase 8 bullet carries the same status.

**7 — motion-graphics core is done and merged** (fast-forward onto `main` at
`1b36cb4`, pushed; status 2026-10-09). It adds colour
animation through every output, a playback transport whose seek replays from
tick 0, and a playhead kept across recompiles. `stagger` was dropped on
2026-10-07 because Phase 3C's `delay` already writes a linear stagger (roadmap
§10, amended). Evidence is in `eval/RESULTS-PHASE-7.md`;
`roadmap-and-process.md`'s Phase 7 bullet carries the same status.

**6 — packaging and legibility is complete** (status 2026-10-07). The
package, `marey check`/`marey export`, the determinism account, and the
owner's additions 6B (playground redesign) and 6C (smooth handoff) are merged
on `main`; the README and the exit evidence are on `phase-6-finish`. All
three exit criteria are closed. Criterion 1, the package builds and installs
from a clean checkout, is closed by CI run 37596207589 (pull request #1, on
`35747ce`, 2026-10-07): `check:pack` passed on a fresh runner after the
`--prefer-offline` fix, and `check:export` ran in CI for the first time, 156 s
of a 3 min 56 s job, within spec §9.3's ten-minute budget, so CI keeps the
full matrix. Criterion 2 is closed by the owner's ruling of 2026-10-07 (spec
O6): the one ten-minute read was by a language model, not a person, and no
human read was done; its answers meet the rubric, which shows the README
carries both answers within the word budget, and the owner ruled that
sufficient. Criterion 3 is closed by `check --export-ready` and the export
matrix on the canonical scenes. Version 0.4.0 is published on npm as
`marey-lang` (2026-10-10; npm refused `marey` as too similar to existing
names).
Evidence is in `eval/RESULTS-PHASE-6.md`; `roadmap-and-process.md`'s Phase 6
bullet carries the same status.

**5C — Lottie completion and video quality is done and merged** (merge
commit `081c940` onto `main`, 2026-09-26; added by the project owner on
2026-09-24). It delivered:
- 2× MP4/WebM video;
- APNG export;
- Lottie `line` and `text` (HarfBuzz-shaped glyph outlines);
- a Lottie export button.
Evidence is in `eval/RESULTS-PHASE-5C.md`, and the plan's execution notes list
every ruling and deferral. `roadmap-and-process.md`'s 5C bullet states the
review coverage.
**5B — video is done and merged** (WebM and MP4 via WebCodecs and mediabunny;
evidence in `eval/RESULTS-PHASE-5B.md`). Its last four changes came after the
independent review: the default scene, the licences file, the export-teardown
fix, and docs. `roadmap-and-process.md`'s 5B bullet says so.
**5A — baked Lottie is done and merged.** It
emits a bounded Lottie subset (static circle/rectangle/polygon/group geometry;
baked position, rotation, scale and alpha; fixed duration and frame rate;
`text` refused outright per R17) that plays with no Marey or Matter.js code at
playback.
**Read `docs/plans/2026-09-11-phase-5a-baked-lottie.md`'s execution
notes before Phase 5B**: they record four defects execution found in the plan
itself beyond the three its self-review names, the two review findings that
matter most (a fixture and a mutation that each **could not have produced the
other answer** — the §2a trap in two new disguises), and the phase's process
record of seven interruptions, which is the strongest evidence yet for
committing as you go. The encoder boundary and the opacity asymmetry are
documented in `renderer.md`; design §11's two dated corrections record what was
measured in a real player and what an earlier draft overclaimed.
**4 — composition and export foundation is done
and merged**, fast-forwarded onto `main` with no merge commit; its last commit
is `2e72ef7`. The independent whole-branch review AGENT-LESSONS §8 requires
found three Important defects and twenty Minor findings — consistent with
every phase that has had one so far — a single fix wave addressed all of them,
and the scoped re-review of that wave passed with no finding left open.
Its execution notes record two of the plan's own claims
that execution measured false, the ten fixture defects found during execution by
verifying its code blocks rather than pasting them, and the deferred findings
Phase 5A inherited — the first of which was that `compiler.worker.ts` had
no automated test and was rewritten wholesale in that phase. **Phase 5A closed
that one**; one Phase 4 finding remains open, recorded under "Inherited, still
open" in 5A's notes.
**3C — motion primitives is done and merged** (`delay` on
`animate`, `origin` on shapes, and a zero-`scale` rule scoped to the objects
that take part in physics), and its independent whole-branch review is
complete. **Read
`docs/plans/2026-09-09-phase-3c-motion-primitives.md`'s execution
notes before starting Phase 5B** — export bakes whatever the language can
express, and 3C's notes record which of its guarantees are pinned by tests and
which rest on an unreachability argument. Phase 3B is **done and merged**. Full
phase history and prior decisions (D1–D18, R1) are in
`roadmap-and-process.md`, whose Phase 5A bullet must be updated in the same
edit as this line.

Work on a branch, not `main`.
