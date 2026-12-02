import type {
  IRAnimation,
  IRColor,
  IREasing,
  IRFit,
  IRObjectNode,
  IRObjectProps,
  IRPhysics,
  IRPoint,
  IRSceneNode,
  IRSequenceStep,
} from "../sceneIR";
import type { SamplerPlan } from "./exportContract";
import { colorToInt } from "../renderer/color";

/**
 * `marey export --format c`: a scene as one C99 header of `static const`
 * data, laid out as `runtime/c/marey.h` declares (Phase 10D spec §2).
 *
 * Pure: the IR, the export's plan and, when the scene has physics, the
 * frames the reference runtime sampled in the same export, in; the header's
 * text out. Two calls with the same arguments give the same bytes.
 *
 * Every double is written as an exact C99 hexadecimal floating constant
 * (`hexFloat`), so the C side starts from the doubles the reference runtime
 * uses, and every string as a C string literal of its UTF-8 bytes, with
 * every byte outside printable ASCII as a three-digit octal escape.
 *
 * An object the physics world moves, one whose own props or own sequence
 * steps carry `physics` (`hasPhysicsAnywhere`), is written as a track: its
 * sampled snapshot in every frame, and no timeline. Its descendants are not:
 * they are written as ordinary objects, evaluated in its local frame, since
 * a body moves only its own container.
 */

/**
 * What this module reads of a sampled frame: `FrameSnapshot`
 * (`renderer/frameSampler.ts`), restated so that the CLI, which imports
 * `cIdentifier` from here, does not take in the renderer's types.
 */
export interface SampledFrame {
  readonly index: number;
  readonly objects: ReadonlyArray<{
    readonly id: string;
    readonly x: number;
    readonly y: number;
    readonly rotation: number;
    readonly scaleX: number;
    readonly scaleY: number;
    readonly alpha: number;
    readonly visible: boolean;
    readonly color: number | null;
  }>;
}

/** The C value of a group's `color`, which the snapshot reports as null. */
const COLOR_NONE = -1;

// ---------------------------------------------------------------------------
// Numbers and strings.

const scratch = new DataView(new ArrayBuffer(8));

/**
 * `x` as an exact C99 hexadecimal floating constant: `0x1.9p+9` for 800,
 * `0x0.0000000000001p-1022` for the smallest subnormal, `-0x0p+0` for -0.
 * The significand is the double's 52 stored bits in 13 hex digits, trailing
 * zeros dropped, so the constant names exactly one double and a C compiler
 * or `strtod` reads it back bit for bit. (`Number.prototype.toString(16)`
 * writes a hex fraction, not this, and is not used.) NaN and the infinities
 * have no such constant and are refused.
 */
export function hexFloat(x: number): string {
  if (!Number.isFinite(x)) {
    throw new Error(`[export] A C header cannot hold the number ${x}.`);
  }
  scratch.setFloat64(0, x);
  const bits = scratch.getBigUint64(0);
  const sign = bits >> 63n ? "-" : "";
  const exponent = Number((bits >> 52n) & 0x7ffn);
  const mantissa = bits & 0xfffffffffffffn;
  if (exponent === 0 && mantissa === 0n) return `${sign}0x0p+0`;
  const digits = mantissa.toString(16).padStart(13, "0").replace(/0+$/, "");
  const fraction = digits === "" ? "" : `.${digits}`;
  if (exponent === 0) return `${sign}0x0${fraction}p-1022`;
  const e = exponent - 1023;
  return `${sign}0x1${fraction}p${e >= 0 ? "+" : ""}${e}`;
}

