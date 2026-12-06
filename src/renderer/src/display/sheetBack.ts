import type { LinerHold, LinerTab, NavEntry } from "@/store";
import { overPage } from "./sheetSwipe";

/**
 * THE WAY BACK, NAMED (0.18.0): a step back within the screens over the page (Liner Notes, the
 * Library, Radio, one history) is a button before the screen's title, named for where it goes, as
 * the swipe goes there: another screen by its name, the album or the artist Liner Notes held
 * before by theirs, and a tab of the same one by the tab's. Null where back would close the screens
 * (the swipe's close; the X says that).
 */
export function backLabel(
  back: NavEntry | undefined,
  here: { screen: string; linerHold: LinerHold | null },
): string | null {
  if (!back || !overPage(back)) return null;
  if (back.screen !== here.screen) return SCREEN_NAMES[back.screen] ?? "Back";
  if (back.screen !== "liner-notes" || !back.liner) return SCREEN_NAMES[back.screen] ?? "Back";
  const was = back.liner.hold;
  if (!sameHold(was, here.linerHold)) return was == null ? "Now playing" : holdName(was);
  return TAB_NAMES[back.liner.tab];
}

const SCREEN_NAMES: Record<string, string> = {
  "liner-notes": "Liner Notes",
  library: "Library",
  radio: "Radio",
};

const TAB_NAMES: Record<LinerTab, string> = {
  track: "Track",
  album: "Album",
  artist: "Artist",
  gallery: "Gallery",
};

const holdName = (h: LinerHold): string => ("album" in h ? h.album.title : h.artist);

/** Whether two holds are one subject: the same album by its node, the same artist by name and id. */
function sameHold(a: LinerHold | null, b: LinerHold | null): boolean {
  if (a == null || b == null) return a === b;
  if ("album" in a) return "album" in b && a.album.id === b.album.id;
  return "artist" in b && a.artist === b.artist && (a.mbid ?? null) === (b.mbid ?? null);
}

/** What a swipe shows of a Liner Notes step it would take (display/PageLiner SheetPeek), where the
 *  screen itself can't be drawn underneath: the album or the artist by name ("Now playing" for the
 *  music it follows), the tab beneath, and whether its picture is a person's (round). */
export function peekWords(entry: NavEntry): { name: string; tab: string | null; person: boolean } {
  const hold = entry.liner?.hold ?? null;
  return {
    name: hold == null ? "Now playing" : holdName(hold),
    tab: entry.liner ? TAB_NAMES[entry.liner.tab] : null,
    person: hold != null && "artist" in hold,
  };
}
