import type { PlacePath } from "@/components/chrome/KeyCaps";

/**
 * THE TIPS (0.17.0): one line at a time at the foot of Now Playing while nothing is playing
 * (playback/TipLine), and every line in the Tips window (overlays/TipsOverlay). A line is pieces,
 * so its keys and places are drawn their own way (chrome/KeyCaps): text, a key, a chord, or a
 * place. A key a line names is one the shortcut overlay lists, and a place is a tab by its id, so a
 * line can't name a key or a tab that has moved (S245; the tabs by type).
 *
 * In the order a new install meets them: the two that open everything else first. A line the app
 * already says elsewhere stays in the list but out of the rotation (Now Playing's own note says
 * Press F while a track plays).
 */

/** A chord's "mod" is the platform's command key, drawn as KeyCaps' MOD_KEY (⌘, or Ctrl). */
export type TipPiece =
  string | { key: string } | { chord: readonly string[] } | { place: PlacePath };

export type TipGroup = "keys" | "clicks" | "around";

export interface Tip {
  id: string;
  group: TipGroup;
  pieces: readonly TipPiece[];
  /** Left out of the tip line's rotation; still in the Tips window. */
  listOnly?: true;
}

/** The Tips window's headings, in its order. */
export const TIP_GROUPS: ReadonlyArray<{ id: TipGroup; title: string }> = [
  { id: "keys", title: "Keys" },
  { id: "clicks", title: "Clicks and drags" },
  { id: "around", title: "Around the app" },
];

export const TIPS: readonly Tip[] = [
  {
    id: "shortcuts",
    group: "keys",
    pieces: ["Press ", { key: "?" }, " to see every keyboard shortcut."],
  },
  {
    id: "palette",
    group: "keys",
    pieces: ["Press ", { chord: ["mod", "K"] }, " to run any command by name."],
  },
  {
    id: "display-mode",
    group: "keys",
    pieces: ["Press ", { key: "F" }, " for full-screen display mode."],
  },
  {
    id: "liner-notes",
    group: "keys",
    pieces: ["Press ", { key: "O" }, " to open Liner Notes for the album that's playing."],
  },
  {
    id: "liner-notes-pages",
    group: "around",
    pieces: ["Open any album or artist in Liner Notes from its page, while the music plays on."],
  },
  {
    id: "second-screen",
    group: "around",
    pieces: [
      "Show full-screen display mode on a tablet with Second screen, in ",
      { place: { settings: "second-screen" } },
      ".",
    ],
  },
  {
    id: "lyrics-seek",
    group: "clicks",
    pieces: ["In the lyrics panel, click a line to jump to that point in the song."],
  },
  {
    id: "filter",
    group: "keys",
    pieces: ["Press ", { key: "/" }, " to filter the list on screen."],
  },
  {
    id: "drag-album",
    group: "clicks",
    pieces: ["Drag an album onto Queue, Playlists or Favorites in the navigation panel."],
  },
  {
    id: "presets-keys",
    group: "keys",
    pieces: ["Press a number from ", { key: "1" }, " to ", { key: "9" }, " to play that preset."],
  },
  {
    id: "schedules",
    group: "around",
    pieces: [
      "Wake the streamer to a preset each morning with a schedule, in ",
      { place: { settings: "schedules" } },
      ".",
    ],
  },
  {
    id: "signal-lamp",
    group: "clicks",
    pieces: ["Click the signal-quality lamp on Now Playing to see the full signal chain."],
  },
  {
    id: "next-scene",
    group: "keys",
    pieces: ["In full-screen display mode, press ", { key: "Tab" }, " for the next scene."],
  },
  {
    id: "scroll-volume",
    group: "clicks",
    pieces: ["Scroll over the volume control to change the volume."],
  },
  {
    id: "rediscover",
    group: "around",
    pieces: [
      "Find albums you started and never finished in ",
      { place: { history: "rediscover" } },
      ".",
    ],
  },
  {
    id: "preset-volume",
    group: "around",
    pieces: [
      "Set a volume for a preset on its card in Presets, and it's applied whenever the preset plays (pre-amp mode only).",
    ],
  },
  {
    id: "volume-limit",
    group: "around",
    pieces: ["Set a volume limit in ", { place: { settings: "behavior" } }, "."],
  },
  {
    id: "hide-screens",
    group: "around",
    pieces: [
      "Hide screens you don't use from the navigation panel, in ",
      { place: { settings: "appearance" } },
      ".",
    ],
  },
  {
    id: "action-links",
    group: "around",
    pieces: [
      "Control playback from a programmable keypad or an app launcher with tastytunes:// links, in ",
      { place: { settings: "integrations" } },
      ".",
    ],
  },
  {
    id: "requests",
    group: "keys",
    pieces: [
      "Press ",
      { key: "`" },
      " and choose Requests to see every request TastyTunes makes to online services.",
    ],
  },
];

/** The lines the tip line shows, in turn. */
export const TIP_ROTATION: readonly Tip[] = TIPS.filter((t) => !t.listOnly);

/** Where the tip line is in its turn, from the saved count (any number, a stale one included). */
export function tipAt(saved: number, length = TIP_ROTATION.length): number {
  if (!Number.isFinite(saved) || length <= 0) return 0;
  return ((Math.trunc(saved) % length) + length) % length;
}