/** The UTF-8 bytes of `s`, which must be well formed and hold no U+0000. */
function utf8(s: string): number[] {
  const out: number[] = [];
  for (let i = 0; i < s.length; i++) {
    const unit = s.charCodeAt(i);
    let cp = unit;
    if (unit >= 0xd800 && unit <= 0xdbff) {
      const low = s.charCodeAt(i + 1);
      if (!(low >= 0xdc00 && low <= 0xdfff)) {
        throw new Error(`[export] A C header cannot hold the string ${JSON.stringify(s)}: it has a lone surrogate.`);
      }
      cp = 0x10000 + ((unit - 0xd800) << 10) + (low - 0xdc00);
      i++;
    } else if (unit >= 0xdc00 && unit <= 0xdfff) {
      throw new Error(`[export] A C header cannot hold the string ${JSON.stringify(s)}: it has a lone surrogate.`);
    }
    if (cp === 0) {
      throw new Error(`[export] A C header cannot hold the string ${JSON.stringify(s)}: C strings end at U+0000.`);
    }
    if (cp < 0x80) out.push(cp);
    else if (cp < 0x800) out.push(0xc0 | (cp >> 6), 0x80 | (cp & 0x3f));
    else if (cp < 0x10000) out.push(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
    else out.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 0x3f), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
  }
  return out;
}

/**
 * The longest string a literal may hold. C99 (5.2.4.1) only requires
 * compilers to accept 4095 characters in one, and `-pedantic` warns past it.
 * Text cannot reach it (TYPE_TEXT_TOO_LONG caps `content` at 500 UTF-16
 * units, at most 1500 bytes); only an id nested absurdly deep could.
 */
const MAX_LITERAL_BYTES = 4095;

/**
 * `bytes` as a C string literal. Printable ASCII stays as it is, except `"`
 * and `\`, escaped, and `?`, written `\?` so that no `??x` trigraph forms.
 * Every other byte is a three-digit octal escape: unlike `\x`, which takes
 * every hex digit that follows it, an octal escape ends after three digits,
 * so the character after it can never be read into it.
 */
function cStringLiteral(bytes: readonly number[]): string {
  let out = '"';
  for (const b of bytes) {
    if (b === 0x22) out += '\\"';
    else if (b === 0x5c) out += "\\\\";
    else if (b === 0x3f) out += "\\?";
    else if (b >= 0x20 && b < 0x7f) out += String.fromCharCode(b);
    else out += `\\${b.toString(8).padStart(3, "0")}`;
  }
  return `${out}"`;
}

// ---------------------------------------------------------------------------
// The identifier.

const C_KEYWORDS = new Set([
  "auto", "break", "case", "char", "const", "continue", "default", "do", "double", "else", "enum",
  "extern", "float", "for", "goto", "if", "inline", "int", "long", "register", "restrict", "return",
  "short", "signed", "sizeof", "static", "struct", "switch", "typedef", "union", "unsigned", "void",
  "volatile", "while", "bool", "true", "false",
]);

/**
 * The scene identifier for a header written to `outPath`: the file name
 * without its directory and its last extension, with every character that
 * cannot appear in a C identifier replaced by `_` (`out/bar-chart.h` gives
 * `bar_chart`). It gets a `scene_` prefix when it would not start with a
 * letter (C reserves a leading underscore at file scope), when it is a C
 * keyword, and when it would start with `marey` in any case, the runtime's
 * own prefix. Pure, and the same whichever separator the path uses.
 */
export function cIdentifier(outPath: string): string {
  const cut = Math.max(outPath.lastIndexOf("/"), outPath.lastIndexOf("\\"));
  const file = cut >= 0 ? outPath.slice(cut + 1) : outPath;
  const dot = file.lastIndexOf(".");
  const stem = dot > 0 ? file.slice(0, dot) : file;
  let name = "";
  for (const ch of stem) name += /^[A-Za-z0-9_]$/.test(ch) ? ch : "_";
  const needsPrefix =
    !/^[A-Za-z]/.test(name) || C_KEYWORDS.has(name) || /^marey/i.test(name);
  return needsPrefix ? `scene_${name}` : name;
}

const IDENTIFIER = /^[A-Za-z][A-Za-z0-9_]*$/;

// ---------------------------------------------------------------------------
// Which objects are replayed from tracks.

/** `physicsSync.ts`'s `stepHasPhysics`, on the IR. */
function stepHasPhysics(step: IRSequenceStep): boolean {
  if ("type" in step && step.type === "parallel") {
    return step.steps.some((sub) => !("property" in sub));
  }
  return !("property" in step);
}

