import { Fragment, useMemo } from "react";
import {
  audioAnalysisKey,
  discGroups,
  trackPosition,
  type MediaNode,
  type TrackOnCopy,
} from "@shared/model";
import { listHeading } from "@/components/chrome/Chrome";
import { useStore } from "@/store";
import { cx, fmtTime, SIGNAL_LABELS, signalQuality } from "@/lib/format";
import { SignalLamp } from "@/components/device/SignalLamp";
import { FACT_SEP } from "@/lib/mediaFacts";
import { useKnownDrs } from "@/lib/audioAnalysis";
import { nameKey } from "@shared/keys";
import { useTrackJump } from "@/lib/useTrackJump";
import { drTone } from "@/lib/drTone";
import { usePlayingDr } from "@/components/media/waveformAnalysis";
import type { LinerSubject } from "./useLinerSubject";

/**
 * THE COPY'S TRACKS (0.18.0, Liner Notes step 2), the left leaf's lower half: its dynamic range
 * for each track as a row of bars (the database's bands' colors, the playing one marked), then the
 * track list, a row playing the album from there; and the signal in one line with one lamp, from
 * the file to what the streamer does. An album of several discs is parted by them (0.20.0): the
 * list under the Library's own "Disc N" headings, the bars with a wider gap where a disc starts,
 * since each disc's tracks are numbered from one.
 */
export function LinerTracks({
  subject,
  copy,
  measuring,
}: {
  subject: LinerSubject;
  copy: TrackOnCopy;
  /** How far the album's measuring has got (lib/albumOnPlay useAlbumAnalyzing); null when idle. */
  measuring: { at: number; of: number } | null;
}): React.JSX.Element {
  const keys = useMemo(() => copy.tracks.map((t) => audioAnalysisKey(t)), [copy.tracks]);
  const known = useKnownDrs(keys);
  const playing = subject.playing ? copy.at : -1;
  // the playing track's DR live, as it lands (the cache-only read above is read again only when
  // its keys change or a sweep ends, not as the playing file finishes measuring)
  const playingDr = usePlayingDr();
  const drs = useMemo(
    () => (playing >= 0 && playingDr != null ? { ...known, [keys[playing]]: playingDr } : known),
    [known, keys, playing, playingDr],
  );
  return (
    <>
      <DrBars
        tracks={copy.tracks}
        keys={keys}
        drs={drs}
        playing={playing}
        measuring={
          measuring &&
          (measuring.at > 0 && measuring.of > 0
            ? `Analyzing ${measuring.at} of ${measuring.of} tracks…`
            : "Analyzing the album…")
        }
      />
      <TrackList
        copy={copy}
        drs={drs}
        keys={keys}
        playing={playing}
        moves={subject.playing === true}
      />
      {/* the live signal, so only while the subject is what plays (the last played beside another
          source's signal would describe the wrong thing); the track's plays are the Track tab's
          Your listening (YourListening's TrackListening) */}
      {copy.at >= 0 && subject.playing && <SignalLine track={copy.tracks[copy.at]} />}
    </>
  );
}

/** The DR scale's top: the bars' full height (the database rarely sees beyond). */
const DR_TOP = 20;

