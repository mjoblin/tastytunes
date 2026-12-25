import { useEffect, useState } from "react";
import {
  isUnanswered,
  MOST_PLAYED_FROM,
  type NewRelease,
  type NewReleases,
  type ReleasesBy,
} from "@shared/model";
import { tt } from "@/api";
import { missingAlbumHold } from "@/components/liner/missingHold";
import { fmtCalendarDay } from "@/lib/format";
import { FACT_SEP } from "@/lib/mediaFacts";
import { albumNodeOf } from "@/lib/mediaRef";
import { onDisplayPage } from "@/lib/onDisplayPage";
import { useStore, type LinerHold } from "@/store";

/**
 * NEW RELEASES, ONE HOME for the window's Library (its front page's shelf and its view) and a second
 * screen's (0.19.0; main/lookups/newReleases answers them): whose releases may be chosen, the ask,
 * and what the words over them and on each card say.
 */

/** Whether the plays may be read here: the record kept and shown, and on a second screen, one the
 *  owner allowed (display/pageSettings forThisPage puts both off on another). */
const usePlaysRead = (): boolean =>
  useStore((s) => s.settings.listeningRecord && s.settings.showListeningHistory);

/** The choices offered: all three where the plays may be read; with none to read, the library's
 *  artists and the popular ones; on a second screen not allowed them, the popular ones alone, the
 *  rest saying who is played here. */
export function choicesOf(playsRead: boolean, page: boolean): ReleasesBy[] {
  if (playsRead) return ["most", "all", "popular"];
  return page ? ["popular"] : ["all", "popular"];
}
export const useReleaseChoices = (): ReleasesBy[] => choicesOf(usePlaysRead(), onDisplayPage());

export const releasesLabel = (by: ReleasesBy, playsRead: boolean): string =>
  by === "most"
    ? "Most played"
    : by === "popular"
      ? "Popular"
      : playsRead
        ? "All artists you've played"
        : "In your library";

/** Whose they are, as the line over them ends. */
const whose = (by: ReleasesBy, playsRead: boolean): string =>
  by === "most"
    ? `by artists you've played ${MOST_PLAYED_FROM} or more times`
    : by === "popular"
      ? "by the artists ListenBrainz listeners play most"
      : playsRead
        ? "by artists you've played or have in your library"
        : "by artists in your library";

/** The line under Out now. */
export const outNowLine = (by: ReleasesBy, playsRead: boolean): string =>
  `Albums and EPs from the last 30 days, ${whose(by, playsRead)}, most ${by === "popular" ? "popular" : "played"} first.`;
export const COMING_LINE = "Soonest first.";
/** What the whole view says with none of either. */
export const noneLine = (by: ReleasesBy, playsRead: boolean): string =>
  `New albums and EPs ${whose(by, playsRead)} show up here.`;

/** A card's own line: the day under a heading that says out or coming, else both said; an EP named
 *  as one; the library's own copy said in place of the day. */
export function releaseNote(r: NewRelease, group: "out" | "coming" | null): string {
  if (r.copy) return "In your library";
  const day = fmtCalendarDay(r.date);
  const when = group ? day : r.out ? `Out ${day}` : `Coming ${day}`;
  return r.ep ? `EP${FACT_SEP}${when}` : when;
}

/** What a release opens: its page in Liner Notes, the library's copy where it has one. */
export function releaseHold(r: NewRelease): LinerHold {
  if (r.copy) return { album: albumNodeOf(r.copy) };
  const year = Number(r.date.slice(0, 4));
  return missingAlbumHold(
    { id: r.id, title: r.title, year, kind: "studio", note: null, cover: r.cover, copy: null },
    r.artist,
    r.artistId,
  );
}

/** Both groups as one row, the most played (or most popular) artist's first. */
export const byPlace = (n: NewReleases): NewRelease[] =>
  [...n.out, ...n.coming].sort((a, b) => a.place - b.place);

/** The last answers, by what was asked: a return shows them at once, and is asked again behind. */
const held = new Map<string, NewReleases>();

export interface ReleasesAnswer {
  /** undefined while asked for the first time; null for none to show (off, or no answer). */
  value: NewReleases | null | undefined;
  /** ListenBrainz didn't answer, with nothing kept to show in its place. */
  unanswered: boolean;
  again(): void;
}

/** The new releases for `by`; null leaves the choice to main, whose answer says whose they are.
 *  Not `wanted`, nothing is asked. */
export function useNewReleases(by: ReleasesBy | null, wanted = true): ReleasesAnswer {
  const on = useStore((s) => s.settings.newReleases);
  const playsRead = usePlaysRead();
  const popularOnly = onDisplayPage() && !playsRead;
  // the plays read or not is part of the ask: "All artists you've played" without them is the library's
  const key = !on || !wanted ? null : popularOnly ? "popular" : `${by ?? "any"}|${playsRead}`;
  const [asked, setAsked] = useState(0);
  const [got, setGot] = useState<{ key: string; failed: boolean } | null>(null);
  useEffect(() => {
    if (key == null) return;
    let current = true;
    const settle = (failed: boolean): void => {
      if (current) setGot({ key, failed });
    };
    (popularOnly ? tt.popularReleases() : tt.newReleases(by)).then(
      (v) => {
        if (!v || isUnanswered(v)) return settle(true);
        held.set(key, v);
        // and under the choice main made, so choosing it by name changes nothing on the screen
        if (!popularOnly) held.set(`${v.by}|${playsRead}`, v);
        settle(false);
      },
      () => settle(true),
    );
    return () => {
      current = false;
    };
  }, [key, asked, by, popularOnly, playsRead]);
  const value = key == null ? null : held.get(key);
  const failed = got != null && got.key === key && got.failed;
  return {
    value: value ?? (key == null || failed ? null : undefined),
    unanswered: failed && value == null,
    again: () => {
      setGot(null);
      setAsked((n) => n + 1);
    },
  };
}

/** The choice shown: the one made, where it is still offered, else null (main's pick). */
export const choiceIn = (
  by: ReleasesBy | null,
  offered: readonly ReleasesBy[],
): ReleasesBy | null => (by != null && offered.includes(by) ? by : null);

export { usePlaysRead };