/**
 * Whether the physics world moves this object: it has a `physics` block of
 * its own, or one in a step (or a `parallel` sub-step) of its sequence. The
 * same rule `physicsSync.ts`'s `hasPhysicsAnywhere` applies to a built
 * container when it decides which objects get a body; `cHeader.test.ts`
 * holds the two to each other. A descendant does not inherit it.
 */
export function hasPhysicsAnywhere(props: IRObjectProps): boolean {
  if (props.physics) return true;
  return props.sequences.some((seq) => seq.steps.some(stepHasPhysics));
}

// ---------------------------------------------------------------------------
// The layout: the header's arrays as values, before any C is written.

export type CValueKind = "none" | "number" | "point" | "color";

export interface CValue {
  readonly kind: CValueKind;
  readonly x: number;
  readonly y: number;
  readonly color: number;
}

export interface CAnimation {
  readonly property: IRAnimation["property"];
  readonly easing: IREasing;
  readonly loop: boolean;
  readonly yoyo: boolean;
  readonly handoff: boolean;
  readonly to: CValue;
  readonly from: CValue;
  readonly duration: number;
  readonly delay: number;
  readonly bounce: number;
}

export interface CStep {
  readonly parallel: boolean;
  readonly first: number;
  readonly count: number;
}

export interface CObject {
  readonly id: string;
  readonly kind: IRObjectProps["kind"];
  readonly parent: number;
  readonly end: number;
  readonly x: number;
  readonly y: number;
  readonly rotation: number;
  readonly scaleX: number;
  readonly scaleY: number;
  readonly alpha: number;
  readonly originX: number;
  readonly originY: number;
  readonly color: number;
  readonly layer: number;
  readonly radius: number;
  readonly width: number;
  readonly height: number;
  readonly pointFirst: number;
  readonly pointCount: number;
  readonly thickness: number;
  readonly content: string | null;
  readonly fontSize: number;
  readonly animationFirst: number;
  readonly animationCount: number;
  readonly hasSequence: boolean;
  readonly stepFirst: number;
  readonly stepCount: number;
  /** -1 when evaluated; else the index of its track. */
  readonly track: number;
}

export interface CTrackFrame {
  readonly x: number;
  readonly y: number;
  readonly rotation: number;
  readonly scaleX: number;
  readonly scaleY: number;
  readonly alpha: number;
  readonly visible: boolean;
  readonly color: number;
}

export interface CSceneLayout {
  readonly width: number;
  readonly height: number;
  readonly background: number;
  readonly fit: IRFit;
  readonly duration: number | null;
  readonly fps: number;
  readonly frameCount: number;
  readonly objects: readonly CObject[];
  readonly animations: readonly CAnimation[];
  readonly steps: readonly CStep[];
  readonly points: readonly IRPoint[];
  readonly trackCount: number;
  /** Track t's frame f at `t * frameCount + f`. */
  readonly trackFrames: readonly CTrackFrame[];
}

/** What `marey export --format c` prints about the header it wrote (spec §2, "Resource figures"). */
export interface CHeaderCounts {
  readonly objects: number;
  readonly animations: number;
  readonly steps: number;
  readonly tracks: number;
  /** Tracks times frames: the number of `marey_track_frame` rows. */
  readonly bakedFrames: number;
}

const NO_VALUE: CValue = Object.freeze({ kind: "none", x: 0, y: 0, color: 0 });

function cValue(value: number | IRPoint | IRColor | null): CValue {
  if (value === null) return NO_VALUE;
  if (typeof value === "string") return { kind: "color", x: 0, y: 0, color: colorToInt(value) };
  if (typeof value === "number") return { kind: "number", x: value, y: 0, color: 0 };
  return { kind: "point", x: value.x, y: value.y, color: 0 };
}

function cAnimation(anim: IRAnimation): CAnimation {
  return {
    property: anim.property,
    easing: anim.easing,
    loop: anim.loop,
    yoyo: anim.yoyo,
    handoff: anim.handoff,
    to: cValue(anim.to),
    from: cValue(anim.from),
    duration: anim.duration,
    delay: anim.delay,
    bounce: anim.bounce,
  };
}

/**
 * The header's arrays for `ir`. `frames` are the snapshots the reference
 * runtime sampled under `plan`; they are read only for objects with physics,
 * and required when there are any.
 */
