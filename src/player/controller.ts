import { compile } from "../package";
import { MOTION_MODES } from "../compiler/compileSource";
import type { MotionMode } from "../compiler/compileSource";
import { describeIR } from "../compiler/derive/describe";
import { secondsToTicks, timeToTick, tickToTime } from "../compiler/sceneIR";
import type { IRSceneNode } from "../compiler/sceneIR";
import type { CompilerError } from "../compiler/types";

export type PlayerErrorCode =
  | "PLAYER_NO_SOURCE"
  | "PLAYER_FETCH_FAILED"
  | "PLAYER_COMPILE_FAILED"
  | "PLAYER_FONT_UNAVAILABLE"
  | "PLAYER_RENDER_FAILED";

export class PlayerError extends Error {
  readonly code: PlayerErrorCode;
  constructor(code: PlayerErrorCode, message: string) {
    super(message);
    this.code = code;
    this.name = "PlayerError";
  }
}

/** What `<marey-player motion>` can say. `auto` follows the viewer's preference. */
export type MotionSetting = "auto" | MotionMode;

/** The `motion` attribute's value; anything unknown, or no attribute, is `auto`. */
export function parseMotion(attribute: string | null): MotionSetting {
  return MOTION_MODES.find((mode) => mode === attribute) ?? "auto";
}

/** The variant to compile for a setting and the viewer's `prefers-reduced-motion`. */
export function resolveMotion(setting: MotionSetting, prefersReduced: boolean): MotionMode {
  if (setting !== "auto") return setting;
  return prefersReduced ? "reduced" : "full";
}

/**
 * Structurally identical to the renderer's `PlaybackState`. It is redeclared
 * rather than imported so nothing under `src/player/` reaches the renderer
 * (and through it pixi.js) except the lazily loaded `render.ts`.
 */
export interface PlayheadState {
  readonly tick: number;
  readonly playing: boolean;
  readonly endTick: number | null;
  readonly reachedTick: number;
}

export interface PlayerMount {
  play(): void;
  pause(): void;
  /** Recorded only; the mount performs it on its next frame and leaves playback paused. */
  seek(tick: number): void;
  /** Whether a recorded seek is still waiting for that frame. */
  hasPendingSeek(): boolean;
  restart(): void;
  subscribe(listener: (s: PlayheadState) => void): () => void;
  getState(): PlayheadState;
  liveFramesHash(ticks: readonly number[]): Promise<string>;
  destroy(): void;
}

export type MountFn = (
  ir: IRSceneNode,
  start: { tick: number; playing: boolean },
) => Promise<PlayerMount>;

/** Rejects with a `PlayerError` for NO_SOURCE and FETCH_FAILED. */
export type SourceLoader = () => Promise<string>;

export interface ControllerOptions {
  autoplay: () => boolean;
  loop: () => boolean;
  /** Whether the viewer asked for less motion, which suppresses autoplay in every mode. */
  reducedMotion: () => boolean;
  /** The variant to compile. Read when a source is compiled and by `refreshMotion()`. */
  motion: () => MotionMode;
  /**
   * The description (`describeIR`) of the variant just compiled, or null once
   * there is no compiled scene: from the start of a load until it compiles,
   * so a load that fails leaves none.
   */
  onDescription(description: string | null): void;
  onReady(info: { width: number; height: number; duration: number }): void;
  onError(code: PlayerErrorCode, message: string, errors: ReadonlyArray<CompilerError>): void;
  onEnded(): void;
  /** A mount was adopted: the scene is drawing, so an earlier mount failure no longer applies. */
  onMounted(): void;
  /** For the controls UI. Also fired when the mount is torn down or rebuilt. */
  onState(s: PlayheadState): void;
}

interface Playhead {
  tick: number;
  playing: boolean;
}

/**
 * All of the player's behaviour that does not touch the DOM or a canvas, so it
 * can be tested in Node against a fake mount. The custom element is a shell
 * around this class.
 *
 * Asynchrony is the hard part: a load and a mount can each finish after the
 * world moved on (a newer load, the element leaving view). Every result is
 * checked against the generation it started under and dropped, or a mount
 * destroyed, when it is stale. A change of motion mode is one more mount
 * attempt, of the other variant, so the same check covers it.
 */
