import { holdName } from "@/lib/linerHold";
import { stepName, TAB_NAMES } from "@/lib/backStep";
import type { LinerHold, NavEntry } from "@/store";
import { overPage } from "./sheetSwipe";

/**
 * THE WAY BACK, NAMED (0.18.0): a step back within the screens over the page (Liner Notes, the
 * Library, Radio, Search, one history) is a button before the screen's title, named for where it goes
 * (lib/backStep), as the swipe goes there. Null where back would close the screens (the swipe's
 * close; the X says that).
 */
export function backLabel(
  back: NavEntry | undefined,
  here: { screen: string; linerHold: LinerHold | null },
): string | null {
  return back && overPage(back) ? stepName(back, here) : null;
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
