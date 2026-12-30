import { useEffect, useState } from "react";
import { X } from "lucide-react";
import type {
  DisplayFavoriteRow,
  DisplayPlaylistRow,
  DisplayPresetRow,
} from "@shared/displayControl";
import { NOT_IN_LIBRARY, type RadioStation } from "@shared/model";
import { playingStationName } from "@shared/smoip";
import { nameKey } from "@shared/keys";
import { useStore } from "@/store";
import { fmtDuration } from "@/lib/format";
import { stationLines } from "@/lib/radio";
import { KeptFact } from "@/components/media/KeptFact";
import { MediaRow } from "@/components/media/MediaRow";
import { useTapWait } from "@/hooks/useTapWait";
import { playFavorite, playPlaylist, playStation, steer, wasDone } from "./control";
import { markStillStands, presetAnswered } from "./presetWait";
import { saidPress } from "./pagePress";

/**
 * WHAT A SECOND SCREEN PLAYS WITH A TAP (0.20.0, from the list and Radio, for Search too): a preset, a
 * favorite, a playlist, a station, each with the tap's wait (hooks/useTapWait) and its row, one home
 * for the list's tabs (display/PageList), Radio (display/PageRadio) and Search (display/PageSearch).
 */

/** A preset's tap: recalled at once, tuning until it lights or the app finds it loaded nothing, a
 *  mark that stood at the tap not counted until the row is seen without it (display/presetWait); the
 *  spinner ends on an answer that isn't "done" (it spun its whole wait for a tap refused or never
 *  heard), and a busy answer is asked once more. */
export function usePresetTap(rows: readonly DisplayPresetRow[]): {
  tuning: number | null;
  play(id: number): void;
} {
  const [markStood, setMarkStood] = useState<number | null>(null);
  const rowOf = (id: number): DisplayPresetRow | undefined => rows.find((p) => p.id === id);
  const { tapped: tuning, tap } = useTapWait<number>((id) =>
    presetAnswered(rowOf(id), markStood === id),
  );
  useEffect(() => {
    if (markStood == null) return;
    if (
      !markStillStands(
        true,
        rows.find((p) => p.id === markStood),
      )
    )
      setMarkStood(null);
  }, [markStood, rows]);
  const play = (id: number): void => {
    setMarkStood(rowOf(id)?.dead ? id : null);
    void tap(id, async () => wasDone(await saidPress(() => steer("playPreset", id))));
  };
  return { tuning, play };
}

/** A preset's row, as the menu bar panel draws it: its slot's number, lit while it plays. */
export function PresetLine({
  row: p,
  tuning,
  onPlay,
}: {
  row: DisplayPresetRow;
  tuning: boolean;
  onPlay(id: number): void;
}): React.JSX.Element {
  return (
    <MediaRow
      touch
      attrs={{ "data-page-preset-row": String(p.id) }}
      slot={p.id}
      title={p.name}
      subtitle={p.dead && !tuning ? "Nothing played" : undefined}
      kind="preset"
      artUrl={p.art}
      artKey={p.artKey}
      playing={p.lit}
      tuning={tuning && !p.lit}
      onClick={() => onPlay(p.id)}
    />
  );
}

/** A favorite's tap: played as the window does (main/app/display playFavoriteHere), tuning until it
 *  plays. */
export function useFavoriteTap(rows: readonly DisplayFavoriteRow[]): {
  tuning: string | null;
  play(key: string): void;
} {
  const { tapped: tuning, tap } = useTapWait<string>(
    (key) => rows.find((f) => f.key === key)?.playing === true,
  );
  const play = (key: string): void => {
    void tap(key, async () => wasDone(await saidPress(() => playFavorite(key))));
  };
  return { tuning, play };
}

/** A favorite's row: a station by its icon, an album by its cover and artist, a track by its cover,
 *  artist and album. */
export function FavoriteLine({
  row: f,
  tuning,
  onPlay,
}: {
  row: DisplayFavoriteRow;
  tuning: boolean;
  onPlay(key: string): void;
}): React.JSX.Element {
  return (
    <MediaRow
      touch
      attrs={{ "data-page-favorite-row": f.kind }}
      title={f.title}
      subtitle={
        f.outside ? <KeptFact fact={NOT_IN_LIBRARY}>{f.detail}</KeptFact> : (f.detail ?? undefined)
      }
      kind={f.kind}
      artUrl={f.art}
      artKey={f.artKey}
      playing={f.playing}
      tuning={tuning && !f.playing}
      dimmed={f.rests}
      onClick={() => onPlay(f.key)}
    />
  );
}

/** A playlist's tap: the window's Play, which replaces the queue a track at a time, one at a time
 *  (two at once would fight for the queue; main refuses a second). The tap's own answer comes sooner
 *  than the line's first word of loading: it has landed once any playlist is loading. */