export function layoutCScene(
  ir: IRSceneNode,
  plan: SamplerPlan,
  frames?: ReadonlyArray<SampledFrame>,
): CSceneLayout {
  const objects: CObject[] = [];
  const animations: CAnimation[] = [];
  const steps: CStep[] = [];
  const points: IRPoint[] = [];
  const baked: string[] = [];

  const visit = (node: IRObjectNode, parent: number): void => {
    const props = node.props;
    const index = objects.length;
    // Reserved now so the children land after it; filled in once `end` is known.
    objects.push(undefined as unknown as CObject);

    const isGroup = props.kind === "group";
    const position = isGroup ? props.transform.position : props.position;
    const scale = isGroup ? props.transform.scale : props.scale;
    const rotation = isGroup ? props.transform.rotation : props.rotation;
    const origin = isGroup ? { x: 0, y: 0 } : props.origin;

    let pointFirst = 0;
    let pointCount = 0;
    if (props.kind === "polygon" || props.kind === "line") {
      pointFirst = points.length;
      pointCount = props.points.length;
      for (const p of props.points) points.push({ x: p.x, y: p.y });
    }

    const track = hasPhysicsAnywhere(props) ? baked.push(node.id) - 1 : -1;

    let animationFirst = 0;
    let animationCount = 0;
    let hasSequence = false;
    let stepFirst = 0;
    let stepCount = 0;
    if (track < 0) {
      animationFirst = animations.length;
      animationCount = props.animations.length;
      for (const anim of props.animations) animations.push(cAnimation(anim));
      // The validator allows one `sequence` per object (TYPE_ONE_STORY), and
      // `SceneRuntime.collectData` reads only `sequences[0]`.
      const sequence = props.sequences[0];
      if (sequence) {
        hasSequence = true;
        // Every step's animations first, then the steps, so each step can
        // point at a contiguous run.
        const runs = sequence.steps.map((step) => {
          const subs: ReadonlyArray<IRAnimation | IRPhysics> =
            "type" in step && step.type === "parallel" ? step.steps : [step as IRAnimation | IRPhysics];
          const first = animations.length;
          for (const sub of subs) {
            // A physics step makes the object a track, so none reaches here.
            if (!("property" in sub)) {
              throw new Error(`[export] '${node.id}' has a physics step but was not written as a track.`);
            }
            animations.push(cAnimation(sub));
          }
          return { parallel: "type" in step && step.type === "parallel", first, count: subs.length };
        });
        stepFirst = steps.length;
        stepCount = runs.length;
        steps.push(...runs);
      }
    }

    for (const child of node.children) visit(child, index);

    objects[index] = {
      id: node.id,
      kind: props.kind,
      parent,
      end: objects.length,
      x: position.x,
      y: position.y,
      rotation,
      scaleX: scale.x,
      scaleY: scale.y,
      alpha: props.alpha,
      originX: origin.x,
      originY: origin.y,
      color: isGroup ? COLOR_NONE : colorToInt(props.color),
      layer: props.layer,
      radius: props.kind === "circle" ? props.radius : 0,
      width: props.kind === "rectangle" ? props.width : 0,
      height: props.kind === "rectangle" ? props.height : 0,
      pointFirst,
      pointCount,
      thickness: props.kind === "line" ? props.thickness : 0,
      content: props.kind === "text" ? props.content : null,
      fontSize: props.kind === "text" ? props.fontSize : 0,
      animationFirst,
      animationCount,
      hasSequence,
      stepFirst,
      stepCount,
      track,
    };
  };
  for (const node of ir.children) visit(node, -1);

  const trackFrames: CTrackFrame[] = [];
  if (baked.length > 0) {
    if (!frames) {
      throw new Error("[export] The scene has physics, so its C header needs the frames the reference runtime sampled.");
    }
    if (frames.length !== plan.frameCount) {
      throw new Error(`[export] ${frames.length} sampled frames were given for a plan of ${plan.frameCount}.`);
    }
    for (const id of baked) {
      for (const frame of frames) {
        const s = frame.objects.find((o) => o.id === id);
        if (!s) throw new Error(`[export] Frame ${frame.index} has no snapshot of '${id}'.`);
        trackFrames.push({
          x: s.x,
          y: s.y,
          rotation: s.rotation,
          scaleX: s.scaleX,
          scaleY: s.scaleY,
          alpha: s.alpha,
          visible: s.visible,
          color: s.color ?? COLOR_NONE,
        });
      }
    }
  }

  return {
    width: ir.width,
    height: ir.height,
    background: colorToInt(ir.background),
    fit: ir.fit,
    duration: ir.duration,
    fps: plan.fps,
    frameCount: plan.frameCount,
    objects,
    animations,
    steps,
    points,
    trackCount: baked.length,
    trackFrames,
  };
}

