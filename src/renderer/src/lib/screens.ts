import {
  BookOpen,
  Cog,
  Command,
  Disc3,
  HardDrive,
  Heart,
  History,
  Library,
  ListMusic,
  ListOrdered,
  PictureInPicture2,
  Bookmark,
  RadioTower,
  Search,
} from "lucide-react";
import { isStringArray } from "@shared/guards";
import type { Screen } from "@/store";

/**
 * THE screen registry — the single source for every surface that lists
 * screens: the nav, the command palette, the keyboard shortcuts, and the
 * shortcuts overlay. It used to live in three hand-synced copies, which is
 * exactly how the L-shortcut collision happened (a screen key silently
 * shadowing a transport key). Keys must never collide with the transport
 * shortcuts in useShortcuts (J/L seek, K/space, M mute, arrows).
 */
export interface ScreenDef {
  id: Screen;
  label: string;
  icon: typeof Disc3;
  key: string;
  /** Keys that still reach the screen but are shown nowhere (the nav, the
   *  palette and the ? overlay name `key` alone): a retired key kept for
   *  the fingers that learned it, for one cycle. */
}

/**
 * ORDER IS BY THE USER'S MENTAL MODEL, not by how the data is stored.
 * Since 2026-07-26 this is the DEFAULT rather than the last
 * word: the rail is user-reorderable (settings.navOrder, resolved through
 * sanitizeNavOrder below), and this array is what an untouched install shows
 * and what "Reset order" returns to. Everything below still describes why the
 * default is what it is — a good default is most of the feature.
 *
 * Four runs, no dividers — the grouping has to survive rows being hidden, and
 * visual sections stay an unspent lever for if the rail ever gets long enough
 * to need them:
 *
 *   playing now      Now Playing · Queue
 *   find / everything Search · Library
 *   set up for later Presets · Playlists · Favorites
 *   dipped into      Radio · Recently Played
 *   system           Device
 *
 * Presets sits with Playlists and Favorites — all three are "things I set up
 * so I can play them later", and that a preset lives in a device slot while a
 * playlist is a local file is OUR distinction, not the listener's. Within the
 * trio the order runs most-deliberate to most-casual: a preset is a slot you
 * assigned, a playlist you built, a favorite you merely flagged in passing.
 * Radio and Recently Played sink on FREQUENCY rather than kind (Radio is a
 * browse surface like Library) — the rarely-opened belong near the bottom.
 *
 * KEYS ARE INDEPENDENT OF ORDER and must stay put when this list is
 * rearranged: muscle memory is the whole point of them.
 */
export const NAV_SCREENS: ScreenDef[] = [
  { id: "now-playing", label: "Now Playing", icon: Disc3, key: "N" },
  // Liner Notes (0.18.0): the sleeve opened flat, right under what it follows. O as in nOtes: L is
  // a seek key, N Now Playing's
  { id: "liner-notes", label: "Liner Notes", icon: BookOpen, key: "O" },
  { id: "queue", label: "Queue", icon: ListMusic, key: "Q" },
  // 'S' was held INERT for this screen since 2026-07-24, when Sources moved to
  // 'C' — key quality follows visit frequency, and search will be constant.
  // It leads the finding cluster: search when you don't know where it is,
  // browse when you do.
  { id: "search", label: "Search", icon: Search, key: "S" },
  { id: "library", label: "Library", icon: Library, key: "I" },
  // Bookmark (0.18.0; the radio before, from when presets were mostly stations): a preset is a
  // saved place to go back to, a station, an album or a playlist, and the Radio screen below it
  // has the radio tower; saving to one is the bookmark with a plus
  { id: "presets", label: "Presets", icon: Bookmark, key: "P" },
  // 'A' as in plAylists — S is the Search screen's, and P/L are long gone
  // (Presets, and L is a transport seek key). ListOrdered rather than
  // ListMusic: the queue owns that one, and a playlist IS a saved ordering.
  { id: "playlists", label: "Playlists", icon: ListOrdered, key: "A" },
  // V as in faVorites (F belongs to display mode, H was left free for future
  // transport use) — must stay clear of J/L/K/space/M/F like every screen key
  { id: "favorites", label: "Favorites", icon: Heart, key: "V" },
  // R as in Radio (0.8.0): it was T as in Tuner while R
  // belonged to Recently Played; with History on H, R is Radio's and T is free
  { id: "radio", label: "Radio", icon: RadioTower, key: "R" },
  // History (0.8.0): the device log AND the listening record; the id stays
  // recently-played so saved nav orders survive the rename. H as in History.
  // R, Recently Played's old key, was a hidden alias for three days and now
  // opens Radio
  { id: "recently-played", label: "History", icon: History, key: "H" },
  // Sources USED to be its own row (key 'C'); it's a section of the Device
  // screen now — both are "system, not music", and Sources is one rarely-used
  // action. 'C' is free again and deliberately not reused.
  { id: "device", label: "Device", icon: HardDrive, key: "D" },
];
export const SETTINGS_SCREEN: ScreenDef = {
  id: "settings",
  label: "Settings",
  icon: Cog,
  key: "E",
};
export const SCREENS: ScreenDef[] = [...NAV_SCREENS, SETTINGS_SCREEN];

/**
 * A screen's icon, for the places that show a screen's contents outside its own screen (the second
 * screen's list tabs and buttons, the menu bar panel's empty states), so the Queue drawn there is
 * the Queue in the navigation panel. Every Screen is in SCREENS.
 */
export function screenIcon(id: Screen): ScreenDef["icon"] {
  return (SCREENS.find((s) => s.id === id) ?? NAV_SCREENS[0]).icon;
}

