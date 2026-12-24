import { useEffect, useMemo, useRef } from "react";
import type { LyricsResult } from "@shared/model";
import { tt } from "@/api";
import { useStore } from "@/store";
import { cx } from "@/lib/format";
import { trackNames } from "@/lib/linerHold";
import { NO_TIMING, useLyrics, useTrackLyrics, type SyncedLine } from "@/hooks/useLyrics";
import { useMotionPreference } from "@/hooks/useMotionPreference";
import { onDisplayPage } from "@/lib/onDisplayPage";
import { useSeekHere } from "@/lib/pageSeek";
import { scrollToVisible } from "@/lib/scroll";
import { MoreLine } from "./MoreLine";
import type { LinerSubject } from "./useLinerSubject";
import { SHOWN, lyricWindow } from "./lyricWindow";

/** A line's height in the window, and the least one takes with all of them shown. */
const LINE_PX = 26;

/**
 * A TRACK'S LYRICS, on Liner Notes' Track tab (0.18.0; any track's 0.19.0), with Lyrics on. The
 * playing track's follow along: a window of the lines around the one being sung, that one lit, each
 * a way to jump there (the panel's one lookup, hooks/useLyrics, so the two never disagree). Any
 * other track's stand at their first lines, as do words with no timing. "Show all lyrics" opens
 * them whole in the page, where the page alone scrolls (a scrolling box inside it fought a finger)
 * and never by itself, the sung line still lit; the choice is kept for the next track.
 */
export function TrackLyrics({ subject }: { subject: LinerSubject }): React.JSX.Element | null {
  const lyricsOn = useStore((s) => s.settings.lyrics);
  if (!lyricsOn || subject.isRadio) return null;
  if (subject.playing) return <Following />;
  const { artist, title, album } = subject;
  return artist ? <Standing key={trackNames({ artist, title, album })} subject={subject} /> : null;
}

/** The playing track's. */
function Following(): React.JSX.Element | null {
  const { status, result, synced, currentIndex } = useLyrics();
  if (status !== "ready" || !result) return null;
  return <Lyrics result={result} synced={synced} sung={currentIndex} live />;
}

/** A track's that isn't playing. */
function Standing({ subject }: { subject: LinerSubject }): React.JSX.Element | null {
  const { title, album, duration } = subject;
  const { status, result, synced } = useTrackLyrics({
    artist: subject.artist ?? "",
    title,
    album,
    duration,
  });
  if (status !== "ready" || !result) return null;
  return <Lyrics result={result} synced={synced} sung={-1} live={false} />;
}

function Lyrics({
  result,
  synced,
  sung,
  live,
}: {
  result: LyricsResult;
  synced: SyncedLine[] | null;
  /** The line being sung, or -1. */
  sung: number;
  /** The track plays: its lines are places to jump to. */
  live: boolean;
}): React.JSX.Element | null {
  const reduced = useMotionPreference(useStore((s) => s.settings.motion));
  const open = useStore((s) => s.settings.linerLyricsOpen);
  const saveSettings = useStore((s) => s.saveSettings);
  const page = onDisplayPage();
  const pageSeek = useSeekHere();
  const timed = synced != null && synced.length > 0;
  const lines = useMemo(
    (): Array<{ t: number | null; text: string }> =>
      timed
        ? synced
        : (result.plain?.trim().split(/\r?\n/) ?? []).map((text) => ({ t: null, text })),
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
  if (result.instrumental || lines.length === 0) return null;
  // the window seeks; a second screen where the app lets it steer (lib/pageSeek); elsewhere, and
  // for a track that isn't playing, the lines are words
  const seek = !live
    ? null
    : page
      ? pageSeek
      : (secs: number): void => void tt.command({ type: "seek", positionSecs: secs });
  const folds = lines.length > SHOWN;
  const windowed = folds && !open;
  // THE WINDOW FOLLOWS THE SUNG LINE, its top a couple of lines above it, by moving the lines (a
  // transform, eased) rather than scrolling the clipped window: a smooth scroll of an overflow-hidden
  // box jumped in Safari and lost its ease when asked again (0.18.0). Its edges fade only where
  // lines go on past them: never above the first line nor below the last (lyricWindow)
  const at = Math.max(sung, 0);
  const { top, fadeTop, fadeFoot } = lyricWindow(at, lines.length);
  const offset = top * LINE_PX;
  return (
    <section
      ref={section}
      className="flex flex-col gap-1 pt-4"
      data-liner-lyrics={windowed ? "window" : "whole"}
    >
      <div className="microlabel text-dim pb-1">Lyrics</div>
      {live && !timed && (
        <div className="text-[11.5px] text-faint pb-1" data-no-timing-note>
          {NO_TIMING}
        </div>
      )}
      <div
        className={cx("relative", windowed && "overflow-hidden")}
        style={
          windowed
            ? {
                height: SHOWN * LINE_PX,
                maskImage: `linear-gradient(${fadeTop ? "transparent" : "black"}, black 12%, black 85%, ${fadeFoot ? "transparent" : "black"})`,
              }
            : undefined
        }
      >
        <div
          data-lyric-lines
          style={
            windowed
              ? {
                  transform: `translateY(-${offset}px)`,
                  transition: reduced
                    ? undefined
                    : "transform 450ms cubic-bezier(0.2, 0.8, 0.2, 1)",
                }
              : undefined
          }
        >
          {lines.map(({ t, text }, i) => {
            const line = {
              "data-lyric-line": i,
              "data-current": i === sung || undefined,
              // the sung line lit more than by its color: semibold on a band of the accent; the
              // rest a step quieter round it, and read as words where they are there to be read
              // (opened whole, or with no line sung)
              className: cx(
                "block w-full text-left text-[13.5px] rounded-md px-2 transition-colors duration-300",
                windowed ? "truncate" : "py-[3px] leading-5",
                i === sung
                  ? "bg-accentdim text-accent font-semibold"
                  : windowed && live && timed
                    ? "text-faint"
                    : "text-dim",
                seek && t != null && i !== sung && "hover:text-ink hover:bg-veil",
              ),
              style: windowed
                ? { height: LINE_PX, lineHeight: `${LINE_PX}px` }
                : { minHeight: LINE_PX },
            };
            // a timed line with no words is the music's; a plain one is the space between verses
            const words = text || (timed ? "♪" : "\u00a0");
            return seek && t != null ? (
              <button
                key={i}
                type="button"
                tabIndex={!windowed || Math.abs(i - at) <= SHOWN ? 0 : -1}
                onClick={() => seek(t)}
                {...line}
              >
                {words}
              </button>
            ) : (
              <div key={i} {...line}>
                {words}
              </div>
            );
          })}
        </div>
      </div>
      {folds && (
        <MoreLine
          open={open}
          onToggle={() => {
            closing.current = open;
            void saveSettings({ linerLyricsOpen: !open });
          }}
          more="Show all lyrics"
          data-lyrics-more
        />
      )}
    </section>
  );
}
