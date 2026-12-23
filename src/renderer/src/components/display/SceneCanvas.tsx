import { useEffect, useMemo, useRef, useState, useEffectEvent } from "react";
import { useStore } from "@/store";
import { cx } from "@/lib/format";
import type { SceneFeed } from "./feed";
import { makeScene, resolveSettings, sceneDef } from "./scenes";
import {
  isGlScene,
  isThreeScene,
  NO_FOOT,
  type SceneFoot,
  type SceneHit,
  type SceneId,
} from "./scenes/types";
import { disposeRenderer, makeRenderer } from "./three";
import { frameDelta } from "./clock";
import { CATHODE_CURVES, CathodeFinish } from "./cathode";
import type * as THREE from "three";

/**
 * One scene, one animation loop. A 2D scene gets a canvas; a GL scene gets
 * a WebGL2 canvas and a 2D overlay above it for text and marks. Sizes to
 * its box, caps the pixel ratio (1.5 full-screen, 1 for the picker's tiles:
 * a 5K display would otherwise paint fourteen million pixels a frame), sits
 * still while the window is hidden, and draws one picture a second under
 * reduced motion. The scene's settings are resolved here from the store and handed
 * to the instance, so a change lands on the next frame. The canvases are
 * the effect's own children, never React's: a canvas that has ever held a
 * WebGL context cannot hand out a 2D one, nor a fresh GL one after
 * loseContext, so a scene switch (seen live 2026-09-06: a blank stage after
 * Dream) and StrictMode's double mount both need fresh elements.
 */

/** A PAGE LEFT RESTING (display/rest, a screen with the music stopped): every stage holds its
 *  last picture and draws nothing, as while the window is hidden, so a tablet's GPU isn't kept
 *  working all night behind a dimmed picture; the music starting again wakes them. A held stage
 *  still draws for HELD_DRAW_MS when it is mounted or resized, since a new or resized canvas is
 *  blank until a frame is drawn on it. */
let held = false;
const HELD_DRAW_MS = 500;
const heldListeners = new Set<() => void>();
export function holdStages(on: boolean): void {
  if (held === on) return;
  held = on;
  for (const l of heldListeners) l();
}

/** The hits each stage has been handed, by drum, kept on the stage as data-scene-hits (0.15.0):
 *  what a scene got to draw, whichever way the hits were made (the file's onsets, else the
 *  feed's own), readable from outside the loop. A few writes a second, only on a hit. */