/**
 * Screens that can never be hidden from the nav (feature: hideable nav items).
 * 'settings' lives in the nav's pinned bottom cluster and stays locked — always
 * shown, no right-click hide menu — same as 'now-playing' up top.
 */
export const NAV_UNHIDEABLE: Screen[] = ["now-playing", "settings"];

/**
 * Sanitize a persisted nav hide-set into real, hideable registry ids: drops
 * anything that isn't a NAV_SCREENS id, strips the unhideable screens
 * ('now-playing'), and de-dupes. Owned by the registry so the nav, the
 * Settings card, and the palette all agree on what "hidden" means.
 */
export function sanitizeNavHidden(raw: readonly string[] | null | undefined): Screen[] {
  if (!isStringArray(raw)) return [];
  const hideable = new Set<string>(
    NAV_SCREENS.map((s) => s.id).filter((id) => !NAV_UNHIDEABLE.includes(id)),
  );
  const out: Screen[] = [];
  for (const id of raw) {
    if (hideable.has(id) && !out.includes(id as Screen)) out.push(id as Screen);
  }
  return out;
}

/**
 * Resolve the user's stored nav order into the real, ordered list of nav-rail
 * screen ids. ALWAYS returns every NAV_SCREENS id exactly once, so callers can
 * map it directly; `[]`, garbage, or a partial list all resolve to something
 * complete and sane. Owned by the registry so the nav, the Settings list and
 * the search rail can't disagree about what "the user's order" is.
 *
 * THE SUBTLE RULE — an id missing from the stored order is inserted at its
 * REGISTRY POSITION, never appended. Appending is the obvious implementation
 * and it is wrong: the day a twelfth screen ships, every user who has ever
 * dragged this list would find it dumped at the bottom instead of where the
 * curated default puts it. So a missing id lands directly after its nearest
 * earlier registry neighbour that IS placed (or at the top if it has none),
 * which means a whole run of new screens arrives in registry order, in the
 * right neighbourhood, without disturbing anything the user arranged.
 *
 * Hidden screens are NOT filtered here — they hold their slot so unhiding
 * restores position. Filtering is the nav's job, after ordering.
 */
export function sanitizeNavOrder(raw: readonly string[] | null | undefined): Screen[] {
  const registry = NAV_SCREENS.map((s) => s.id);
  if (!isStringArray(raw) || raw.length === 0) return registry;

  const known = new Set<string>(registry);
  const out: Screen[] = [];
  for (const id of raw) {
    if (known.has(id) && !out.includes(id as Screen)) out.push(id as Screen);
  }

  // Walk the registry FORWARD so a run of consecutive newcomers keeps its own
  // relative order as it is threaded back in.
  registry.forEach((id, i) => {
    if (out.includes(id)) return;
    let at = 0;
    for (let j = i - 1; j >= 0; j--) {
      const placed = out.indexOf(registry[j]);
      if (placed >= 0) {
        at = placed + 1;
        break;
      }
    }
    out.splice(at, 0, id);
  });
  return out;
}

/** NAV_SCREENS in the user's order — the one list every nav surface renders. */
export function orderedNavScreens(raw: readonly string[] | null | undefined): ScreenDef[] {
  const byId = new Map(NAV_SCREENS.map((s) => [s.id, s]));
  return sanitizeNavOrder(raw).map((id) => byId.get(id)!);
}

/** Hideable nav-tool ids — the pinned bottom-cluster buttons, minus the locked ones. */
export type NavTool = "commands" | "mini-player";

/** A hideable nav tool. Mirrors ScreenDef's id/label/icon (no shortcut key). */
export interface NavToolDef {
  id: NavTool;
  label: string;
  icon: typeof Disc3;
}

/**
 * THE nav-tools registry — the pinned bottom-cluster buttons (below the
 * screens) that can be hidden from the nav, same as screens. Owned here so the
 * Nav and the Settings "Sidebar" card agree on ids/labels/icons. Settings and
 * Collapse are deliberately absent: Settings stays locked, Collapse is the
 * nav's own control and is never hideable. Every hidden tool keeps an alternate
 * route (Commands: the palette shortcut; mini player: the palette + View menu).
 */
export const NAV_TOOLS: NavToolDef[] = [
  { id: "commands", label: "Commands", icon: Command },
  { id: "mini-player", label: "Mini player", icon: PictureInPicture2 },
];

/**
 * Sanitize a persisted nav-tool hide-set into real tool ids: drops anything
 * that isn't a NAV_TOOLS id and de-dupes. Mirrors sanitizeNavHidden; kept
 * separate because tool ids and screen ids are different id-spaces.
 */
export function sanitizeNavHiddenTools(raw: readonly string[] | null | undefined): NavTool[] {
  if (!isStringArray(raw)) return [];
  const known = new Set<string>(NAV_TOOLS.map((t) => t.id));
  const out: NavTool[] = [];
  for (const id of raw) {
    if (known.has(id) && !out.includes(id as NavTool)) out.push(id as NavTool);
  }
  return out;
}

/** Platform modifier label for shortcut chips ("⌘K" / "Ctrl+K"). */
export const IS_MAC = /mac/i.test(navigator.platform);
export const IS_WINDOWS = /win/i.test(navigator.platform);
export const MOD = IS_MAC ? "⌘" : "Ctrl+";
/** The mini player's key as it shows (hooks/useShortcuts, the View menu's accelerator): the one
 *  Apple's Music and iTunes give theirs. */
export const MINI_KEY = `⇧${MOD}M`;
