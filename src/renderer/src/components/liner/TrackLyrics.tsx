import { trackNames } from "@shared/keys";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { LyricsResult } from "@shared/model";
import { tt } from "@/api";
import { useStore } from "@/store";
import { cx } from "@/lib/format";
import { NO_TIMING, useLyrics, useTrackLyrics, type SyncedLine } from "@/hooks/useLyrics";
import { useMotionPreference } from "@/hooks/useMotionPreference";
import { useHeight, useWidth } from "@/hooks/useWidth";
import { onDisplayPage } from "@/lib/onDisplayPage";
import { useSeekHere } from "@/lib/pageSeek";
import { scrollToVisible } from "@/lib/scroll";
import { Gliding, useWaited } from "./Arriving";
import { MoreLine } from "./MoreLine";
import type { LinerSubject } from "./useLinerSubject";
import { LINE_PX, SHOWN, VERSE_GAP, WINDOW_PX, lyricWindow } from "./lyricWindow";
import { lyricRows, secondColumn, sungRow, type LyricRow } from "./verses";

/** The section's least width for the words, opened whole, to stand in two columns. */
const TWO_COLUMNS_MIN = 720;

/**
 * A TRACK'S LYRICS, on Liner Notes' Track tab (0.18.0; any track's 0.19.0), with Lyrics on. The
 * playing track's follow along: a window of the lines around the one being sung, that one lit, each
 * a way to jump there (the panel's one lookup, hooks/useLyrics, so the two never disagree). Any
 * other track's stand at their first lines, as do words with no timing. "Show all lyrics" opens
 * them whole in the page, where the page alone scrolls (a scrolling box inside it fought a finger)
 * and never by itself, the sung line still lit; the choice is kept for the next track.
 *
 * SET AS WORDS, NOT AS ONE MORE LIST (0.19.0): in their verses (./verses), in two columns where
 * they are opened with room for them, and beside a playing track's a thin gold line that has come as
 * far as the song has.
 */
export function TrackLyrics({
  subject,
  after,
}: {
  subject: LinerSubject;
  /** What follows them, at their foot (TrackSteps TrackAfter); shown where there are lyrics. */
  after?: React.ReactNode;
}): React.JSX.Element | null {
  const lyricsOn = useStore((s) => s.settings.lyrics);
  if (!lyricsOn || subject.isRadio) return null;
  if (subject.playing) return <Following after={after} />;
  const { artist, title, album } = subject;
  return artist ? (
    <Standing key={trackNames({ artist, title, album })} subject={subject} after={after} />
  ) : null;
}

/** The playing track's. */
function Following({ after }: { after: React.ReactNode }): React.JSX.Element | null {
  const { status, result, synced, currentIndex } = useLyrics();
  if (status === "loading") return <OnTheirWay />;
  if (status !== "ready" || !result) return null;
  return <Lyrics result={result} synced={synced} sung={currentIndex} live after={after} />;
}

/** A track's that isn't playing. */
function Standing({
  subject,
  after,
}: {
  subject: LinerSubject;
  after: React.ReactNode;
}): React.JSX.Element | null {
  const { title, album, duration } = subject;
  const { status, result, synced } = useTrackLyrics({
    artist: subject.artist ?? "",
    title,
    album,
    duration,
  });
  if (status === "loading") return <OnTheirWay />;
  if (status !== "ready" || !result) return null;
  return <Lyrics result={result} synced={synced} sung={-1} live={false} after={after} />;
}

/** Their place while they are asked for, as tall as they stand folded, so the credits under them
 *  don't move down the page as they land; past a moment its heading and the gliding line say what
 *  it is for (Arriving). */
function OnTheirWay(): React.JSX.Element {
  const shown = useWaited();
  return (
    <section
      className={cx(SECTION, shown ? "liner-arrive" : "invisible")}
      aria-busy
      data-liner-asking="Lyrics"
    >
      <Heading />
      <div style={{ height: WINDOW_PX }}>
        <Gliding />
      </div>
      <div className="invisible flex" aria-hidden>
        <MoreLine open={false} onToggle={() => {}} more={SHOW_ALL} />
      </div>
    </section>
  );
}