export function cHeaderCounts(layout: CSceneLayout): CHeaderCounts {
  return {
    objects: layout.objects.length,
    animations: layout.animations.length,
    steps: layout.steps.length,
    tracks: layout.trackCount,
    bakedFrames: layout.trackFrames.length,
  };
}

// ---------------------------------------------------------------------------
// The C text.

const KIND: Readonly<Record<IRObjectProps["kind"], string>> = {
  circle: "MAREY_KIND_CIRCLE",
  rectangle: "MAREY_KIND_RECTANGLE",
  polygon: "MAREY_KIND_POLYGON",
  line: "MAREY_KIND_LINE",
  text: "MAREY_KIND_TEXT",
  group: "MAREY_KIND_GROUP",
};

const FIT: Readonly<Record<IRFit, string>> = {
  contain: "MAREY_FIT_CONTAIN",
  cover: "MAREY_FIT_COVER",
  fill: "MAREY_FIT_FILL",
  none: "MAREY_FIT_NONE",
};

const EASING: Readonly<Record<IREasing, string>> = {
  linear: "MAREY_EASE_LINEAR",
  easeIn: "MAREY_EASE_IN",
  easeOut: "MAREY_EASE_OUT",
  easeInOut: "MAREY_EASE_IN_OUT",
  spring: "MAREY_EASE_SPRING",
  cut: "MAREY_EASE_CUT",
  hold: "MAREY_EASE_HOLD",
};

const VALUE_KIND: Readonly<Record<CValueKind, string>> = {
  none: "MAREY_VALUE_NONE",
  number: "MAREY_VALUE_NUMBER",
  point: "MAREY_VALUE_POINT",
  color: "MAREY_VALUE_COLOR",
};

/** `IRAnimation.property` is a plain string in the IR; the validator admits these five. */
const PROPERTY: Readonly<Record<string, string>> = {
  position: "MAREY_PROP_POSITION",
  scale: "MAREY_PROP_SCALE",
  rotation: "MAREY_PROP_ROTATION",
  alpha: "MAREY_PROP_ALPHA",
  color: "MAREY_PROP_COLOR",
};

function propertyCode(property: string): string {
  const code = PROPERTY[property];
  if (code === undefined) throw new Error(`[export] A C header cannot hold an animation of '${property}'.`);
  return code;
}

const flag = (b: boolean): string => (b ? "1" : "0");

/** A colour as C writes it: `0xRRGGBB`, or -1 for none. */
function colorText(c: number): string {
  return c === COLOR_NONE ? "-1" : `0x${c.toString(16).padStart(6, "0")}`;
}

