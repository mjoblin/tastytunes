import { useEffect, useState } from "react";
import {
  isUnanswered,
  MOST_PLAYED_FROM,
  RELEASES_SPANS,
  type NewRelease,
  type NewReleases,
  type ReleasesBy,
  type ReleasesSpan,
} from "@shared/model";
import { tt } from "@/api";
import { heardFrom, whenBack } from "@/lib/backAgain";
import type { SegmentedOption } from "@/components/controls/Segmented";
import { COLLAPSED_ROWS, STEP_ROWS } from "@/components/controls/ShowMoreChip";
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
  if (playsRead) return ["most", "library", "popular"];
  return page ? ["popular"] : ["library", "popular"];
}
export const useReleaseChoices = (): ReleasesBy[] => choicesOf(usePlaysRead(), onDisplayPage());

export const RELEASES_LABEL: Record<ReleasesBy, string> = {
  most: "Your most played",
  library: "Your library's artists",
  popular: "Popular",
};
/** How far back the ones out reach, on the control and in a line. */
export const SPAN_LABEL: Record<ReleasesSpan, string> = {
  month: "30 days",
  quarter: "3 months",
  half: "6 months",
  year: "1 year",
};
const spanWords = (span: ReleasesSpan): string =>
  span === "year" ? "last year" : `last ${SPAN_LABEL[span]}`;

/** Whose they are, as the line over them ends. */
const whose = (by: ReleasesBy): string =>
  by === "most"
    ? `by artists you've played ${MOST_PLAYED_FROM} or more times`
    : by === "library"
      ? "by artists with albums in your library"
      : "by the artists ListenBrainz listeners play most";

/** The line under Out now: whose they are and in what order, else that there are none. */
export const outNowLine = (by: ReleasesBy, span: ReleasesSpan, some: boolean): string =>
  some
    ? `Albums and EPs from the ${spanWords(span)}, ${whose(by)}, newest first.`
    : `No albums or EPs from the ${spanWords(span)} ${whose(by)}.`;
/** What it says while they are asked for: past the last 30 days, a list that takes a while. */
export const outNowAsked = (span: ReleasesSpan): string =>
  span === "month"
    ? "Finding new releases."
    : `Finding releases from the ${spanWords(span)}. This can take a minute the first time.`;
const OUT_NOW_FAILED = "ListenBrainz didn't answer.";
const COMING_LINE = "Soonest first.";
const COMING_NONE = "None announced yet.";
/** What the front page's row says with none of either. */
export const noneLine = (by: ReleasesBy): string => `New albums and EPs ${whose(by)} show up here.`;

/** The view's two lists, one shown at a time. */
export type ReleasesList = "out" | "coming";
export const LIST_LABEL: Record<ReleasesList, string> = { out: "Out now", coming: "Coming up" };

/** The list shown: Out now each time the view is opened (openOnOutNow, by what opens it), and the one
 *  left for a step to an album, or to another screen, and back. */
let listLeft: ReleasesList = "out";
export const openOnOutNow = (): void => {
  listLeft = "out";
};
export function useReleasesList(): [ReleasesList, (list: ReleasesList) => void] {
  const [list, setList] = useState(listLeft);
  return [
    list,
    (next) => {
      listLeft = next;
      setList(next);
    },
  ];
}

/** The switch between them, each with how many it holds: both names always in sight, so what is
 *  coming is found without scrolling past what is out. A count still asked for says none. */
export const listOptions = ({
  value,
  near,
}: Pick<ReleasesAnswer, "value" | "near">): SegmentedOption<ReleasesList>[] =>
  (["out", "coming"] as const).map((list) => ({
    value: list,
    label: LIST_LABEL[list],
    count: (list === "out" ? value : (value ?? near))?.[list].length ?? null,
    attrs: { "data-releases-list": list },
  }));

/** What a list says over its cards, and its cards: null while they are asked for, or when they
 *  weren't answered (`failed`, asked again from there). Another span waits for Out now alone. */