export class PlayerController {
  private loadGen = 0;
  /** Bumped by every mountNow, detach and load: identifies one mount attempt. */
  private mountGen = 0;
  private _ir: IRSceneNode | null = null;
  private _source: string | null = null;
  /** The variant `_ir` is. */
  private motion: MotionMode = "full";
  private _errors: ReadonlyArray<CompilerError> = [];
  private _mount: PlayerMount | null = null;
  private mountFn: MountFn | null = null;
  private attached = false;
  private unsubscribe: (() => void) | null = null;
  private wasPlaying = false;
  /** Where the scene resumes when the next mount starts. */
  private stored: Playhead = { tick: 0, playing: false };
  /** The last state seen or set, so unmounted reads and `onState` stay coherent. */
  private shown: PlayheadState = { tick: 0, playing: false, endTick: null, reachedTick: 0 };
  /** A seek that should resume playing once the mount reports reaching its tick. */
  private resumeAt: number | null = null;
  /**
   * The tick of the last seek sent to the mount, until the mount performs it.
   * While the mount reports a pending seek, its own tick is the one from
   * before the seek, so this is what the getter and the UI show instead.
   */
  private seekTarget: number | null = null;

  private readonly options: ControllerOptions;

  constructor(options: ControllerOptions) {
    this.options = options;
  }

  async load(loader: SourceLoader): Promise<void> {
    const gen = ++this.loadGen;
    this.teardownMount();
    this.mountGen++;
    this._ir = null;
    this._source = null;
    this._errors = [];
    this.options.onDescription(null);

    let source: string;
    try {
      source = await loader();
    } catch (e) {
      if (gen !== this.loadGen) return;
      const code = e instanceof PlayerError ? e.code : "PLAYER_FETCH_FAILED";
      this.options.onError(code, e instanceof Error ? e.message : String(e), []);
      return;
    }
    if (gen !== this.loadGen) return;

    const ir = this.compileVariant(source);
    if (ir === null) {
      this.options.onError("PLAYER_COMPILE_FAILED", "The scene did not compile.", this._errors);
      return;
    }

    this._source = source;
    const poster = this.endTick ?? 0;
    this.stored =
      this.options.autoplay() && !this.options.reducedMotion()
        ? { tick: 0, playing: true }
        : { tick: poster, playing: false };
    this.shown = { ...this.stored, endTick: this.endTick, reachedTick: this.stored.tick };
    this.options.onReady({
      width: ir.width,
      height: ir.height,
      duration: ir.duration ?? Infinity,
    });
    this.options.onState(this.shown);
    if (this.attached) await this.mountNow();
  }

  async attach(mount: MountFn): Promise<void> {
    this.mountFn = mount;
    this.attached = true;
    if (this._ir) await this.mountNow();
  }

  detach(): void {
    this.attached = false;
    this.mountGen++;
    // Off screen already, or still loading: there is nothing to put away. The
    // exception is a remount for a motion change, the one mount that starts an
    // indefinite scene past tick 0, left while it is pending.
    const indefinite = this._ir?.duration === null;
    if (!this._mount && !(indefinite && this.stored.tick !== 0)) return;
    this.takeDownMount();
    // An indefinite scene has no position worth keeping: its physics cannot
    // be resumed from a tick without replaying it (spec §4.4).
    if (indefinite) {
      this.stored = { ...this.stored, tick: 0 };
      this.shown = { ...this.shown, tick: 0, reachedTick: 0 };
    }
    this.options.onState(this.shown);
  }

  /**
   * Call when what `options.motion()` answers may have changed. Compiles the
   * other variant from the source already loaded and, in view, remounts on the
   * same tick with the play state kept: the reduced variant keeps every start,
   * end and duration, so a tick is the same moment in both (Phase 10C spec
   * §4.3). An indefinite scene keeps its tick too, replayed from 0.
   */
  async refreshMotion(): Promise<void> {
    const source = this._source;
    // No source means a load is in flight, which compiles in the mode it finds
    // when its source arrives, or that the load failed: nothing to recompile.
    if (source === null || this.options.motion() === this.motion) return;
    this.takeDownMount();
    // A mode changes no diagnostic, so a source that compiled still does.
    this.compileVariant(source);
    // mountNow() makes a mount still pending, of the old variant, stale.
    if (this.attached) await this.mountNow();
  }

