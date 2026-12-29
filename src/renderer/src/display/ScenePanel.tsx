import { useEffect, useState } from "react";
import { Check, Ellipsis, Maximize, Minimize, SlidersHorizontal, Sparkles } from "lucide-react";
import type { DisplayScene } from "@shared/model";
import { cx } from "@/lib/format";
import { FACT_SEP } from "@/lib/mediaFacts";
import { SCENES_ORDERED, sceneDef } from "@/components/display/scenes";
import { SyncRow } from "@/components/display/ScenePicker";
import { HeaderChip } from "@/components/chrome/Chrome";
import { ALL_SCENES_KEYS, ownSettings, type OwnKey } from "./pageSettings";
import { PANEL_BODY, PageTabs } from "./PageTabs";
import { PANEL_FLOATING } from "@/lib/pageSheet";
import { CloseButton } from "@/components/controls/CloseButton";
import { CORNER_ROUND } from "./pagePress";
import { standalone } from "./homeScreen";

/** Full screen as this browser offers it to a page (Safari on an iPad, the desktop browsers), or
 *  null where it doesn't (a phone, a browser app that keeps the page in its frame). */
type Fs = { on(): boolean; enter(): void; exit(): void };
function fullScreen(): Fs | null {
  const d = document as Document & {
    webkitFullscreenEnabled?: boolean;
    webkitFullscreenElement?: Element | null;
    webkitExitFullscreen?: () => void;
  };
  const el = document.documentElement as HTMLElement & { webkitRequestFullscreen?: () => void };
  if (d.fullscreenEnabled && el.requestFullscreen)
    return {
      on: () => d.fullscreenElement != null,
      enter: () => void el.requestFullscreen().catch(() => {}),
      exit: () => void d.exitFullscreen().catch(() => {}),
    };
  if (d.webkitFullscreenEnabled && el.webkitRequestFullscreen)
    return {
      on: () => d.webkitFullscreenElement != null,
      enter: () => el.webkitRequestFullscreen?.(),
      exit: () => d.webkitExitFullscreen?.(),
    };
  return null;
}
const FS = typeof document !== "undefined" && !standalone() ? fullScreen() : null;

type Tab = "scene" | "settings";

/**
 * THE PAGE'S SCENE PICKER (0.17.0, Display on other screens): at a touch (display/touch) a scene
 * button shows in the corner, and opens a panel of two tabs. Scene: the scenes by name, "Same as
 * TastyTunes" first. Settings: the window's All scenes rows (the glass, Show, the drops, the
 * sync) and the lyric line (the window's is a corner button), sized for a finger, set for this
 * screen alone until "Use TastyTunes' settings", and
 * anything else this screen keeps for itself (`extra`: its controls). The window's picker calls
 * them "All scenes" beside "Reading" and "This scene"; here, beside a scene's description, that
 * read as "show all the scenes". A screen that can't draw scenes opens Settings alone. Beside the
 * button, full screen, where the browser lets a page have it (a page may ask only on a touch).
 * Not the window's picker: its live tiles are a graphics context each, more than a tablet's
 * browser hands out beside the stage. Touch-sized (44px rows and controls, decisions/0007).
 */