const SECTION = "flex flex-col gap-1 pt-4";
const SHOW_ALL = "Show all lyrics";
const Heading = (): React.JSX.Element => <div className="microlabel text-dim pb-1">Lyrics</div>;

function Lyrics({
  result,
  synced,
  sung,
  live,
  after,
}: {
  result: LyricsResult;
  synced: SyncedLine[] | null;
  /** The line being sung, or -1. */
  sung: number;
  /** The track plays: its lines are places to jump to. */
  live: boolean;
  after: React.ReactNode;
}): React.JSX.Element | null {
  const reduced = useMotionPreference(useStore((s) => s.settings.motion));
  const open = useStore((s) => s.settings.linerLyricsOpen);
  const saveSettings = useStore((s) => s.saveSettings);
  const page = onDisplayPage();
  const pageSeek = useSeekHere();
  const timed = synced != null && synced.length > 0;
  const rows = useMemo(
    () => lyricRows(result.plain, timed ? synced : null),
    [timed, synced, result.plain],
  );
  // CLOSED FROM ITS FOOT, the section comes back to where the reader is: its lines gone, what lay a
  // screen or two under them would stand in their place
  const section = useRef<HTMLElement | null>(null);
  const closing = useRef(false);
  useEffect(() => {
    if (open || !closing.current) return;
    closing.current = false;
    scrollToVisible(section.current, 16);
  }, [open]);
  const { at, sung: singing } = sungRow(rows, sung);
  const folds = rows.length > SHOWN;
  const windowed = folds && !open;
  const [box, width] = useWidth();
  const split = open && folds && width >= TWO_COLUMNS_MIN ? secondColumn(rows) : rows.length;
  // THE WINDOW FOLLOWS THE SUNG LINE, its top a couple of lines above it, by moving the lines (a
  // transform, eased) rather than scrolling the clipped window: a smooth scroll of an overflow-hidden
  // box jumped in Safari and lost its ease when asked again (0.18.0). Where each line stands is read
  // off the page, since a long one takes two rows; read again as their height changes (a narrower
  // window, a typeface landing). It glides from line to line, never from the top as it is first shown.
  const lines = useRef<HTMLDivElement | null>(null);
  const [measure, tall] = useHeight();
  const attach = useCallback(
    (node: HTMLDivElement | null): void => {
      lines.current = node;
      measure(node);
    },
    [measure],
  );
  const [view, setView] = useState<(ReturnType<typeof lyricWindow> & { glides: boolean }) | null>(
    null,
  );
  useLayoutEffect(() => {
    const drawn = windowed ? lines.current : null;
    if (!drawn) {
      setView(null);
      return;
    }
    const tops = [...drawn.querySelectorAll<HTMLElement>("[data-lyric-line]")].map(
      (el) => (el.parentElement?.offsetTop ?? 0) + el.offsetTop,
    );
    setView((was) => ({ ...lyricWindow(tops, drawn.offsetHeight, at), glides: was != null }));
  }, [windowed, at, rows, tall]);
  if (result.instrumental || rows.length === 0) return null;
  // the window seeks; a second screen where the app lets it steer (lib/pageSeek); elsewhere, and
  // for a track that isn't playing, the lines are words
  const seek = !live
    ? null
    : page
      ? pageSeek
      : (secs: number): void => void tt.command({ type: "seek", positionSecs: secs });
  const offset = view?.offset ?? 0;
  const column = (from: number, to: number): React.JSX.Element[] =>
    rows
      .slice(from, to)
      .map((row, k) => (
        <Line
          key={row.line}
          row={row}
          first={k === 0}
          come={!live || !timed ? null : from + k < at ? "past" : from + k > at ? "ahead" : singing}
          onSeek={seek && row.t != null ? seek : null}
          reached={!windowed || Math.abs(from + k - Math.max(at, 0)) <= SHOWN}
          reduced={reduced}
        />
      ));
  return (
    <section
      ref={section}
      className={cx(SECTION, "liner-arrives")}
      data-liner-lyrics={windowed ? "window" : "whole"}
    >
      <Heading />
      {live && !timed && (
        <div className="text-[11.5px] text-faint pb-1" data-no-timing-note>
          {NO_TIMING}
        </div>
      )}
      <div
        ref={box}
        className={cx(windowed && "overflow-hidden")}
        style={
          windowed
            ? {
                height: WINDOW_PX,
                maskImage: `linear-gradient(${view?.fadeTop ? "transparent" : "black"}, black 12%, black 85%, ${view?.fadeFoot ? "transparent" : "black"})`,
              }
            : undefined
        }
      >
        <div
          ref={attach}
          data-lyric-lines
          className={cx("relative", split < rows.length && "grid grid-cols-2 gap-x-8")}
          style={
            windowed
              ? {
                  transform: `translateY(-${offset}px)`,
                  transition:
                    reduced || !view?.glides
                      ? undefined
                      : "transform 450ms cubic-bezier(0.2, 0.8, 0.2, 1)",
                }
              : undefined
          }
        >
          {split < rows.length ? (
            <>
              <div>{column(0, split)}</div>
              <div>{column(split, rows.length)}</div>
            </>
          ) : (
            column(0, rows.length)
          )}
        </div>
      </div>
      <div className="flex items-center gap-6 empty:hidden">
        {folds && (
          <div className="flex shrink-0">
            <MoreLine
              open={open}
              onToggle={() => {
                closing.current = open;
                void saveSettings({ linerLyricsOpen: !open });
              }}
              more={SHOW_ALL}
              data-lyrics-more
            />
          </div>
        )}
        {after}
      </div>
    </section>
  );
}