  play(): void {
    if (this._mount && this.seekPending()) {
      const target = this.seekTarget!;
      if (target === this.endTick) {
        // Play at the end starts again from tick 0 (spec §3.4); restart()
        // also drops the recorded seek.
        return this.restart();
      }
      // The recorded seek will leave playback paused when the next frame
      // performs it, so playing from the old tick now would be undone. Resume
      // once the seek lands, as a set on a playing embed does.
      this.resumeAt = target;
      this.shown = { ...this.shown, tick: target, playing: true };
      this.options.onState(this.shown);
      return;
    }
    this.resumeAt = null;
    if (this._mount) return this._mount.play();
    const end = this.endTick;
    this.stored = { tick: end !== null && this.stored.tick === end ? 0 : this.stored.tick, playing: true };
    this.syncShownFromStored();
  }

  pause(): void {
    this.resumeAt = null;
    if (this._mount) return this._mount.pause();
    this.stored = { ...this.stored, playing: false };
    this.syncShownFromStored();
  }

  restart(): void {
    this.resumeAt = null;
    // Playback.restart() drops its own recorded seek; the getter follows tick 0.
    this.seekTarget = null;
    if (this._mount) return this._mount.restart();
    this.stored = { tick: 0, playing: true };
    this.syncShownFromStored();
  }

  get currentTime(): number {
    return this._ir ? tickToTime(this.shown.tick) : 0;
  }

  set currentTime(seconds: number) {
    if (!this._ir || !Number.isFinite(seconds)) return;
    const end = this.endTick;
    const target = Math.min(Math.max(timeToTick(seconds), 0), end ?? this.shown.reachedTick);
    const wasPlaying = this._mount
      ? this._mount.getState().playing || this.resumeAt !== null
      : this.stored.playing;
    this.resumeAt = null;
    this.shown = { ...this.shown, tick: target, reachedTick: Math.max(this.shown.reachedTick, target) };
    if (this._mount) {
      this._mount.seek(target);
      this.seekTarget = target;
      // A seek leaves playback paused; a video keeps playing through a seek.
      // Landing on the end is the exception: play() there would replay.
      if (wasPlaying && target !== end) this.resumeAt = target;
    } else {
      this.stored = { tick: target, playing: wasPlaying && target !== end };
    }
  }

  get duration(): number {
    return this._ir ? (this._ir.duration ?? Infinity) : NaN;
  }

  get paused(): boolean {
    // A play() armed to resume after a pending seek counts as playing.
    return this._mount ? !(this._mount.getState().playing || this.resumeAt !== null) : !this.stored.playing;
  }

  get errors(): ReadonlyArray<CompilerError> {
    return this._errors;
  }

  get ir(): IRSceneNode | null {
    return this._ir;
  }

  get source(): string | null {
    return this._source;
  }

  get mounted(): PlayerMount | null {
    return this._mount;
  }

  private get endTick(): number | null {
    return this._ir && this._ir.duration !== null ? secondsToTicks(this._ir.duration) : null;
  }

  /** Compiles `source` in the current mode into `_ir`, or into `_errors` and null. */
  private compileVariant(source: string): IRSceneNode | null {
    const motion = this.options.motion();
    const out = compile(source, { motion });
    if (!out.ok || out.ir === null) {
      this._errors = out.errors;
      return null;
    }
    this.motion = motion;
    this._ir = out.ir;
    this.options.onDescription(this.describeOrNull(out.ir));
    return out.ir;
  }

  /**
   * The description is an aid beside the scene, so a fault in it leaves the
   * scene without one (as a failed load does) rather than stopping it
   * mounting.
   */
  private describeOrNull(ir: IRSceneNode): string | null {
    try {
      return describeIR(ir);
    } catch {
      return null;
    }
  }

  /** Stores where the mount is, if there is one, for the next mount to start from, and destroys it. */
  private takeDownMount(): void {
    const m = this._mount;
    if (!m) return;
    const s = m.getState();
    this.stored = this.playheadOf(s);
    // Until the next mount reports for itself. It will have reached only the
    // tick it starts on, which is how far an indefinite scene can be sought.
    this.shown = { ...s, ...this.stored, reachedTick: this.stored.tick };
    this.teardownMount();
  }