const handed = new WeakMap<HTMLElement, Record<SceneHit["type"], number>>();
function countHits(stage: HTMLElement, hits: readonly SceneHit[]): void {
  const n = handed.get(stage) ?? { kick: 0, snare: 0, hat: 0 };
  for (const h of hits) n[h.type]++;
  handed.set(stage, n);
  stage.dataset.sceneHits = `kick ${n.kick} snare ${n.snare} hat ${n.hat}`;
}
export function SceneCanvas({
  scene,
  feed,
  mini = false,
  words = !mini,
  restsWithPage = true,
  foot = NO_FOOT,
  className,
}: {
  scene: SceneId;
  feed: SceneFeed;
  /** Whether the page's holds still it (holdStages: a resting page, Liner Notes over the page's
   *  scene). Not the Gallery tab's stage, which is what Liner Notes shows: held there, it drew
   *  half a second and then neither moved nor stepped. */
  restsWithPage?: boolean;
  mini?: boolean;
  /** Whether this canvas draws the lyric: the wall's default, never a thumbnail's, the Now
   *  Playing tile's own switch. Read each frame, so a toggle never rebuilds the scene. */
  words?: boolean;
  /** What its host stands over the canvas's foot (Display mode's strip and corners), read each
   *  frame like the words. */
  foot?: SceneFoot;
  className?: string;
}): React.JSX.Element {
  const wordsRef = useRef(words);
  wordsRef.current = words;
  const restsRef = useRef(restsWithPage);
  restsRef.current = restsWithPage;
  const footRef = useRef(foot);
  footRef.current = foot;
  const def = sceneDef(scene);
  const gl = def.kind === "gl" || def.kind === "three";
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const instRef = useRef<ReturnType<typeof makeScene> | null>(null);
  const [failed, setFailed] = useState(false);
  // bumped when a graphics context is lost: the scene mounts again on fresh canvases
  const [lost, setLost] = useState(0);
  const persisted = useStore((s) => s.settings.displaySceneSettings[scene]);
  const settings = useMemo(() => resolveSettings(def, persisted), [def, persisted]);
  useEffect(() => {
    if (instRef.current) instRef.current.settings = settings;
  }, [settings]);
  // the display-wide finish rides a ref so the loop sees a change on its next frame
  const finish = useStore((s) => s.settings.displayFinish ?? "cathode");
  const curve = useStore((s) => s.settings.displayCathodeCurve ?? "deep");
  const fill = useStore((s) => s.settings.displayCathodeFill ?? false);
  const flicker = useStore((s) => s.settings.displayCathodeFlicker);
  const finishRef = useRef({ finish, curve, fill, flicker });
  finishRef.current = { finish, curve, fill, flicker };

  const mountScene = useEffectEvent(() => {
    const wrap = wrapRef.current;
    if (!wrap) return;
    // the canvases are created HERE, not by React: StrictMode mounts an effect
    // twice, and a canvas whose GL context the first cleanup lost can never
    // hand out another (nor a 2D one), so each run gets fresh elements and
    // removes them on the way out
    const canvas = document.createElement("canvas");
    canvas.className = "absolute inset-0 block h-full w-full";
    wrap.appendChild(canvas);
    const overlay = gl ? document.createElement("canvas") : null;
    if (overlay) {
      overlay.className = "pointer-events-none absolute inset-0 block h-full w-full";
      wrap.appendChild(overlay);
    }
    const inst = makeScene(scene);
    inst.settings = settings;
    instRef.current = inst;
    setFailed(false);
    let ctx2d: CanvasRenderingContext2D | null = null;
    let glCtx: WebGL2RenderingContext | null = null;
    let renderer: THREE.WebGLRenderer | null = null;
    let octx: CanvasRenderingContext2D | null = null;
    let cathode: CathodeFinish | null = null;
    let cathodeFailed = false;
    if (isThreeScene(inst)) {
      const r0 = wrap.getBoundingClientRect();
      renderer = makeRenderer(
        canvas,
        Math.min(window.devicePixelRatio || 1, mini ? 1 : 1.5),
        Math.max(1, Math.round(r0.width)),
        Math.max(1, Math.round(r0.height)),
      );
      if (!renderer) {
        setFailed(true);
        return;
      }
      inst.init(renderer, Math.max(1, Math.round(r0.width)), Math.max(1, Math.round(r0.height)));
      octx = overlay?.getContext("2d") ?? null;
    } else if (isGlScene(inst)) {
      glCtx = canvas.getContext("webgl2", { antialias: false, alpha: false, depth: false });
      if (!glCtx || !inst.init(glCtx)) {
        setFailed(true);
        return;
      }
      octx = overlay?.getContext("2d") ?? null;
    } else {
      ctx2d = canvas.getContext("2d");
      if (!ctx2d) return;
    }
    let w = 0;
    let h = 0;
    let dpr = 1;
    let raf = 0;
    let lastFrame = 0;
    // a held stage draws until then: a new canvas, or one a resize cleared, is blank until it does
    let awakeUntil = performance.now() + HELD_DRAW_MS;
    // the stage as the loop (a hoisted function) sees it, already known to be there
    const stage: HTMLDivElement = wrap;
    const size = (): void => {
      const r = wrap.getBoundingClientRect();
      dpr = Math.min(window.devicePixelRatio || 1, mini ? 1 : 1.5);
      w = Math.max(1, Math.round(r.width));
      h = Math.max(1, Math.round(r.height));
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      if (overlay) {
        overlay.width = canvas.width;
        overlay.height = canvas.height;
      }
      if (renderer && isThreeScene(inst)) {
        renderer.setPixelRatio(dpr);
        renderer.setSize(w, h, false);
        inst.resize?.(w, h);
      }
      awakeUntil = performance.now() + HELD_DRAW_MS;
      if (held && restsRef.current && !raf && !document.hidden) raf = requestAnimationFrame(loop);
    };
    size();
    const ro = new ResizeObserver(size);
    ro.observe(wrap);
    function loop(now: number): void {
      if (document.hidden || (held && restsRef.current && performance.now() >= awakeUntil)) {
        // the stage sleeps while the document is hidden (or the page rests): no frame is
        // scheduled, and wake below starts it with a fresh clock so the first frame back
        // does not carry the whole absence as its delta
        raf = 0;
        return;
      }
      raf = requestAnimationFrame(loop);
      // REDUCED MOTION SOFTENS A SCENE, IT DOES NOT STOP ONE: a scene runs
      // only because someone picked it by name (both surfaces default to the album art), so
      // it runs at its full rate and each scene softens itself through the frame's reduced
      // flag (slower, no sprays, no entrances); what nobody picked stays still: the picker's
      // tiles (ScenePicker) and the finish's hum (below). One picture a second was tried
      // and read as choppy, neither still nor smooth.
      const reduced = document.documentElement.classList.contains("reduce-motion");
      const dt = lastFrame ? frameDelta((now - lastFrame) / 1000) : 0;
      lastFrame = now;
      const f = feed.frame(now, w, h, mini, dt, wordsRef.current, footRef.current);
      if (f.hits.length > 0) countHits(stage, f.hits);
      if (isThreeScene(inst) && renderer) {
        inst.draw(renderer, f);
        if (octx && inst.overlay) {
          octx.setTransform(dpr, 0, 0, dpr, 0, 0);
          octx.clearRect(0, 0, w, h);
          inst.overlay(octx, f);
        }
      } else if (isGlScene(inst) && glCtx) {
        glCtx.viewport(0, 0, canvas.width, canvas.height);
        inst.draw(glCtx, f);
        if (octx && inst.overlay) {
          octx.setTransform(dpr, 0, 0, dpr, 0, 0);
          octx.clearRect(0, 0, w, h);
          inst.overlay(octx, f);
        }
      } else if (!isGlScene(inst) && !isThreeScene(inst) && ctx2d) {
        ctx2d.setTransform(dpr, 0, 0, dpr, 0, 0);
        inst.draw(ctx2d, f);
      }
      // THE FINISH: the cathode glass over whatever was just drawn, never on the tiles
      if (!mini && !cathodeFailed && finishRef.current.finish === "cathode") {
        cathode ??= new CathodeFinish(stage);
        if (cathode.ok)
          cathode.render(
            canvas,
            overlay,
            now / 1000,
            // the hum is off under reduced motion, and off by its own switch (2026-09-15)
            reduced || !finishRef.current.flicker,
            CATHODE_CURVES[finishRef.current.curve] ?? CATHODE_CURVES.deep,
            finishRef.current.fill,
          );
        else {
          cathode.dispose();
          cathode = null;
          cathodeFailed = true;
        }
      } else if (cathode) {
        cathode.dispose();
        cathode = null;
      }
    }
    const onVisibility = (): void => {
      if (document.hidden || (held && restsRef.current && performance.now() >= awakeUntil)) {
        cancelAnimationFrame(raf);
        raf = 0;
        return;
      }
      lastFrame = 0;
      if (!raf) raf = requestAnimationFrame(loop);
    };
    document.addEventListener("visibilitychange", onVisibility);
    heldListeners.add(onVisibility);
    // A LOST GRAPHICS CONTEXT (a GPU process restart, a driver reset, a remote session) left
    // Display mode black until it was reopened: the scene, and the finish with it, mount again on
    // fresh canvases a beat later. Heard in the capture phase, so the finish's own canvas counts.
    let remount: ReturnType<typeof setTimeout> | null = null;
    const onLost = (e: Event): void => {
      e.preventDefault();
      remount ??= setTimeout(() => setLost((n) => n + 1), 500);
    };
    wrap.addEventListener("webglcontextlost", onLost, true);
    // size() may have asked already (a stage mounted while held)
    if (!raf) raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      document.removeEventListener("visibilitychange", onVisibility);
      heldListeners.delete(onVisibility);
      wrap.removeEventListener("webglcontextlost", onLost, true);
      if (remount) clearTimeout(remount);
      ro.disconnect();
      instRef.current = null;
      // leave the DOM first and lose the contexts a beat LATER: losing a
      // context in the same tick the element leaves the tree has the
      // compositor produce a frame from a backing that no longer exists
      // (Chromium's "non-existent mailbox" errors, seen live 2026-09-06 when
      // the picker closed and its tiles went at once)
      canvas.remove();
      overlay?.remove();
      cathode?.dispose();
      cathode = null;
      setTimeout(() => {
        if (isThreeScene(inst) && renderer) {
          inst.dispose();
          disposeRenderer(renderer);
        }
        if (isGlScene(inst) && glCtx) {
          inst.dispose(glCtx);
          // free the context: a picker full of tiles would otherwise exhaust the browser's dozen
          glCtx.getExtension("WEBGL_lose_context")?.loseContext();
        }
        canvas.width = 0;
        canvas.height = 0;
        if (overlay) {
          overlay.width = 0;
          overlay.height = 0;
        }
      }, 150);
    };
    // settings ride the effect above; the loop reads inst.settings each frame
  });
  useEffect(() => mountScene(), [scene, feed, mini, gl, lost]);

  return (
    <div ref={wrapRef} className={cx("relative block h-full w-full", className)} data-scene={scene}>
      {failed && (
        <div className="absolute inset-0 flex items-center justify-center bg-bg text-[12px] text-dim">
          {mini ? "Needs WebGL" : "This scene needs WebGL, which this machine could not provide."}
        </div>
      )}
    </div>
  );
}