/** A comment-safe rendering of an id, for the row comments. */
function commentText(s: string): string {
  return /^[\x20-\x7e]*$/.test(s) && !s.includes("*/") ? s : JSON.stringify(s).replace(/\*\//g, "*\\/").replace(/[^\x20-\x7e]/g, "?");
}

function valueText(v: CValue): string {
  return `{ ${VALUE_KIND[v.kind]}, ${hexFloat(v.x)}, ${hexFloat(v.y)}, ${colorText(v.color)} }`;
}

/**
 * The header for `ir`, under the C identifier `identifier` (`cIdentifier`
 * derives one from the output path). `frames` as `layoutCScene` takes them.
 */
export function cHeader(
  ir: IRSceneNode,
  plan: SamplerPlan,
  identifier: string,
  frames?: ReadonlyArray<SampledFrame>,
): string {
  return renderCHeader(layoutCScene(ir, plan, frames), identifier);
}

export function renderCHeader(layout: CSceneLayout, identifier: string): string {
  if (!IDENTIFIER.test(identifier)) {
    throw new Error(`[export] '${identifier}' is not a C identifier.`);
  }
  const id = identifier;
  const ID = identifier.toUpperCase();
  const counts = cHeaderCounts(layout);
  const lines: string[] = [];
  const out = (line = ""): void => {
    lines.push(line);
  };

  const stringRef = (text: string): string => {
    const bytes = utf8(text);
    if (bytes.length > MAX_LITERAL_BYTES) {
      throw new Error(
        `[export] A C header cannot hold a ${bytes.length}-byte string; C99 compilers need only accept ${MAX_LITERAL_BYTES}.`,
      );
    }
    return cStringLiteral(bytes);
  };

  out("/*");
  out(` * Marey scene \`${id}\`, written by \`marey export --format c\`.`);
  out(" *");
  out(` * ${hexOrInt(layout.width)}x${hexOrInt(layout.height)}, ${layout.frameCount} frames at ${layout.fps} fps. ` +
    `${counts.objects} objects (${counts.tracks} replayed from tracks),`);
  out(` * ${counts.animations} animations, ${counts.steps} sequence steps, ${counts.bakedFrames} baked frames.`);
  out(" * Static data for the runtime in runtime/c/; marey.h declares the layout.");
  out(" */");
  out(`#ifndef MAREY_SCENE_${ID}_H`);
  out(`#define MAREY_SCENE_${ID}_H`);
  out();
  out('#include "marey.h"');
  out();
  out(`#define ${ID}_OBJECT_COUNT ${counts.objects}`);
  out(`#define ${ID}_ANIMATION_COUNT ${counts.animations}`);
  out(`#define ${ID}_STEP_COUNT ${counts.steps}`);
  out(`#define ${ID}_POINT_COUNT ${layout.points.length}`);
  out(`#define ${ID}_TRACK_COUNT ${counts.tracks}`);
  out(`#define ${ID}_FRAME_COUNT ${layout.frameCount}`);
  out(`#define ${ID}_FPS ${layout.fps}`);
  out();

  if (layout.points.length > 0) {
    out(`static const marey_point ${id}_points[${ID}_POINT_COUNT] = {`);
    for (const p of layout.points) out(`  { ${hexFloat(p.x)}, ${hexFloat(p.y)} },`);
    out("};");
    out();
  }

  if (layout.animations.length > 0) {
    out(`static const marey_animation ${id}_animations[${ID}_ANIMATION_COUNT] = {`);
    layout.animations.forEach((a, i) => {
      out(`  { /* ${i} */`);
      out(`    .property = ${propertyCode(a.property)}, .easing = ${EASING[a.easing]},`);
      out(`    .loop = ${flag(a.loop)}, .yoyo = ${flag(a.yoyo)}, .handoff = ${flag(a.handoff)},`);
      out(`    .to = ${valueText(a.to)},`);
      out(`    .from = ${valueText(a.from)},`);
      out(`    .duration = ${hexFloat(a.duration)}, .delay = ${hexFloat(a.delay)}, .bounce = ${hexFloat(a.bounce)}`);
      out("  },");
    });
    out("};");
    out();
  }

  if (layout.steps.length > 0) {
    out(`static const marey_step ${id}_steps[${ID}_STEP_COUNT] = {`);
    for (const s of layout.steps) out(`  { ${flag(s.parallel)}, ${s.first}, ${s.count} },`);
    out("};");
    out();
  }

  if (layout.trackFrames.length > 0) {
    out(`static const marey_track_frame ${id}_track_frames[${ID}_TRACK_COUNT * ${ID}_FRAME_COUNT] = {`);
    layout.trackFrames.forEach((f, i) => {
      if (i % layout.frameCount === 0) {
        const t = i / layout.frameCount;
        const owner = layout.objects.find((o) => o.track === t)!;
        out(`  /* track ${t}: ${commentText(owner.id)} */`);
      }
      out(
        `  { ${hexFloat(f.x)}, ${hexFloat(f.y)}, ${hexFloat(f.rotation)}, ${hexFloat(f.scaleX)}, ` +
          `${hexFloat(f.scaleY)}, ${hexFloat(f.alpha)}, ${flag(f.visible)}, ${colorText(f.color)} },`,
      );
    });
    out("};");
    out();
  }

  const ids = layout.objects.map((o) => stringRef(o.id));
  const contents = layout.objects.map((o) => (o.content === null ? "0" : stringRef(o.content)));

  if (layout.objects.length > 0) {
    out(`static const marey_object ${id}_objects[${ID}_OBJECT_COUNT] = {`);
    layout.objects.forEach((o, i) => {
      out(`  { /* ${i}: ${commentText(o.id)} */`);
      out(`    .id = ${ids[i]}, .kind = ${KIND[o.kind]}, .parent = ${o.parent}, .end = ${o.end},`);
      out(`    .x = ${hexFloat(o.x)}, .y = ${hexFloat(o.y)}, .rotation = ${hexFloat(o.rotation)},`);
      out(`    .scale_x = ${hexFloat(o.scaleX)}, .scale_y = ${hexFloat(o.scaleY)}, .alpha = ${hexFloat(o.alpha)},`);
      out(`    .origin_x = ${hexFloat(o.originX)}, .origin_y = ${hexFloat(o.originY)}, .color = ${colorText(o.color)}, .layer = ${hexFloat(o.layer)},`);
      if (o.kind === "circle") out(`    .radius = ${hexFloat(o.radius)},`);
      if (o.kind === "rectangle") out(`    .width = ${hexFloat(o.width)}, .height = ${hexFloat(o.height)},`);
      if (o.kind === "polygon" || o.kind === "line") out(`    .point_first = ${o.pointFirst}, .point_count = ${o.pointCount},`);
      if (o.kind === "line") out(`    .thickness = ${hexFloat(o.thickness)},`);
      if (o.kind === "text") out(`    .content = ${contents[i]}, .font_size = ${hexFloat(o.fontSize)},`);
      if (o.track < 0) {
        out(`    .animation_first = ${o.animationFirst}, .animation_count = ${o.animationCount},`);
        out(`    .has_sequence = ${flag(o.hasSequence)}, .step_first = ${o.stepFirst}, .step_count = ${o.stepCount},`);
      }
      out(`    .track = ${o.track}`);
      out("  },");
    });
    out("};");
    out();
  }

  const array = (has: boolean, name: string): string => (has ? `${id}_${name}` : "0");
  out(`static const marey_scene ${id} = {`);
  out(`  .name = ${cStringLiteral(utf8(id))},`);
  out(`  .width = ${hexFloat(layout.width)}, .height = ${hexFloat(layout.height)},`);
  out(`  .background = ${colorText(layout.background)}, .fit = ${FIT[layout.fit]},`);
  out(`  .has_duration = ${flag(layout.duration !== null)}, .duration = ${hexFloat(layout.duration ?? 0)},`);
  out(`  .fps = ${ID}_FPS, .frame_count = ${ID}_FRAME_COUNT,`);
  out(`  .object_count = ${ID}_OBJECT_COUNT, .objects = ${array(layout.objects.length > 0, "objects")},`);
  out(`  .animation_count = ${ID}_ANIMATION_COUNT, .animations = ${array(layout.animations.length > 0, "animations")},`);
  out(`  .step_count = ${ID}_STEP_COUNT, .steps = ${array(layout.steps.length > 0, "steps")},`);
  out(`  .point_count = ${ID}_POINT_COUNT, .points = ${array(layout.points.length > 0, "points")},`);
  out(`  .track_count = ${ID}_TRACK_COUNT, .track_frames = ${array(layout.trackFrames.length > 0, "track_frames")}`);
  out("};");
  out();
  out(`#endif /* MAREY_SCENE_${ID}_H */`);
  return `${lines.join("\n")}\n`;
}

/** A dimension in the header's opening comment: the integer when it is one. */
function hexOrInt(x: number): string {
  return Number.isInteger(x) ? String(x) : hexFloat(x);
}