export function usePlaylistTap(rows: readonly DisplayPlaylistRow[]): {
  loadingId: string | null;
  play(id: string): void;
  stop(): void;
} {
  const running = rows.find((r) => r.loading != null)?.id ?? null;
  const { tapped: asked, tap } = useTapWait<string>(() => running != null);
  return {
    loadingId: running ?? asked,
    play: (id) => void tap(id, async () => wasDone(await saidPress(() => playPlaylist(id)))),
    stop: () => void saidPress(() => steer("stopPlaylist")),
  };
}

/** What a playlist says under its name: its tracks, or how far it is on its way into the queue. */
export const playlistLine = (p: DisplayPlaylistRow, loadingId: string | null): string =>
  p.loading
    ? `Loading ${p.loading.done} of ${p.loading.total}…`
    : loadingId === p.id
      ? "Loading…"
      : `${p.tracks} ${p.tracks === 1 ? "track" : "tracks"}`;

/** A playlist that can't be played now: an empty one, as the window's Play is off for one, and the
 *  rest while one loads. */
export const playlistRests = (p: DisplayPlaylistRow, loadingId: string | null): boolean =>
  p.tracks === 0 || (loadingId != null && loadingId !== p.id);

/** A playlist's row: the track count and the running time, the first picture; Stop loading on it
 *  while it loads, as the menu bar panel has it (a wrong tap on a long playlist has its remedy here,
 *  what is already queued staying), the others dimmed until it is done. */
export function PlaylistLine({
  row: p,
  loadingId,
  onPlay,
  onStop,
}: {
  row: DisplayPlaylistRow;
  loadingId: string | null;
  onPlay(id: string): void;
  onStop(): void;
}): React.JSX.Element {
  return (
    <MediaRow
      touch
      attrs={{ "data-page-playlist-row": p.id }}
      title={p.name}
      subtitle={playlistLine(p, loadingId)}
      meta={p.secs != null ? fmtDuration(p.secs) : undefined}
      kind="album"
      artUrl={p.art}
      artKey={p.artKey}
      tuning={loadingId === p.id}
      dimmed={playlistRests(p, loadingId)}
      actions={
        p.loading ? (
          <button
            type="button"
            data-page-playlist-stop
            aria-label="Stop loading"
            onClick={(e) => {
              e.stopPropagation();
              onStop();
            }}
            className="grid h-11 w-11 place-items-center rounded-lg text-dim motion-safe:active:scale-90 [-webkit-tap-highlight-color:transparent]"
          >
            <X size={20} />
          </button>
        ) : undefined
      }
      onClick={loadingId == null && p.tracks > 0 ? () => onPlay(p.id) : undefined}
    />
  );
}

/** How long a refused station's line stands. */
const REFUSED_MS = 4_000;

/** A station's tap: tuned in as the window's Radio does, tuning until it plays, given up after the
 *  window's own wait if the stream never lands. A station the app refused (one a directory answer
 *  never named this run, after a relaunch, or the streamer gone) says so for a moment, rather than
 *  its spinner simply stopping. */
export function useStationTap(): {
  /** The playing station's name, as names are compared. */
  playing: string | null;
  tuning: string | null;
  refused: boolean;
  play(st: RadioStation): void;
} {
  const playing = useStore((s) => playingStationName(s.playState));
  const { tapped, tap } = useTapWait<{ id: string; name: string }>(
    (t) => playing === nameKey(t.name),
  );
  const [refused, setRefused] = useState(false);
  useEffect(() => {
    if (!refused) return;
    const t = setTimeout(() => setRefused(false), REFUSED_MS);
    return () => clearTimeout(t);
  }, [refused]);
  const play = (st: RadioStation): void => {
    setRefused(false);
    const send = async (): Promise<boolean> => wasDone(await playStation(st.uuid));
    void tap({ id: st.uuid, name: st.name }, send).then((done) => {
      if (!done) setRefused(true);
    });
  };
  return { playing, tuning: tapped?.id ?? null, refused, play };
}

/** What a refused station says, over the stations. */
export const STATION_REFUSED = "TastyTunes couldn't start that station.";

/** A station's row: its place and its tags, and its quality. */
export function StationLine({
  station: st,
  tap,
}: {
  station: RadioStation;
  tap: Pick<ReturnType<typeof useStationTap>, "playing" | "tuning" | "play">;
}): React.JSX.Element {
  const { subtitle, quality } = stationLines(st);
  const on = tap.playing != null && nameKey(st.name) === tap.playing;
  return (
    <MediaRow
      touch
      attrs={{ "data-page-radio-row": st.name }}
      title={st.name}
      subtitle={subtitle || undefined}
      artUrl={st.favicon}
      kind="station"
      playing={on}
      tuning={!on && tap.tuning === st.uuid}
      onClick={() => tap.play(st)}
      meta={
        quality ? (
          <span className="font-mono text-[11px] uppercase text-faint">{quality}</span>
        ) : undefined
      }
    />
  );
}
