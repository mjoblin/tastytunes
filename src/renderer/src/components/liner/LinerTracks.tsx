import { useEffect, useMemo } from "react";
import {
  audioAnalysisKey,
  playKey,
  trackPosition,
  type MediaNode,
  type TrackOnCopy,
} from "@shared/model";
import { useStore } from "@/store";
import { cx, fmtAgo, fmtTime, SIGNAL_LABELS, signalQuality } from "@/lib/format";
import { SignalLamp } from "@/components/device/SignalLamp";
import { FACT_SEP } from "@/lib/mediaFacts";
import { useKnownDrs } from "@/lib/audioAnalysis";
import { usePlayStats } from "@/lib/playStats";
import { nameKey } from "@shared/keys";
import { useTrackJump } from "@/lib/useTrackJump";
import { drTone } from "@/components/media/Waveform";
import { usePlayingDr } from "@/components/media/waveformAnalysis";
import type { LinerSubject } from "./useLinerSubject";

/**
 * THE COPY'S TRACKS (0.18.0, Liner Notes step 2), the left leaf's lower half: its dynamic range
 * for each track as a row of bars (the database's bands' colors, the playing one marked), then the
 * track list, a row playing the album from there; the playing track's plays as a line with a mark
 * for each; and the signal in one line with one lamp, from the file to what the streamer does.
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
      {measuring && (
        <div
          className="text-[12px] text-faint motion-safe:animate-pulse"
          data-liner-measuring-album
        >
          {measuring.at > 0 && measuring.of > 0
            ? `Analyzing ${measuring.at} of ${measuring.of} tracks…`
            : "Analyzing the album…"}
        </div>
      )}
      <DrBars tracks={copy.tracks} keys={keys} drs={drs} playing={playing} />
      <TrackList
        copy={copy}
        drs={drs}
        keys={keys}
        playing={playing}
        moves={subject.playing === true}
      />
      {/* the track's own lines: none for an album held from its page */}
      {copy.at >= 0 && (
        <>
          <PlaysLine subject={subject} track={copy.tracks[copy.at]} />
          {/* the live signal, so only while the subject is what plays (the last played beside
              another source's signal would describe the wrong thing) */}
          {subject.playing && <SignalLine track={copy.tracks[copy.at]} />}
        </>
      )}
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
}: {
  tracks: readonly MediaNode[];
  keys: readonly string[];
  drs: Record<string, number>;
  playing: number;
}): React.JSX.Element | null {
  const known = keys.filter((k) => drs[k] != null).length;
  if (known === 0) return null;
  return (
    <div className="flex flex-col gap-1" data-liner-dr-bars>
      <div className="microlabel text-dim">Dynamic range</div>
      <div className="flex items-end gap-[3px] h-[46px] mt-2">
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
            className={cx("flex-1 min-w-0 rounded-full", i === playing && "bg-accent")}
            data-liner-dr-playing={i === playing || undefined}
          />
        ))}
      </div>
      {/* EACH BAR'S TRACK NUMBER UNDER IT (0.18.0), small, the playing one in the accent; past
          DR_NUMBERS_ALL tracks the first, every fifth, the last and the playing one, so the
          numbers never crowd; each disc counted from one, as the list counts them */}
      <div className="flex gap-[3px] mt-1" aria-hidden data-liner-dr-numbers>
        {tracks.map((t, i) => {
          const shown =
            tracks.length <= DR_NUMBERS_ALL ||
            i === 0 ||
            i === tracks.length - 1 ||
            i === playing ||
            (i + 1) % 5 === 0;
          return (
            <span
              key={t.id}
              className={cx(
                "flex-1 min-w-0 text-center font-mono text-[9.5px] leading-none tabular-nums",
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
  return (
    <ol className="flex flex-col" data-liner-tracks>
      {copy.tracks.map((t, i) => {
        // a title the album has more than once is asked for by which of them it is
        const twins = copy.tracks.filter((o) => nameKey(o.title) === nameKey(t.title));
        const go =
          moves && i !== playing
            ? jumpOn({ ...t, place: twins.indexOf(t), of: twins.length })
            : null;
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
      })}
    </ol>
  );
}

/** The playing track's plays: a sentence, and a line from its first play to now with a mark at
 *  each, read from the listening record as History reads it (its years, loaded once). */
function PlaysLine({
  subject,
  track,
}: {
  subject: LinerSubject;
  track: MediaNode;
}): React.JSX.Element | null {
  const stats = usePlayStats();
  const stat = stats.track(track);
  const years = useStore((s) => s.history.years);
  const loaded = useStore((s) => s.history.loaded);
  const loadYears = useStore((s) => s.loadHistoryYears);
  const loadYear = useStore((s) => s.loadHistoryYear);
  useEffect(() => {
    if (!stat) return;
    if (years == null) void loadYears();
    else for (const y of years.slice(-3)) void loadYear(y);
  }, [stat, years, loadYears, loadYear]);
  const key = playKey(track.title, track.artist ?? subject.artist, track.album ?? subject.album);
  const marks = useMemo(
    () =>
      Object.values(loaded)
        .flat()
        .filter((e) => e.kind === "play" && playKey(e.title, e.artist, e.album) === key)
        .map((e) => e.at)
        .sort((a, b) => a - b),
    [loaded, key],
  );
  if (!stat || stat.plays === 0) return null;
  const first = marks[0] ?? stat.lastAt;
  const now = Date.now();
  const span = Math.max(now - first, 1);
  const words = [
    `${track.title}: played ${stat.plays === 1 ? "once" : stat.plays === 2 ? "twice" : `${stat.plays} times`}`,
    stat.listens > 0 && stat.listens < stat.plays
      ? `${stat.listens} to the end`
      : stat.listens === stat.plays && stat.plays > 1
        ? "each to the end"
        : null,
    `last ${fmtAgo(stat.lastAt)}`,
  ]
    .filter(Boolean)
    .join(", ");
  return (
    <div className="flex flex-col gap-1" data-liner-plays={stat.plays}>
      <div className="text-[12.5px] text-dim">{words}.</div>
      {marks.length > 0 && (
        <div className="relative h-3 mt-1.5" aria-hidden>
          <div className="absolute inset-x-0 top-[5px] h-px bg-edge2" />
          {marks.map((at, i) => (
            <i
              key={`${at}-${i}`}
              className="absolute top-px w-[2px] h-[9px] rounded-[1px] bg-accent"
              style={{ left: `${Math.min(((at - first) / span) * 100, 99.5)}%` }}
            />
          ))}
        </div>
      )}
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