  /** The playhead as the reader asked for it, counting a seek the mount has not performed. */
  private playheadOf(s: PlayheadState): Playhead {
    if (!this.seekPending()) return { tick: s.tick, playing: s.playing };
    // The mount's own state is the one from before the seek. Playback goes on
    // from the target exactly when a resume is armed; a playing scene sought
    // to its end has none armed, and starts over there if it loops.
    const target = this.seekTarget!;
    if (s.playing && target === s.endTick && this.options.loop()) return { tick: 0, playing: true };
    return { tick: target, playing: this.resumeAt !== null };
  }

  private syncShownFromStored(): void {
    this.shown = { ...this.shown, tick: this.stored.tick, playing: this.stored.playing };
    this.options.onState(this.shown);
  }

  private teardownMount(): void {
    this.unsubscribe?.();
    this.unsubscribe = null;
    this._mount?.destroy();
    this._mount = null;
    this.resumeAt = null;
    this.seekTarget = null;
  }

  /**
   * Whether the seek this controller last sent is still unperformed. Asked of
   * the mount rather than guessed from a state: a pause() that happens to stop
   * on the target tick reports the same state as the performed seek would.
   */
  private seekPending(): boolean {
    return this.seekTarget !== null && this._mount !== null && this._mount.hasPendingSeek();
  }

  private async mountNow(): Promise<void> {
    const ir = this._ir;
    const mountFn = this.mountFn;
    if (!ir || !mountFn || this._mount) return;
    const gen = ++this.mountGen;
    const start = { ...this.stored };
    this.options.onState({ ...this.shown, tick: start.tick, playing: start.playing });

    let mount: PlayerMount;
    try {
      mount = await mountFn(ir, start);
    } catch (e) {
      if (gen !== this.mountGen) return;
      const code = e instanceof PlayerError ? e.code : "PLAYER_RENDER_FAILED";
      this.options.onError(code, e instanceof Error ? e.message : String(e), []);
      return;
    }
    if (gen !== this.mountGen) {
      mount.destroy();
      return;
    }

    this._mount = mount;
    this.wasPlaying = mount.getState().playing;
    this.unsubscribe = mount.subscribe((s) => this.onMountState(s));
    this.reconcile(mount);
    this.options.onMounted();
  }

  /**
   * While a mount is pending, play(), pause(), restart() and the currentTime
   * setter only update `stored`, and the mount started from the copy taken
   * before it was awaited. Apply what changed in that window the way each
   * method's mounted branch would have, so the reader's input is not lost and
   * the getters agree with the screen.
   */
  private reconcile(mount: PlayerMount): void {
    const want = this.stored;
    const now = mount.getState();
    if (want.tick !== now.tick) {
      mount.seek(want.tick);
      this.seekTarget = want.tick;
      // As the setter does: a seek leaves playback paused, so a playing intent
      // resumes once it lands, except on the end tick, where play() replays.
      if (want.playing && want.tick !== this.endTick) this.resumeAt = want.tick;
      else if (now.playing) mount.pause();
    } else if (want.playing !== now.playing) {
      if (want.playing) mount.play();
      else mount.pause();
    }
    const s = mount.getState();
    this.shown = this.seekPending()
      ? { ...s, tick: want.tick, playing: s.playing || this.resumeAt !== null, reachedTick: Math.max(s.reachedTick, want.tick) }
      : s;
    this.options.onState(this.shown);
  }

  private onMountState(s: PlayheadState): void {
    if (this.seekPending()) {
      // A play() or pause() notified before the next frame performs the seek:
      // its tick is the old one. Keep the target on show (spec §3.3: the getter
      // returns the new time until the seek is performed) and take the rest.
      const target = this.seekTarget!;
      this.shown = { ...s, tick: target, playing: s.playing || this.resumeAt !== null, reachedTick: Math.max(s.reachedTick, target) };
      this.wasPlaying = s.playing;
      this.options.onState(this.shown);
      return;
    }
    this.seekTarget = null;
    this.shown = s;
    // Settle ending detection and tell the UI before resuming: the real
    // playback notifies synchronously from play(), so resuming first would
    // re-enter this method and then overwrite its fresher state with this
    // stale one.
    const ended = s.endTick !== null && s.tick === s.endTick && !s.playing && this.wasPlaying;
    this.wasPlaying = s.playing;
    this.options.onState(s);
    if (this.resumeAt !== null && s.tick === this.resumeAt) {
      this.resumeAt = null;
      this._mount?.play();
    }
    if (!ended) return;
    if (this.options.loop()) this._mount?.restart();
    else this.options.onEnded();
  }
}
