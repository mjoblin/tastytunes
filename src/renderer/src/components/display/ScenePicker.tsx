import { Fragment, useEffect, useRef, useState } from "react";
import { BookOpen, Disc3, Layers, SlidersHorizontal } from "lucide-react";
import { DISPLAY_TEXT_SIZES, type DisplayScene, type DisplayTextSize } from "@shared/model";
import { cx } from "@/lib/format";
import { drawSrc } from "@/lib/artSrc";
import { FACT_SEP } from "@/lib/mediaFacts";
import { useStore } from "@/store";
import { Segmented } from "@/components/controls/Segmented";
import { Slider } from "@/components/controls/Slider";
import { Switch } from "@/components/controls/Switch";
import { HeaderChip } from "@/components/chrome/Chrome";
import type { SceneFeed } from "./feed";
import { SceneCanvas } from "./SceneCanvas";
import { sceneIdleNotice, useSceneLive } from "./useSceneLive";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import {
  SCENES_ORDERED,
  SHUFFLE_POOL,
  isAbstract,
  sceneDef,
  sceneNeeds,
  type SceneDef,
  type Shuffleable,
} from "./scenes";
import type { SceneSettingDef } from "./scenes/types";
import { useSceneSettings } from "./useSceneSettings";
import { Path } from "@/components/chrome/KeyCaps";

type Section = "reading" | "scene" | "display";
/** Where the picker is: display mode's stage, or the Now Playing tile, which draws no words,
 *  sounds or bloom and so shows none of the settings that govern them. */
export type PickerHost = "display" | "tile";
/** A scene's settings this host shows. */
const settingsFor = (def: SceneDef, host: PickerHost): SceneSettingDef[] =>
  (def.settings ?? []).filter((s) => host === "display" || !s.full);
/** The section left open last, kept for the session, so the panel reopens where it was left;
 *  All scenes open on the first opening. */
let lastSection: Section | null = "display";

/**
 * The scene picker: a strip of live tiles, each running its scene small on
 * the playing track, so a scene is chosen by looking rather than by name.
 * Under the tiles one line, the chosen scene's name and blurb with three
 * chips, and under that ONE SECTION AT A TIME or none (the reading, the
 * scene's settings and the display-wide settings all at once were too much
 * to show): Reading is the scene's key (what you see, what
 * it means), Scene its own settings (Shuffle's, under Shuffle), Display the
 * finish, drops and sync every scene shares. Closed by default, since picking
 * and leaving is the common case, so the panel is tiles and a line. Lives in
 * display mode's own chrome (its options are in-mode, never Settings rows);
 * the Shuffle tile shows the scene the shuffle drew.
 */