export function ScenePanel({
  own,
  appScene,
  onPick,
  onAppSettings,
  scenes,
  remote,
  shown,
  open,
  onOpen,
  onAwake,
  extra,
}: {
  /** This screen's scene, or null when it shows the app's. */
  own: DisplayScene | null;
  appScene: DisplayScene;
  onPick(id: DisplayScene | null): void;
  /** Let these settings go: the screen shows the app's again. */
  onAppSettings(keys: readonly OwnKey[]): void;
  /** Whether this browser draws the scenes: without them, the button opens Settings alone (the
   *  Show row; the rest shape scenes), and full screen stays. */
  scenes: boolean;
  /** The phone's remote layout, which draws its own words over the cover's wash. */
  remote: boolean;
  /** Whether the page's buttons show (display/touch). */
  shown: boolean;
  open: boolean;
  onOpen(open: boolean): void;
  /** Whether the panel is in use (a touch in the last few seconds, or open): the page stays
   *  awake while it is, so a resting screen can be set up (display/rest). */
  onAwake(awake: boolean): void;
  /** More of this screen's own settings, under the scenes' (its controls' lock). */
  extra?: React.ReactNode;
}): React.JSX.Element {
  const [tab, setTab] = useState<Tab>("scene");
  const keptHere = ALL_SCENES_KEYS.some((k) => k in ownSettings());
  const [full, setFull] = useState(() => FS?.on() ?? false);
  useEffect(() => {
    if (!FS) return;
    const heard = (): void => setFull(FS.on());
    document.addEventListener("fullscreenchange", heard);
    document.addEventListener("webkitfullscreenchange", heard);
    return () => {
      document.removeEventListener("fullscreenchange", heard);
      document.removeEventListener("webkitfullscreenchange", heard);
    };
  }, []);
  useEffect(() => onAwake(shown || open), [shown, open, onAwake]);
  // gone with the awake screen, it is in use no longer
  useEffect(() => () => onAwake(false), [onAwake]);
  const chosen = sceneDef(own ?? appScene);
  const pick = (id: DisplayScene | null): void => {
    onPick(id);
    onOpen(false);
  };
  const showingTab: Tab = scenes ? tab : "settings";
  const row =
    "flex h-11 min-w-0 items-center gap-2.5 rounded-lg px-3 text-left text-[14px] transition-colors motion-safe:active:scale-[0.97]";
  const corner = cx(
    CORNER_ROUND,
    // below the status bar where the page draws under it (on the Home Screen, its bar translucent)
    "absolute top-[calc(env(safe-area-inset-top,0px)+1rem)] z-50 transition-opacity duration-300",
  );
  const showing = shown || open ? "opacity-100" : "pointer-events-none opacity-0";
  return (
    <>
      {FS && (
        <button
          type="button"
          data-page-fullscreen
          aria-label={full ? "Exit full screen" : "Full screen"}
          onClick={() => (full ? FS.exit() : FS.enter())}
          // beside the panel's button, 8 points apart at whatever size the corners are
          className={cx(corner, "right-[calc(1.5rem+var(--page-corner))] text-dim", showing)}
        >
          {full ? <Minimize size={20} /> : <Maximize size={20} />}
        </button>
      )}
      {/* one button for the panel whatever its tabs hold (the Scene and Settings tabs, or Settings
          alone without scenes): neither tab's icon, the tablet's own sign for more options */}
      <button
        type="button"
        data-page-scene-button
        aria-label={scenes ? "Scene and settings" : "Settings"}
        aria-expanded={open}
        onClick={() => onOpen(!open)}
        className={cx(corner, "right-4", open ? "text-accent" : "text-dim", showing)}
      >
        <Ellipsis size={20} />
      </button>
      {open && (
        <>
          {/* a touch outside closes it */}
          <div className="absolute inset-0 z-40" onClick={() => onOpen(false)} />
          {/* its foot 1.75rem above the screen's bottom, past the home bar where a Home Screen app
              draws under it, so its rounded corners always show */}
          <div
            data-page-scenes
            data-text-peek-host
            className={cx(
              "absolute top-[calc(env(safe-area-inset-top,0px)+1.5rem+var(--page-corner))] right-4 z-50 flex max-h-[calc(100%_-_env(safe-area-inset-top,0px)_-_env(safe-area-inset-bottom,0px)_-_6rem)] w-[min(36rem,calc(100%_-_2rem))] flex-col select-none",
              PANEL_FLOATING,
            )}
          >
            {/* its tabs (or, with no scenes here, its one name) and its close, as the list's are */}
            <div className="flex shrink-0 items-center gap-2 p-2 pb-0">
              {scenes ? (
                <div className="min-w-0 flex-1">
                  <PageTabs<Tab>
                    tabs={[
                      {
                        id: "scene",
                        label: "Scene",
                        icon: <Sparkles size={15} />,
                        attrs: { "data-page-scene-tab": "" },
                      },
                      {
                        id: "settings",
                        label: "Settings",
                        icon: <SlidersHorizontal size={15} />,
                        attrs: { "data-page-settings": "" },
                      },
                    ]}
                    value={tab}
                    onChange={setTab}
                  />
                </div>
              ) : (
                <span className="flex-1 pl-3 text-[15px] font-medium text-ink">Settings</span>
              )}
              <CloseButton label="Close the scenes" onClick={() => onOpen(false)} />
            </div>
            {/* its body fades at each end as the lists' do (PageTabs' PANEL_BODY) */}
            <div className={PANEL_BODY}>
              {showingTab === "scene" && (
                <>
                  <button
                    type="button"
                    data-page-scene="app"
                    aria-pressed={own == null}
                    onClick={() => pick(null)}
                    className={cx(row, "w-full", own == null ? "bg-veil2 text-accent" : "text-ink")}
                  >
                    <span className="flex-1 truncate">
                      Same as TastyTunes
                      <span className="text-dim">
                        {FACT_SEP}
                        {sceneDef(appScene).label}
                      </span>
                    </span>
                    {own == null && <Check size={16} />}
                  </button>
                  <div className="mt-1 grid grid-cols-[repeat(auto-fill,minmax(10rem,1fr))] gap-1 border-t border-edge pt-1">
                    {SCENES_ORDERED.map((s) => {
                      const active = own === s.id;
                      const Icon = s.icon;
                      return (
                        <button
                          key={s.id}
                          type="button"
                          data-page-scene={s.id}
                          aria-pressed={active}
                          onClick={() => pick(s.id)}
                          className={cx(row, active ? "bg-veil2 text-accent" : "text-ink")}
                        >
                          <Icon size={16} className={active ? "" : "text-dim"} />
                          <span className="truncate">{s.label}</span>
                        </button>
                      );
                    })}
                  </div>
                  <div className="mt-1 border-t border-edge px-3 pt-2.5 pb-1 text-[13px] leading-snug text-dim">
                    <span className="text-ink">{chosen.label}</span>
                    {FACT_SEP}
                    {chosen.blurb}
                  </div>
                </>
              )}
              {showingTab === "settings" && (
                <div
                  data-page-scene-settings
                  // every row padded alike, its sentence as far from the rule under it as the next
                  // row's label is from the rule over it; trimmed only at the panel's two ends (the
                  // first row's top, the last row's foot): trimmed as the last of its own group, a
                  // row's sentence had sat on the rule
                  className="px-3 pt-1 pb-1 [&>:first-child]:border-t-0 [&>:first-child>[data-setting-line]:first-child]:pt-1 [&>:last-child>[data-setting-line]:last-child]:pb-1"
                >
                  {/* most used first: what is shown, then this screen's own rows (its controls
                      and keeping it on), then the scenes' look, then the way back to the app's */}
                  {/* (the remote layout draws none of it: its own words, no progress strip, no clock) */}
                  {!remote && (
                    <SyncRow host="display" sleeveOnly={!scenes} touch lyrics part="shown" />
                  )}
                  {extra}
                  <SyncRow host="display" sleeveOnly={!scenes} touch part="look" />
                  {/* a strip between two rules (the rows' above, the screen's own controls'
                      below), padded as a touch row is on both sides so the button sits evenly */}
                  {keptHere && (
                    <div className="border-t border-edge py-3.5">
                      {/* what the button undoes: a setting changed on a screen is its own */}
                      <p
                        data-page-app-settings-line
                        className="mb-2.5 text-[13px] leading-snug text-faint"
                      >
                        Settings changed here apply to this screen only.
                      </p>
                      <HeaderChip
                        type="button"
                        data-page-app-settings
                        onClick={() => onAppSettings(ALL_SCENES_KEYS)}
                        className="h-11 px-4 text-[14px] motion-safe:active:scale-95"
                      >
                        Use TastyTunes' settings
                      </HeaderChip>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </>
  );
}