function DrBars({
  tracks,
  keys,
  drs,
  playing,
  measuring,
}: {
  tracks: readonly MediaNode[];
  keys: readonly string[];
  drs: Record<string, number>;
  playing: number;
  /** How far the measuring has got, in words, or null while there is none. */
  measuring: string | null;
}): React.JSX.Element | null {
  const known = keys.filter((k) => drs[k] != null).length;
  // a disc's first bar, past the first disc's, stands apart, in all three rows alike
  const places = useMemo(() => discPlaces(tracks), [tracks]);
  // the whole of it from the first word of measuring, its bars flat until each track's comes, and
  // the words beside its name: a line of their own over it, then the bars as the first was known,
  // moved the track list under the pointer twice, and back as they ended (0.20.0)
  if (known === 0 && !measuring) return null;
  const apart = (i: number): string | false => i > 0 && places[i] === 0 && "ml-2";
  return (
    <div className="flex flex-col gap-1" data-liner-dr-bars>
      <div className="flex items-baseline gap-3">
        <div className="microlabel text-dim">Dynamic range</div>
        {measuring && (
          <div
            className="-my-1 min-w-0 truncate text-[12px] text-faint motion-safe:animate-pulse"
            data-liner-measuring-album
          >
            {measuring}
          </div>
        )}
      </div>
      <div className="flex items-end gap-[3px] h-[46px]">
        {tracks.map((t, i) => {
          const dr = drs[keys[i]];
          return (
            <i
              key={t.id}
              data-tip={
                dr != null
                  ? `${trackPosition(t) ?? i + 1}. ${t.title}${FACT_SEP}DR${dr}`
                  : `${trackPosition(t) ?? i + 1}. ${t.title}`
              }
              className={cx(
                "tip-top flex-1 min-w-0 rounded-t-[2px] transition-opacity",
                apart(i),
                i === playing ? "opacity-100" : "opacity-60 hover:opacity-90",
              )}
              style={{
                height: dr != null ? `${Math.max(8, Math.min(dr / DR_TOP, 1) * 100)}%` : "4%",
                background: dr != null ? drTone(dr).tone : "var(--color-edge2, currentColor)",
              }}
            />
          );
        })}
      </div>
      {/* the playing track: its bar at full strength and a short accent line under it, as the
          track list's row says it in the accent (no box drawn round a bar) */}
      <div className="flex gap-[3px] h-[2px] mt-[3px]" aria-hidden>
        {tracks.map((t, i) => (
          <span
            key={t.id}
            className={cx("flex-1 min-w-0 rounded-full", apart(i), i === playing && "bg-accent")}
            data-liner-dr-playing={i === playing || undefined}
          />
        ))}
      </div>
      {/* EACH BAR'S TRACK NUMBER UNDER IT (0.18.0), small, the playing one in the accent; past
          DR_NUMBERS_ALL tracks each disc's first and every fifth, the last and the playing one,
          so the numbers never crowd; each disc counted from one, as the list counts them */}
      <div className="flex gap-[3px] mt-1" aria-hidden data-liner-dr-numbers>
        {tracks.map((t, i) => {
          const shown =
            tracks.length <= DR_NUMBERS_ALL ||
            places[i] === 0 ||
            i === tracks.length - 1 ||
            i === playing ||
            (places[i] + 1) % 5 === 0;
          return (
            <span
              key={t.id}
              className={cx(
                "flex-1 min-w-0 text-center font-mono text-[9.5px] leading-none tabular-nums",
                apart(i),
                i === playing ? "text-accent" : "text-faint",
              )}
            >
              {shown ? (trackPosition(t) ?? i + 1) : ""}
            </span>
          );
        })}
      </div>
    </div>
  );
}

/** The most tracks whose bars each carry their number; past it, some do. */
const DR_NUMBERS_ALL = 20;

/** Each track's place on its own disc, from 0 (one run for an album of one disc). */
const discPlaces = (tracks: readonly MediaNode[]): number[] =>
  discGroups([...tracks]).flatMap((g) => g.tracks.map((_, i) => i));

function TrackList({
  copy,
  drs,
  keys,
  playing,
  moves,
}: {
  copy: TrackOnCopy;
  drs: Record<string, number>;
  keys: readonly string[];
  playing: number;
  /** The album is what plays: a row moves to its track in the queue (lib/queueJump). */
  moves: boolean;
}): React.JSX.Element {
  // A ROW MOVES WITHIN WHAT PLAYS, never replacing the queue (0.18.0): on the playing album, to its
  // track's row in the queue, the window's by its own queue, a second screen's where the app lets
  // it steer (its Queue tab's verb); on another album, or a track the queue doesn't hold, a row is
  // only a row, Play album the way to start it
  const jumpOn = useTrackJump();
  const row = (t: MediaNode, i: number): React.JSX.Element => {
    // a title the album has more than once is asked for by which of them it is
    const twins = copy.tracks.filter((o) => nameKey(o.title) === nameKey(t.title));
    const go =
      moves && i !== playing ? jumpOn({ ...t, place: twins.indexOf(t), of: twins.length }) : null;
    return (
      <li key={t.id}>
        <button
          type="button"
          disabled={!go}
          onClick={() => go?.()}
          data-liner-track-row={i}
          data-playing={i === playing || undefined}
          // the playing row lit as the sung lyric line is: semibold on a band of the accent
          className={cx(
            "w-full flex items-baseline gap-3 rounded-md px-2 py-1.5 text-left enabled:hover:bg-veil2",
            i === playing ? "bg-accentdim text-accent font-semibold" : "text-ink",
          )}
        >
          <span className="w-5 shrink-0 text-right font-mono text-[11px] text-faint tabular-nums">
            {trackPosition(t) ?? i + 1}
          </span>
          <span className="flex-1 min-w-0 truncate text-[13px]">{t.title}</span>
          {drs[keys[i]] != null && (
            <span className="shrink-0 font-mono text-[10.5px] text-faint tabular-nums">
              DR{drs[keys[i]]}
            </span>
          )}
          <span className="w-10 shrink-0 text-right font-mono text-[11px] text-faint tabular-nums">
            {t.durationSecs != null ? fmtTime(t.durationSecs) : ""}
          </span>
        </button>
      </li>
    );
  };
  // one list for each disc, its rows still counted through the whole album
  let from = 0;
  const discs = discGroups(copy.tracks).map((g) => {
    const start = from;
    from += g.tracks.length;
    return { ...g, start };
  });
  return (
    <div className="flex flex-col" data-liner-tracks>
      {discs.map((g) => (
        <Fragment key={g.start}>
          {g.disc != null && (
            // as the Library heads them, over the first too
            <div
              className={cx(listHeading(g.start === 0 ? "none" : "disc"), "ml-1")}
              data-disc-divider
            >
              Disc {g.disc}
            </div>
          )}
          <ol className="flex flex-col">{g.tracks.map((t, i) => row(t, g.start + i))}</ol>
        </Fragment>
      ))}
    </div>
  );
}