export function listShown(
  list: ReleasesList,
  { value, near, unanswered }: Pick<ReleasesAnswer, "value" | "near" | "unanswered">,
  span: ReleasesSpan,
): { releases: readonly NewRelease[] | null; line: string; failed: boolean } {
  if (list === "coming") {
    const coming = (value ?? near)?.coming ?? null;
    const line = !coming ? outNowAsked("month") : coming.length > 0 ? COMING_LINE : COMING_NONE;
    return { releases: coming, line, failed: false };
  }
  if (value)
    return {
      releases: value.out,
      line: outNowLine(value.by, span, value.out.length > 0),
      failed: false,
    };
  return {
    releases: null,
    line: unanswered ? OUT_NOW_FAILED : outNowAsked(span),
    failed: unanswered,
  };
}

/** The rows a list opens on: with the view to itself, more than a section of a page shows. */
export const FIRST_ROWS = COLLAPSED_ROWS + STEP_ROWS;

/** A card's own line: the day under a list that says out or coming, else both said; an EP named
 *  as one; the library's own copy said in place of the day. One out in an earlier year says which:
 *  a year back holds both ends of a December. */
export function releaseNote(r: NewRelease, group: ReleasesList | null, now = Date.now()): string {
  if (r.copy) return "In your library";
  const earlier = r.out && Number(r.date.slice(0, 4)) < new Date(now).getFullYear();
  const day = fmtCalendarDay(r.date, earlier);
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

/** The front page's row: the view's two lists one after the other, each in its own order, so See all
 *  opens on the albums the row began with. It had led with the most played artist's, out and coming
 *  mixed, an order nothing there said and the view hadn't. */
export const inRow = (n: NewReleases): NewRelease[] => [...n.out, ...n.coming];

/** The last answers, by what was asked: a return shows them at once, and is asked again behind. */
const held = new Map<string, NewReleases>();

export interface ReleasesAnswer {
  /** undefined while asked for the first time; null for none to show (off, or no answer). */
  value: NewReleases | null | undefined;
  /** The same artists' for another span, while these are asked for or weren't answered: whose they
   *  are and what is coming are the same, so only Out now waits. */
  near: NewReleases | null;
  /** ListenBrainz didn't answer, with nothing kept to show in its place. */
  unanswered: boolean;
  again(): void;
}

/** The new releases for `by`, the ones out as far back as `span`; null leaves the choice to main,
 *  whose answer says whose they are. Not `wanted`, nothing is asked. */
export function useNewReleases(
  by: ReleasesBy | null,
  span: ReleasesSpan,
  wanted = true,
): ReleasesAnswer {
  const on = useStore((s) => s.settings.newReleases);
  const playsRead = usePlaysRead();
  const popularOnly = onDisplayPage() && !playsRead;
  // the plays read or not is part of the ask: with none to read, main picks another list
  const whom = popularOnly ? "popular" : `${by ?? "any"}|${playsRead}`;
  const key = !on || !wanted ? null : `${whom}|${span}`;
  const [asked, setAsked] = useState(0);
  const [got, setGot] = useState<{ key: string; failed: boolean } | null>(null);
  useEffect(() => {
    if (key == null) return;
    let current = true;
    let leave = (): void => {};
    const settle = (failed: boolean): void => {
      if (!current) return;
      setGot({ key, failed });
      // what stands (nothing, or the last answer) stands until it is answered
      if (failed) leave = whenBack("listenbrainz", () => setAsked((n) => n + 1));
      else heardFrom("listenbrainz");
    };
    (popularOnly ? tt.popularReleases(span) : tt.newReleases(by, span)).then(
      (v) => {
        if (!v || isUnanswered(v)) return settle(true);
        held.set(key, v);
        // and under the choice main made, so choosing it by name changes nothing on the screen
        if (!popularOnly) held.set(`${v.by}|${playsRead}|${span}`, v);
        settle(false);
      },
      () => settle(true),
    );
    return () => {
      current = false;
      leave();
    };
  }, [key, asked, by, span, popularOnly, playsRead]);
  const value = key == null ? null : held.get(key);
  const failed = got != null && got.key === key && got.failed;
  return {
    value: value ?? (key == null || failed ? null : undefined),
    near:
      key == null || value
        ? null
        : (RELEASES_SPANS.map((s) => held.get(`${whom}|${s}`)).find(Boolean) ?? null),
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