export function ScenePicker({
  feed,
  current,
  shuffled,
  art,
  host = "display",
  className,
  otherScreens,
  onPick,
}: {
  feed: SceneFeed;
  current: DisplayScene;
  shuffled: Shuffleable;
  art: string | null;
  host?: PickerHost;
  /** The window's display mode alone (never a second screen's own page, nor the Now Playing
   *  tile): a line under All scenes that leads to Settings › Second screen, for
   *  anyone in display mode who would like it on a tablet. */
  otherScreens?: { on: boolean; open(): void };
  /** The host's presence classes (useFadePresence): the picker fades in and out at the
   *  modals' and panels' beat rather than popping. */
  className?: string;
  onPick(id: DisplayScene): void;
}): React.JSX.Element {
  const shuffle = current === "shuffle";
  const chosenDef = sceneDef(current);
  // a tile under the pointer or the focus names itself in the footer line, in view (its description
  // was a system tooltip); the chosen scene's line comes back as it leaves
  const [hovered, setHovered] = useState<DisplayScene | null>(null);
  const lineDef = hovered ? sceneDef(hovered) : chosenDef;
  const shownDef = sceneDef(shuffle ? shuffled : current);
  // HONEST TILES (2026-09-15): with nothing real to draw — a station, a cast, a track still
  // being analyzed — the abstract tiles stand still as their icons on the plain well, dimmed,
  // and a notice in the top row's gap between Sleeve and Shuffle says what the scenes need and
  // what is playing instead (a line in the footer was too easy to miss); the thumbnails
  // used to drift on the feed's sines whatever played, promising a scene the wall could not keep
  const { live, idle } = useSceneLive(true);
  // the deck scenes (Hi-Fi, Turntable) draw whatever is loaded, so their tiles run
  // when the rest stand still
  const { live: anyLive } = useSceneLive(true, "any");
  // under reduced motion the tiles stand still as their icons: motion only once a scene
  // is picked
  const reduced = useReducedMotion();
  const notice = !live && idle ? sceneIdleNotice(idle) : null;
  const [section, setSection] = useState<Section | null>(lastSection);
  const toggle = (id: Section): void => {
    const next = section === id ? null : id;
    setSection(next);
    lastSection = next;
  };
  return (
    <div
      data-display-scenes
      data-text-peek-host
      onClick={(e) => e.stopPropagation()}
      // the panel is as wide as five tiles and no wider (three rows of them; seven to a row
      // before), whatever the chosen scene's reading and settings need: sized to its content,
      // it widened for a wordy scene and the tile grid's fractional columns spread with it,
      // so every thumbnail changed width. The reading wraps inside; the settings row wraps
      // inside. It is FLUID against its host (2026-09-12, the Now Playing tile's picker in a
      // small window): capped to the host's box, not the viewport, so it never runs under the
      // nav; the tiles wrap to as many columns as fit, never resizing; and it scrolls inside
      // itself when a section runs past the host's bottom. The scrollbar's gutter is always
      // reserved, so the width the tiles lay out in does not depend on whether the panel
      // happens to scroll (with classic scrollbars that dependence left the grid a row taller
      // after a resize); the panel is a little wider than the tiles to pay for it. Its face
      // is the app's glass over content, the playback bar's density (80 over a blur): the
      // stage or the art shows through it frosted, and the live tiles stay legible on it
      className={cx(
        "@container absolute top-16 right-4 z-30 w-[800px] max-w-[calc(100%_-_2rem)] max-h-[calc(100%_-_5rem)] overflow-y-auto [scrollbar-gutter:stable] rounded-2xl bg-panel/80 p-2.5 shadow-2xl ring-1 ring-edge backdrop-blur-md",
        className,
      )}
    >
      {/* THE TWO CHOICES THAT ARE NOT SCENES HEAD THE GRID: Sleeve, the
          default people expect, at the top left, and Shuffle at the top right, the row's middle
          left empty; the scenes alphabetical in rows of five beneath (four was tried and put
          back). The grid is capped at five 146px tracks, fewer as its host narrows;
          Shuffle takes the last column whatever the count. In a panel narrower than its full
          width (only ever the Now Playing tile's, in a small window) the tiles are
          three-quarter size, so the smallest window shows a grid rather than a column. Tab
          keeps the shared order (Sleeve, the scenes, Shuffle) */}
      <div className="mx-auto grid max-w-[754px] @max-[740px]:max-w-[634px] grid-cols-[repeat(auto-fit,146px)] @max-[740px]:grid-cols-[repeat(auto-fit,122px)] justify-center justify-items-center gap-1.5">
        {notice && (
          <div
            data-display-notice
            className="row-start-1 col-start-2 col-end-[-2] flex min-w-0 flex-col justify-center self-center rounded-lg bg-veil px-3 py-2 text-[11.5px] leading-snug ring-1 ring-edge"
          >
            <span className="text-ink">{notice.head}</span>
            <span className="text-dim">{notice.body}</span>
          </div>
        )}
        {[
          ...SCENES_ORDERED.filter((s) => s.id === "sleeve"),
          ...SCENES_ORDERED.filter((s) => s.id === "shuffle"),
          ...SCENES_ORDERED.filter((s) => s.id !== "sleeve" && s.id !== "shuffle"),
        ].map((s) => {
          const active = current === s.id;
          const Icon = s.icon;
          // the shuffle tile is its icon alone on the plain well (it had
          // shown whatever the shuffle was showing, a second copy of another tile, which
          // distracted); the sleeve's tile is the art
          const tileScene: DisplayScene = s.id;
          return (
            <button
              key={s.id}
              type="button"
              data-display-scene={s.id}
              data-active={active ? "true" : undefined}
              onClick={() => onPick(s.id)}
              onPointerEnter={() => setHovered(s.id)}
              onPointerLeave={() => setHovered(null)}
              onFocus={() => setHovered(s.id)}
              onBlur={() => setHovered(null)}
              data-display-scene-default={s.id === "sleeve" ? "" : undefined}
              className={cx(
                "group flex flex-col items-center gap-1.5 rounded-xl p-1.5 transition-colors hover:bg-veil",
                active && "bg-veil2",
                // the last column of the first row, whatever the column count
                s.id === "shuffle" && "col-end-[-1]",
              )}
            >
              <div
                className={cx(
                  "relative h-[76px] w-[134px] @max-[740px]:h-[62px] @max-[740px]:w-[110px] overflow-hidden rounded-lg bg-bg ring-1",
                  active ? "ring-accent" : "ring-edge",
                )}
              >
                {s.id === "shuffle" ? (
                  <div className="flex h-full w-full items-center justify-center text-dim">
                    <Icon size={28} strokeWidth={1.2} />
                  </div>
                ) : isAbstract(tileScene) ? (
                  (sceneNeeds(tileScene) === "any" ? anyLive : live) && !reduced ? (
                    <SceneCanvas scene={tileScene} feed={feed} mini />
                  ) : (
                    <div
                      data-display-scene-still
                      className="flex h-full w-full items-center justify-center text-faint"
                    >
                      <Icon size={28} strokeWidth={1.2} />
                    </div>
                  )
                ) : art ? (
                  <img src={drawSrc(art)} alt="" className="h-full w-full object-cover" />
                ) : (
                  <div className="flex h-full w-full items-center justify-center text-faint">
                    <Disc3 size={28} strokeWidth={1.2} />
                  </div>
                )}
              </div>
              <span
                className={cx(
                  "flex items-center gap-1 text-[11.5px]",
                  active ? "text-accent" : "text-dim group-hover:text-ink",
                )}
              >
                <Icon size={11} />
                {s.label}
              </span>
            </button>
          );
        })}
      </div>
      {/* the line: which scene, in a phrase, and the three sections' chips */}
      <div
        data-display-footer
        className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1.5 border-t border-edge px-1.5 pt-2 text-[11.5px]"
      >
        <div className="min-w-0 flex-1 truncate">
          <span className="text-ink">{lineDef.label}</span>
          <span className="text-faint">{FACT_SEP}</span>
          <span className="text-dim">{lineDef.blurb}</span>
        </div>
        <div className="flex items-center gap-1.5">
          {/* named by what they cover, not where they live ("Scene" beside
              a row of scenes and "Display" in the tile, where Display is the other view, both
              read wrong); the icons scan, the words settle it */}
          {(
            [
              ["reading", "Reading", BookOpen],
              ["scene", "This scene", SlidersHorizontal],
              ["display", "All scenes", Layers],
            ] as const
          ).map(([id, label, Icon]) => (
            <HeaderChip
              key={id}
              type="button"
              data-display-section-chip={id}
              active={section === id}
              aria-expanded={section === id}
              onClick={() => toggle(id)}
              className="flex items-center gap-1.5 px-2 py-1 text-[11.5px] motion-safe:active:scale-90"
            >
              <Icon size={12} />
              {label}
            </HeaderChip>
          ))}
        </div>
      </div>
      {/* A SECTION IS AS TALL AS THE CHOSEN SCENE'S SLICE: every scene's reading (or
          controls) sits in the same grid cell, the chosen one shown and the rest display-none,
          so the panel's bottom edge follows the content as scenes are chosen. It had been as
          tall as the tallest scene's slice so the edge never moved, which left most scenes
          over a well of empty space once the reading went one entry a row. Unseen rows take
          no click and no Tab */}
      {section && (
        <div data-display-section={section} className="mt-2 border-t border-edge px-1.5 pt-2">
          {/* THE ALL SCENES ROWS ARE THE FLOOR: they are always laid out in
              the cell, unseen under Reading and This scene, so the section is never shorter
              than them and the panel's edge does not jump up on a one-line reading */}
          <div className="grid">
            <div
              className={cx(
                "[grid-area:1/1]",
                section !== "display" && "invisible pointer-events-none",
              )}
              aria-hidden={section !== "display" || undefined}
            >
              <SyncRow host={host} />
              {otherScreens && <OtherScreensLine {...otherScreens} />}
            </div>
            {section === "reading" && (
              <div className="grid [grid-area:1/1]">
                {SCENES_ORDERED.filter((s) => s.id !== "shuffle").map((s) => (
                  <Stacked key={s.id} on={s.id === shownDef.id}>
                    <SceneReading def={s} shuffle={shuffle && s.id === shownDef.id} />
                  </Stacked>
                ))}
              </div>
            )}
            {section === "scene" && (
              <div className="grid [grid-area:1/1]">
                {SCENES_ORDERED.map((s) => (
                  <Stacked key={s.id} on={s.id === current}>
                    {s.id === "shuffle" ? (
                      <ShuffleRow />
                    ) : settingsFor(s, host).length > 0 ? (
                      <SceneSettingsRow def={s} host={host} />
                    ) : (s.settings?.length ?? 0) > 0 ? (
                      <SectionQuiet>
                        This scene&apos;s settings are for the fullscreen view.
                      </SectionQuiet>
                    ) : (
                      <SectionQuiet>This scene has no settings.</SectionQuiet>
                    )}
                  </Stacked>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

/** Display on other screens, from where someone wanting it already is: one quiet line, its place
 *  in Settings a link (chrome/KeyCaps' Path) that leaves display mode for it. */
function OtherScreensLine({ on, open }: { on: boolean; open(): void }): React.JSX.Element {
  return (
    <p
      data-display-other-screens
      className="mt-2 border-t border-edge pt-2 text-[11.5px] text-faint"
    >
      {on
        ? "Second screen is on. Its address is in "
        : "To show this on a tablet or another computer, turn it on in "}
      <Path to={{ settings: "second-screen" }} go={open} />.
    </p>
  );
}

/** One scene's slice of a section, in the cell every scene's slice shares: shown when it is the
 *  chosen scene's, display-none otherwise (mounted still, so a control keeps its state). */
function Stacked({ on, children }: { on: boolean; children: React.ReactNode }): React.JSX.Element {
  return (
    <div aria-hidden={!on} className={cx("[grid-area:1/1]", !on && "hidden")}>
      {children}
    </div>
  );
}

/** A section with nothing in it for this scene says so, at a row's height, rather than closing
 *  (a section that came and went would move the panel's bottom edge as scenes are chosen). */
function SectionQuiet({ children }: { children: React.ReactNode }): React.JSX.Element {
  return <div className="flex min-h-8 items-center text-[11.5px] text-faint">{children}</div>;
}

/** Display mode's sync nudge. The streamer reports its position about once a second and the
 *  chain has its own latency, so every scene's hits and words can sit a constant offset from
 *  what is heard; this slides them all, in-mode, remembered. */
/**
 * The app's Slider over a numeric range (the faceplate track with the accent fill, the same
 * one the volume and the playhead use; the native range input looked like a stranger here).
 * Every move is reported, the release marked final, so a caller can answer locally and save
 * on a debounce rather than let a save's round trip drag the thumb.
 */
function RangeSlider({
  value,
  min,
  max,
  step,
  ariaLabel,
  className,
  onChange,
}: {
  value: number;
  min: number;
  max: number;
  step: number;
  ariaLabel: string;
  className?: string;
  onChange(value: number, final: boolean): void;
}): React.JSX.Element {
  const toValue = (r: number): number => {
    const q = Math.round((min + r * (max - min)) / step) * step;
    return Math.min(max, Math.max(min, Number(q.toFixed(6))));
  };
  return (
    <div className={cx("shrink-0", className)}>
      <Slider
        value={(value - min) / (max - min)}
        ariaLabel={ariaLabel}
        thumb="always"
        onScrub={(r) => onChange(toValue(r), false)}
        onCommit={(r) => onChange(toValue(r), true)}
      />
    </div>
  );
}

/** The All scenes rows by name, and their orders: the window's picker's one run, and a page's two
 *  parts (most used first: the lyric line, the text, the progress strip, the corners; then, after
 *  the screen's own rows, the scenes' look). */
type SyncLine = "finish" | "curve" | "show" | "lyrics" | "text" | "progress" | "look";
const SYNC_ORDER: Record<"all" | "shown" | "look", SyncLine[]> = {
  all: ["finish", "curve", "show", "lyrics", "text", "look"],
  shown: ["lyrics", "text", "progress", "show"],
  look: ["finish", "curve", "look"],
};

/** Each text size's name, for its A's tip and for a screen reader. */
const TEXT_SIZE_NAME: Record<DisplayTextSize, string> = {
  90: "Smaller",
  100: "Standard",
  115: "Larger",
  130: "Largest",
};
/** How long the panel stays see-through after a size is picked. */
const TEXT_PEEK_MS = 1800;

/** The All scenes rows (the finish, the corners, the drops, the sync), also the page's on another
 *  screen (display/ScenePanel), where a change stays on that screen. There they are sized for a
 *  finger (`touch`): the same rows and words, each control on its own line under its label. */
export function SyncRow({
  host,
  sleeveOnly = false,
  touch = false,
  lyrics = false,
  sleeve = true,
  part,
}: {
  host: PickerHost;
  /** Whether the Sleeve's words are drawn where these settings act: the Gallery tab draws its own
   *  words, so the words' size and the facts under the title (the source, the format) are left out
   *  there, where they changed nothing (a phone's remote layout leaves out the whole part). */
  sleeve?: boolean;
  /** A page's two parts, its own rows between them (display/ScenePanel): what is shown (the lyric
   *  line, the text, the progress strip, the corners), and the scenes' look (the glass, the drops,
   *  the sync). The window's picker draws every row in one run. */
  part?: "shown" | "look";
  /** A page on a screen that can't draw scenes: the Show row alone (the rest shape scenes). */
  sleeveOnly?: boolean;
  /** The page's Lyrics line, under Show, while lyrics are on in Settings: the window's switch for
   *  the lyric line is Display mode's corner button, which the page doesn't draw. A line of its
   *  own, since a fourth switch in Show wrapped onto a second line in a tablet's panel. */
  lyrics?: boolean;
  /** A page on a tablet: 44px controls, larger words, the glass's controls on a line of their
   *  own (zoomed, the window's rows wrapped into each other in a tablet's panel). */
  touch?: boolean;
}): React.JSX.Element | null {
  const value = useStore((s) => s.settings.displaySyncMs);
  const drops = useStore((s) => s.settings.displayDrops);
  const finish = useStore((s) => s.settings.displayFinish);
  const curve = useStore((s) => s.settings.displayCathodeCurve);
  const fill = useStore((s) => s.settings.displayCathodeFill);
  const saveSettings = useStore((s) => s.saveSettings);
  const cathode = finish === "cathode";
  const flicker = useStore((s) => s.settings.displayCathodeFlicker);
  const cornerTitle = useStore((s) => s.settings.displayCornerTitle);
  const cornerClock = useStore((s) => s.settings.displayCornerClock);
  const progress = useStore((s) => s.settings.displayProgress);
  const waveform = useStore((s) => s.settings.displayWaveform);
  const waveforms = useStore((s) => s.settings.waveforms);
  const format = useStore((s) => s.settings.displayFormat);
  const source = useStore((s) => s.settings.displaySource);
  const lyricsFound = useStore((s) => s.settings.lyrics);
  const lyricLine = useStore((s) => s.settings.displayLyrics);
  const textSize = useStore((s) => s.settings.displayTextSize);
  // a size picked: the panel over the Sleeve turns see-through for a moment but for the A's, so
  // the words show at their new size (styles.css, A TEXT SIZE PICKED); another pick holds it
  const [peek, setPeek] = useState(false);
  const peekTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (peekTimer.current) clearTimeout(peekTimer.current);
    },
    [],
  );
  const pickSize = (v: DisplayTextSize): void => {
    void saveSettings({ displayTextSize: v });
    setPeek(true);
    if (peekTimer.current) clearTimeout(peekTimer.current);
    peekTimer.current = setTimeout(() => setPeek(false), TEXT_PEEK_MS);
  };
  // the slider is answered locally: a save is an IPC round trip to disk, and a controlled value
  // that waits for it drags behind the thumb
  const [sync, setSync] = useState(value);
  useEffect(() => setSync(value), [value]);
  const syncTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const nudge = (v: number, final = false): void => {
    setSync(v);
    if (syncTimer.current) clearTimeout(syncTimer.current);
    if (final) void saveSettings({ displaySyncMs: v });
    else syncTimer.current = setTimeout(() => void saveSettings({ displaySyncMs: v }), 150);
  };
  const seg = touch ? "touch" : "md";
  const sw = touch ? "lg" : "sm";
  const labelled = touch ? "flex items-center gap-2.5" : "flex items-center gap-1.5";
  const curveRow = (
    <>
      <Segmented
        size={seg}
        value={curve}
        options={[
          { value: "gentle", label: "Gentle", disabled: !cathode },
          { value: "deep", label: "Deep", disabled: !cathode },
        ]}
        onChange={(v) => void saveSettings({ displayCathodeCurve: v })}
      />
      <label className={cx(labelled, !cathode && "opacity-40")}>
        <Switch
          size={sw}
          checked={fill}
          disabled={!cathode}
          onChange={(v) => void saveSettings({ displayCathodeFill: v })}
        />
        Fill
      </label>
      {/* the mains hum in the brightness, ten hertz: its own switch (2026-09-15, an
          accessibility concern); off already under reduced motion */}
      <label className={cx(labelled, !cathode && "opacity-40")}>
        <Switch
          size={sw}
          checked={flicker}
          disabled={!cathode}
          onChange={(v) => void saveSettings({ displayCathodeFlicker: v })}
        />
        Flicker
      </label>
    </>
  );
  // THE ROWS (the window's picker draws them in one run; a page in two parts, `part`, with its own
  // rows between: what is shown first, the scenes' look last)
  const lines: Record<SyncLine, React.ReactNode> = {
    finish:
      /* the glass is the fullscreen view's alone: the tile draws no cathode finish, so its
          picker shows the drops and the sync, which shape what the tile draws through the feed */
      host === "display" && !sleeveOnly && (
        <SettingLine
          label="Finish"
          hint="A simulated cathode tube's glass over every scene but the Sleeve."
          touch={touch}
        >
          <Segmented
            size={seg}
            value={finish}
            options={[
              { value: "plain", label: "Plain" },
              { value: "cathode", label: "Cathode" },
            ]}
            onChange={(v) => void saveSettings({ displayFinish: v })}
          />
          {/* the glass's controls are always in the row, dimmed when Plain: a control that appears
              rearranges everything beside it */}
          {!touch && (
            <>
              <span className={cx(!cathode && "opacity-40")}>Curve</span>
              {curveRow}
            </>
          )}
        </SettingLine>
      ),
    curve: touch && host === "display" && !sleeveOnly && (
      <SettingLine touch label="Curve" dim={!cathode}>
        {curveRow}
      </SettingLine>
    ),
    show: host === "display" && (
      <SettingLine label="Show" touch={touch}>
        <label className={labelled}>
          <Switch
            size={sw}
            checked={cornerTitle}
            onChange={(v) => void saveSettings({ displayCornerTitle: v })}
          />
          Title
        </label>
        <label className={labelled}>
          <Switch
            size={sw}
            checked={cornerClock}
            onChange={(v) => void saveSettings({ displayCornerClock: v })}
          />
          Clock
        </label>
        {/* on a page the progress strip has its own row (Progress, below) */}
        {!part && (
          <label className={labelled}>
            <Switch
              size={sw}
              checked={progress}
              onChange={(v) => void saveSettings({ displayProgress: v })}
            />
            Progress
          </label>
        )}
        {sleeve && (
          <>
            <label data-display-show-source className={labelled}>
              <Switch
                size={sw}
                checked={source}
                onChange={(v) => void saveSettings({ displaySource: v })}
              />
              Source
            </label>
            <label data-display-show-format className={labelled}>
              <Switch
                size={sw}
                checked={format}
                onChange={(v) => void saveSettings({ displayFormat: v })}
              />
              Format
            </label>
          </>
        )}
      </SettingLine>
    ),
    lyrics: host === "display" && lyrics && lyricsFound && (
      <SettingLine
        label="Lyrics"
        hint="Displays the line being sung, when the song's lyrics are found."
        touch={touch}
      >
        <label data-page-lyrics className={labelled}>
          <Switch
            size={sw}
            checked={lyricLine}
            onChange={(v) => void saveSettings({ displayLyrics: v })}
          />
          <span className="sr-only">Lyrics</span>
        </label>
      </SettingLine>
    ),
    text:
      /* the Sleeve's words larger or smaller, four A's growing as they do: a few sizes a finger
          lands on, each one a layout seen on every screen (DisplayMode's SLEEVE'S WORDS) */
      host === "display" && sleeve && (
        <SettingLine
          label="Text"
          hint="The size of the track name, artist and lyrics."
          touch={touch}
        >
          <div data-display-text-size>
            <Segmented
              size={seg}
              even
              value={textSize}
              options={DISPLAY_TEXT_SIZES.map((v, i) => ({
                value: v,
                label: "",
                tip: TEXT_SIZE_NAME[v],
                attrs: { "data-text-size": String(v) },
                icon: (
                  <>
                    <span
                      aria-hidden
                      className="font-display leading-none"
                      style={{ fontSize: touch ? 14 + 3 * i : 11 + 2 * i }}
                    >
                      A
                    </span>
                    <span className="sr-only">{TEXT_SIZE_NAME[v]}</span>
                  </>
                ),
              }))}
              onChange={pickSize}
            />
          </div>
        </SettingLine>
      ),
    // the strip along the bottom: the waveform, a plain line, or none (a page's row; the window's
    // waveform is its corner button, its strip Show's Progress switch)
    progress: part === "shown" && host === "display" && (
      <SettingLine label="Progress" touch={touch}>
        <Segmented
          size={seg}
          value={!progress ? "off" : waveform && waveforms ? "waveform" : "line"}
          options={[
            { value: "waveform", label: "Waveform", disabled: !waveforms },
            { value: "line", label: "Line" },
            { value: "off", label: "Off" },
          ]}
          onChange={(v) =>
            void saveSettings(
              v === "off"
                ? { displayProgress: false }
                : { displayProgress: true, displayWaveform: v === "waveform" },
            )
          }
        />
      </SettingLine>
    ),
    look: !sleeveOnly && (
      <>
        <SettingLine
          label="Drops"
          hint='"Loose" counts small lulls as a drop, "Strict" requires a real breakdown, and "Off" shows none.'
          touch={touch}
        >
          <Segmented
            size={seg}
            value={drops}
            options={[
              { value: "off", label: "Off" },
              { value: "loose", label: "Loose" },
              { value: "normal", label: "Normal" },
              { value: "strict", label: "Strict" },
            ]}
            onChange={(v) => void saveSettings({ displayDrops: v })}
          />
        </SettingLine>
        <SettingLine
          label="Sync"
          hint='Choose "early" if the flashes and lyrics appear after the sound.'
          touch={touch}
        >
          <RangeSlider
            value={sync}
            min={-1000}
            max={1000}
            step={10}
            ariaLabel="Sync"
            className={touch ? "w-44" : "w-36"}
            onChange={(v, final) => nudge(v, final)}
          />
          <span
            className={cx(
              "font-mono tabular-nums text-faint",
              touch ? "w-28 text-[13px]" : "w-24 text-right",
            )}
          >
            {sync === 0 ? "in step" : sync > 0 ? `${sync} ms early` : `${-sync} ms late`}
          </span>
          <HeaderChip
            type="button"
            onClick={() => nudge(0, true)}
            disabled={sync === 0}
            className={cx(
              "motion-safe:active:scale-90 disabled:cursor-default disabled:opacity-40 disabled:hover:bg-panel/70 disabled:hover:text-dim disabled:hover:ring-edge",
              touch ? "h-11 px-4 text-[14px]" : "px-2 py-0.5 text-[11.5px]",
            )}
          >
            Reset
          </HeaderChip>
        </SettingLine>
      </>
    ),
  };
  const order = SYNC_ORDER[part ?? "all"];
  if (!order.some((k) => lines[k] != null && lines[k] !== false)) return null;
  return (
    <div
      data-display-sync
      data-display-sync-part={part}
      data-text-peek={peek || undefined}
      className={cx(
        touch
          ? "@container flex flex-col divide-y divide-edge text-[14px] text-dim"
          : "flex flex-col gap-y-2 text-[11.5px] text-dim",
        // after the page's own rows, ruled off from them
        part === "look" && "border-t border-edge",
      )}
    >
      {order.map((k) => (
        <Fragment key={k}>{lines[k]}</Fragment>
      ))}
    </div>
  );
}

/** One of the All scenes rows, in the Settings idiom: the plain noun, the control, and a faint
 *  sentence saying what it does, in view rather than in a tooltip (the words alone did not
 *  read clearly enough). The sentence sits UNDER the control (beside it, the controls'
 *  differing widths left the sentences starting at different places with a run of whitespace
 *  before each; under, every row reads the same way, label, control, then what it does). The
 *  label is centred on the control's row. On a tablet's page (`touch`) the rows are a list with
 *  a rule between them and room for a finger, the label above the control where the panel is
 *  narrow (a phone), each padded alike above and below whatever group it is in; the panel trims
 *  only its own two ends (display/ScenePanel). */
export function SettingLine({
  label,
  hint,
  touch = false,
  dim = false,
  children,
}: {
  label: string;
  hint?: string;
  touch?: boolean;
  /** The label dimmed with its controls (the glass's, while the finish is Plain). */
  dim?: boolean;
  children: React.ReactNode;
}): React.JSX.Element {
  if (touch)
    return (
      <div
        data-setting-line
        className="grid grid-cols-[5.5rem_minmax(0,1fr)] items-center gap-x-4 gap-y-2 py-3.5 @max-[26rem]:grid-cols-1"
      >
        <span className={cx("text-ink", dim && "opacity-40")}>{label}</span>
        <div className="flex min-h-11 flex-wrap items-center gap-x-5 gap-y-3">{children}</div>
        {hint && (
          <span className="col-start-2 text-[13px] leading-snug text-faint @max-[26rem]:col-start-1">
            {hint}
          </span>
        )}
      </div>
    );
  return (
    <div className="grid grid-cols-[3rem_minmax(0,1fr)] items-center gap-x-2 gap-y-1">
      <span>{label}</span>
      <div className="flex min-h-8 flex-wrap items-center gap-2">{children}</div>
      <span className="col-start-2 leading-snug text-faint">{hint}</span>
    </div>
  );
}

/** The chosen scene's key: what you see, what it means, and what it does not claim. */
function SceneReading({ def, shuffle }: { def: SceneDef; shuffle: boolean }): React.JSX.Element {
  const key = def.key;
  return (
    <div data-display-scene-reading={def.id}>
      {key ? (
        <div className="min-w-0 text-[11.5px] leading-snug">
          <div className="microlabel mb-2">
            {shuffle
              ? `Now showing the ${def.label.toLowerCase()}`
              : `Reading the ${def.label.toLowerCase()}`}
          </div>
          {/* one entry a row (entries had shared a row when they fit, and
              the short ones ran together); an entry wraps within its own words in a narrow
              panel rather than run off the edge. What never breaks is the name from its dot */}
          <div className="flex flex-col gap-y-1">
            {key.reads.map((r) => (
              <div key={r.shows}>
                <span className="whitespace-nowrap">
                  <span className="text-ink">{r.shows}</span>
                  <span className="text-faint">{FACT_SEP}</span>
                </span>
                <span className="text-dim">{r.means}</span>
              </div>
            ))}
          </div>
          {key.honesty && key.honesty.length > 0 && (
            <div className="mt-2.5">
              {key.honesty.map((h) => (
                <div key={h} className="mt-0.5 text-faint italic">
                  {h}
                </div>
              ))}
            </div>
          )}
        </div>
      ) : (
        <SectionQuiet>This scene has nothing to read.</SectionQuiet>
      )}
    </div>
  );
}

/** Shuffle's controls: the order, how many tracks a scene stays for, and which scenes are in. */
function ShuffleRow(): React.JSX.Element {
  const order = useStore((s) => s.settings.displayShuffleOrder);
  const every = useStore((s) => s.settings.displayShuffleEvery);
  const exclude = useStore((s) => s.settings.displayShuffleExclude);
  const saveSettings = useStore((s) => s.saveSettings);
  const dirty = order !== "random" || every !== 1 || exclude.join() !== "sleeve";
  const toggle = (id: Shuffleable): void => {
    const next = exclude.includes(id) ? exclude.filter((x) => x !== id) : [...exclude, id];
    // one scene at least stays in the rotation
    if (SHUFFLE_POOL.every((x) => next.includes(x))) return;
    void saveSettings({ displayShuffleExclude: next });
  };
  return (
    <div className="space-y-1.5">
      <div
        data-display-shuffle-settings
        className="flex min-h-8 flex-wrap items-center justify-end gap-x-5 gap-y-1.5 text-[11.5px] text-dim"
      >
        <label className="flex items-center gap-1.5">
          Order
          <Segmented
            value={order}
            options={[
              { value: "sequential", label: "Sequential" },
              { value: "random", label: "Random" },
            ]}
            onChange={(v) => void saveSettings({ displayShuffleOrder: v })}
          />
        </label>
        <label className="flex items-center gap-1.5">
          Change every
          <Segmented
            value={every}
            options={[
              { value: 1, label: "Track" },
              { value: 2, label: "2" },
              { value: 3, label: "3" },
              { value: "album", label: "Album" },
            ]}
            onChange={(v) => void saveSettings({ displayShuffleEvery: v })}
          />
        </label>
        <div className="flex items-center gap-1.5">
          Include
          <div className="no-drag flex h-8 items-center gap-0.5 rounded-lg bg-panel/70 p-0.5 ring-1 ring-edge">
            {SCENES_ORDERED.filter((sc) => sc.id !== "shuffle").map((sc) => {
              const In = sc.icon;
              const included = !exclude.includes(sc.id);
              return (
                <button
                  key={sc.id}
                  type="button"
                  data-tip={sc.label}
                  aria-label={sc.label}
                  aria-pressed={included}
                  onClick={() => toggle(sc.id as Shuffleable)}
                  className={cx(
                    "tip-top flex h-7 w-7 items-center justify-center rounded-md transition-colors",
                    included
                      ? "text-accent hover:bg-veil"
                      : "text-faint opacity-50 hover:opacity-80",
                  )}
                >
                  <In size={13} />
                </button>
              );
            })}
          </div>
        </div>
        <HeaderChip
          type="button"
          onClick={() =>
            void saveSettings({
              displayShuffleOrder: "random",
              displayShuffleEvery: 1,
              displayShuffleExclude: ["sleeve"],
            })
          }
          disabled={!dirty}
          className="px-2 py-0.5 text-[11.5px] motion-safe:active:scale-90 disabled:cursor-default disabled:opacity-40 disabled:hover:bg-panel/70 disabled:hover:text-dim disabled:hover:ring-edge"
        >
          Reset
        </HeaderChip>
      </div>
      {/* what the three controls do, in view (they were system tooltips) */}
      <p data-display-shuffle-hint className="text-right text-[11px] text-faint">
        Sequential follows the picker's order and Random picks any other scene. Click a scene under
        Include to leave it out or bring it back.
      </p>
    </div>
  );
}

function SceneSettingsRow({ def, host }: { def: SceneDef; host: PickerHost }): React.JSX.Element {
  const shown = settingsFor(def, host);
  const { values, set, reset, dirty } = useSceneSettings(
    def,
    shown.map((s) => s.key),
  );
  // a slider's live value while the pointer moves, saved 150 ms after the last move (or on
  // release); the saved values arriving clears it
  const [live, setLive] = useState<Record<string, number>>({});
  const timers = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  useEffect(() => setLive({}), [values]);
  return (
    <div
      data-display-scene-settings
      className="flex min-h-8 flex-wrap items-center justify-end gap-x-5 gap-y-1.5 text-[11.5px] text-dim"
    >
      {shown.map((s) => {
        if (s.kind === "toggle")
          return (
            <label key={s.key} className="flex items-center gap-1.5">
              <Switch size="sm" checked={values[s.key] === true} onChange={(v) => set(s.key, v)} />
              {s.label}
            </label>
          );
        if (s.kind === "slider")
          return (
            <label key={s.key} className="flex items-center gap-1.5">
              {s.label}
              <RangeSlider
                value={live[s.key] ?? Number(values[s.key])}
                min={s.min}
                max={s.max}
                step={s.step ?? 0.1}
                ariaLabel={s.label}
                className="w-24"
                onChange={(v, final) => {
                  setLive((l) => ({ ...l, [s.key]: v }));
                  const t = timers.current[s.key];
                  if (t) clearTimeout(t);
                  if (final) set(s.key, v);
                  else timers.current[s.key] = setTimeout(() => set(s.key, v), 150);
                }}
              />
              <span className="font-mono tabular-nums text-faint">
                {(live[s.key] ?? Number(values[s.key])).toFixed(s.step && s.step < 1 ? 1 : 0)}
                {s.unit ?? ""}
              </span>
            </label>
          );
        return (
          <span key={s.key} className="flex items-center gap-1.5">
            {s.label}
            <Segmented
              value={String(values[s.key])}
              options={s.options.map((o) => ({ value: o.value, label: o.label }))}
              onChange={(v) => set(s.key, v)}
            />
          </span>
        );
      })}
      <HeaderChip
        type="button"
        onClick={reset}
        disabled={!dirty}
        className="px-2 py-0.5 text-[11.5px] motion-safe:active:scale-90 disabled:cursor-default disabled:opacity-40 disabled:hover:bg-panel/70 disabled:hover:text-dim disabled:hover:ring-edge"
      >
        Reset
      </HeaderChip>
    </div>
  );
}