/** The signal in one line: the lamp the transport bar shows, the file as it is on the server, what
 *  the streamer receives, and what it does to it (its tone controls and its volume). */
function SignalLine({ track }: { track: MediaNode }): React.JSX.Element | null {
  const playState = useStore((s) => s.playState);
  const zoneAudio = useStore((s) => s.zoneAudio);
  const zoneState = useStore((s) => s.zoneState);
  const md = playState?.metadata;
  if (!md) return null;
  const quality = signalQuality(playState);
  const f = track.format;
  const file = [
    f?.codec ?? md.codec ?? null,
    f?.bits ? `${f.bits}-bit` : null,
    f?.rate ? `${(f.rate / 1000).toFixed(f.rate % 1000 ? 1 : 0)} kHz` : null,
  ]
    .filter(Boolean)
    .join(" ");
  const got = md.sample_rate
    ? `Your streamer, ${(md.sample_rate / 1000).toFixed(md.sample_rate % 1000 ? 1 : 0)} kHz`
    : "Your streamer";
  const tilt = zoneAudio?.tilt_eq?.enabled && zoneAudio.tilt_eq.intensity !== 0;
  const eq = zoneAudio?.user_eq?.enabled === true;
  const tone = [
    tilt ? `tilt ${zoneAudio?.tilt_eq?.intensity}` : null,
    eq ? "EQ on" : null,
    zoneAudio?.balance ? `balance ${zoneAudio.balance}` : null,
  ].filter(Boolean);
  // the tone said only when it is known: a second screen is sent no tone state, and "Tone flat"
  // there spoke of an EQ it couldn't see
  const done = [
    zoneAudio ? (tone.length ? tone.join(", ") : "Tone flat") : null,
    zoneState?.volume_percent != null ? `volume ${zoneState.volume_percent}` : null,
  ]
    .filter(Boolean)
    .join(FACT_SEP);
  const box = "font-normal text-ink ring-1 ring-edge2 rounded-md px-2 py-[5px] bg-veil";
  return (
    <div
      className="flex flex-wrap items-center gap-x-2 gap-y-2 pt-1 font-mono text-[10.5px] leading-[1.3] uppercase tracking-[0.1em] text-dim"
      data-liner-signal={quality}
    >
      {/* the transport bar's own lamp: a click shows the whole chain and what each color means;
          its tip grows rightward from the lamp, which starts the line at the column's left edge
          (centered, "Signal: Lossless" ran past it and was cut) */}
      <span className="flex items-center">
        <SignalLamp tipClass="tip-top tip-start" className="-my-2 -ml-2" />
        <span>{SIGNAL_LABELS[quality]}</span>
      </span>
      {file && <b className={box}>{file}</b>}
      <span className="text-faint">→</span>
      <b className={box}>{got}</b>
      {done && (
        <>
          <span className="text-faint">→</span>
          <b className={box}>{done}</b>
        </>
      )}
    </div>
  );
}