/** ONE LINE, AND ITS LENGTH OF THE LINE BESIDE THEM: gold past what is sung, as gold is what's
 *  playing everywhere, and to the middle of the line being sung. Each draws its own, the space
 *  before a verse with it, so a line of two rows and a second column need nothing measured. */
function Line({
  row,
  first,
  come,
  onSeek,
  reached,
  reduced,
}: {
  row: LyricRow;
  /** Its column's first, with no verse's space above it. */
  first: boolean;
  /** Where the song is by it: past it, not there yet, or at it, being sung (true) or its verse just
   *  over (false). Null where nothing follows the song. */
  come: "past" | "ahead" | boolean | null;
  onSeek: ((secs: number) => void) | null;
  /** Near enough the window to be tabbed to. */
  reached: boolean;
  reduced: boolean;
}): React.JSX.Element {
  const { line, t, text, verse } = row;
  const sung = come === true;
  const gap = verse && !first ? VERSE_GAP : 0;
  const own = {
    "data-lyric-line": line,
    "data-current": sung || undefined,
    // the sung line lit more than by its color: semibold, where the gold line has come to; what is
    // sung already a step quieter than what is still to come
    className: cx(
      "block w-full text-left text-[13.5px] leading-5 rounded-md px-2 py-[3px] transition-colors duration-300",
      sung
        ? "text-gold font-semibold"
        : come === "past" || come === false || !text
          ? "text-faint"
          : "text-dim",
      onSeek && !sung && "hover:text-ink hover:bg-veil",
    ),
    style: { minHeight: LINE_PX },
  };
  // no words is the music's own
  const words = text || "♪";
  return (
    <div className={cx("relative", come != null && "pl-2.5")} style={{ paddingTop: gap }}>
      {come != null && (
        <span aria-hidden className="absolute left-0 inset-y-0 w-0.5 bg-edge" data-lyric-rail>
          <span
            className="block w-full bg-gold"
            style={{
              height: come === "ahead" ? 0 : sung ? `calc(50% + ${gap / 2}px)` : "100%",
              transition: reduced ? undefined : "height 450ms ease-out",
            }}
          />
        </span>
      )}
      {onSeek && t != null ? (
        <button type="button" tabIndex={reached ? 0 : -1} onClick={() => onSeek(t)} {...own}>
          {words}
        </button>
      ) : (
        <div {...own}>{words}</div>
      )}
    </div>
  );
}
