import { useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  AudioLines,
  BookOpen,
  Check,
  Copy,
  Disc3,
  RotateCw,
  UserRound,
  X,
} from "lucide-react";
import type { MediaInfoTarget, MediaNode } from "@shared/model";
import { tt } from "@/api";
import { useStore } from "@/store";
import { deriveNowPlaying, cx } from "@/lib/format";
import { nowPlayingInfoTarget } from "@/lib/mediaInfo";
import { usePanelWidth } from "@/hooks/usePanelWidth";
import { PanelResizeHandle } from "@/components/controls/PanelResizeHandle";
import { Segmented } from "@/components/controls/Segmented";
import { HeaderChip } from "@/components/chrome/Chrome";
import { artistNotes } from "@shared/artistNotes";
import { OwnLinkChips, refreshArtistAbout, useArtistAbout } from "@/components/media/ArtistAbout";
import {
  notesQueryOf,
  playingNotesNames,
  usePlayFacts,
  useAlbumNotes,
  useTrackNotes,
} from "@/components/notes/useNotes";
import {
  AlbumNotesText,
  ArtistNotesText,
  hasLinks,
  NotesLinkChips,
  trackLinks,
  TrackNotesText,
} from "@/components/notes/NotesText";
import {
  InfoSections,
  Section,
  sourceRows,
  streamRows,
  trackFormatRows,
} from "@/components/media/InfoRows";
import { Waveform } from "@/components/media/Waveform";
import {
  usePlayingDr,
  usePlayingLoudness,
  usePlayingMeasured,
} from "@/components/media/waveformAnalysis";
import { audioAnalysisKey } from "@shared/model";
import { SIDE_PANEL } from "@/components/chrome/Overlay";

type Status = "loading" | "ready" | "none";
type Tab = "artist" | "album" | "track" | "stream";

/**
 * Context drawer on Now Playing — Artist | Album | Track | Stream tabs.
 * Artist: a MusicBrainz-matched artist with a Wikipedia summary. Album:
 * release-group facts (year, type, label, genre tags, release-level credits)
 * plus a Wikipedia summary when one is linked. Track: the song's Wikipedia summary when its
 * work links one, then who is actually ON the playing recording — performers, production,
 * writing — from recording-level
 * relationships (the album tab deliberately stays release-level; per-track is
 * the budget-safe place for this depth). Stream: device truth — what the
 * streamer reports about what is playing, plus the library's file facts for
 * local media; it shares its row builders with the Info modal (InfoRows) and
 * is why the drawer opens for EVERY source, radio and cast included. Same
 * shell as the lyrics drawer; the two drawers are mutually exclusive (the
 * store's setters enforce it). Each tab fetches only while active — the disk
 * cache makes revisits instant, and the Stream tab's lookup is local.
 */
export function ArtistPanel({ className }: { className?: string }): React.JSX.Element {
  const playingDr = usePlayingDr();
  const playingLoud = usePlayingLoudness();
  const playingMeasured = usePlayingMeasured();
  const playState = useStore((s) => s.playState);
  const nowPlaying = useStore((s) => s.nowPlaying);
  const setArtistOpen = useStore((s) => s.setArtistOpen);
  const setScreen = useStore((s) => s.setScreen);
  const contextTab = useStore((s) => s.contextTab);
  const setContextTab = useStore((s) => s.setContextTab);
  // The MB-backed tabs (Artist | Album | Track) exist only while the context
  // setting is on; the Stream tab is device truth and always offered — it is
  // why the drawer opens for radio and cast sources too.
  const mbEnabled = useStore((s) => s.settings.artistInfo);

  const meta = deriveNowPlaying(playState, nowPlaying);
  // the names the tabs ask by: the Liner Notes screen asks by the same rule (components/notes)
  const play = usePlayFacts();
  const { artist, album, title, duration, facts } = playingNotesNames(meta, play, mbEnabled);
  const trackable = Boolean(artist && title);
  const fallback: Tab = artist ? "artist" : "stream";
  const tab: Tab =
    (contextTab === "artist" && !artist) ||
    (contextTab === "album" && !album) ||
    (contextTab === "track" && !trackable)
      ? fallback
      : contextTab;
  const { width, dragging, snapped, handleProps } = usePanelWidth();

  const [streamTarget, setStreamTarget] = useState<MediaInfoTarget | null>(null);
  // a disc's twin in the library (lib/mediaInfo): its waveform and measures, never its file facts
  const [discTwin, setDiscTwin] = useState<MediaNode | null>(null);
  const [streamCopied, setStreamCopied] = useState(false);
  const [fetchNonce, setFetchNonce] = useState(0);
  // each tab asks only while open, through the notes' one asking home (components/notes/useNotes),
  // which the Liner Notes screen asks through too, so the two read the same saved answer
  const trackQuery = useMemo(
    () => notesQueryOf({ artist, title, album, duration, facts }),
    [artist, title, album, duration, facts],
  );
  const track = useTrackNotes(trackQuery, { active: tab === "track", refresh: fetchNonce });
  const albumNotes = useAlbumNotes(artist, album, {
    active: tab === "album",
    refresh: fetchNonce,
    ref: trackQuery ? { playing: trackQuery } : undefined,
  });
  // the artist's through their own home, which the artist's page reads (a refresh heard by both)
  const about = useArtistAbout(artist ?? "", tab === "artist" && !!artist);
  const artistInfo = about.info;
  const artistStatus: Status = !artist || about.status === "off" ? "none" : about.status;
  const albumInfo = albumNotes.info;
  const albumStatus = albumNotes.status;
  const trackInfo = track.info;
  const trackStatus = track.status;
  // WHICH RELEASE (0.18.0, Liner Notes step 1): whether the playing album is a copy in the
  // library, asked of main with nothing leaving the computer, so the Album tab can offer to choose
  // its release; each choice reads the Track tab again (the store's releaseNonce, in useTrackNotes)
  const setReleaseChooser = useStore((s) => s.setReleaseChooser);
  const releaseQuery = trackQuery;
  const [onCopy, setOnCopy] = useState(false);
  // The stream effect keys on the track identity, not the playState object —
  // play_state pushes every position tick and the tab must not re-derive per
  // second. The refs hand the effect the freshest push when it does run.
  const playStateRef = useRef(playState);
  playStateRef.current = playState;
  const nowPlayingRef = useRef(nowPlaying);
  nowPlayingRef.current = nowPlaying;
  const streamKey = `${meta.title ?? ""}|${meta.subtitle ?? ""}|${meta.album ?? ""}|${playState?.metadata?.station ?? ""}`;

  useEffect(() => {
    if (tab !== "album" || !releaseQuery) {
      setOnCopy(false);
      return;
    }
    let stale = false;
    void tt
      .albumRelease({ playing: releaseQuery })
      .then((s) => {
        if (!stale) setOnCopy(s != null);
      })
      .catch(() => {
        if (!stale) setOnCopy(false);
      });
    return () => {
      stale = true;
    };
  }, [tab, releaseQuery]);

  useEffect(() => {
    if (tab !== "stream") return;
    const built = nowPlayingInfoTarget(playStateRef.current, nowPlayingRef.current);
    if (!built) {
      setStreamTarget(null);
      return;
    }
    // Stream facts land at once; for local media the library node joins when
    // the (local, unmetered) content lookup answers — the modal's pattern.
    setStreamTarget(built.target);
    setDiscTwin(null);
    if (!built.localQuery) return;
    let stale = false;
    const disc = built.localQuery.durationSecs != null;
    void tt
      .mediaNodeInfo(built.localQuery, "show")
      .then((found) => {
        if (stale || !found) return;
        // a disc stays the disc: the library file is not what plays (its format and its server
        // are not the stream's), so only its waveform and measures are borrowed, and said so
        if (disc) {
          setDiscTwin(found.node);
          return;
        }
        setStreamTarget({
          ...found,
          stream: built.target.stream,
          node: { ...found.node, artUrl: found.node.artUrl ?? built.target.node.artUrl },
        });
      })
      .catch(() => {});
    return () => {
      stale = true;
    };
  }, [tab, streamKey, fetchNonce]);

  // past main's cache: the tab open asks again (the artist's home tells their page too)
  // the artist's held answer stays while it asks again: the button turns meanwhile
  const [refreshing, setRefreshing] = useState(false);
  const refresh = (): void => {
    if (tab === "artist" && artist) {
      setRefreshing(true);
      void refreshArtistAbout(artist).finally(() => setRefreshing(false));
    } else setFetchNonce((n) => n + 1);
  };

  const status: Status =
    tab === "artist"
      ? artistStatus
      : tab === "album"
        ? albumStatus
        : tab === "track"
          ? trackStatus
          : streamTarget
            ? "ready"
            : "none";
  const TabIcon =
    tab === "artist"
      ? UserRound
      : tab === "album"
        ? Disc3
        : tab === "track"
          ? AudioLines
          : Activity;
  // the links out of the tab open, under it in the footer (components/notes/NotesText, as the
  // Liner Notes screen has them)
  const links =
    tab === "track"
      ? trackLinks(trackStatus === "ready" ? trackInfo : null, { artist, title, duration })
      : tab === "album" && albumStatus === "ready"
        ? { wikipedia: albumInfo?.wikipediaUrl, musicbrainz: albumInfo?.musicbrainzUrl }
        : tab === "artist" && artistStatus === "ready"
          ? { wikipedia: artistInfo?.wikipediaUrl, musicbrainz: artistInfo?.musicbrainzUrl }
          : {};
  const ownLinks =
    tab === "artist" && artistInfo
      ? (({ website, bandcamp }) => !!(website || bandcamp))(artistNotes(artistInfo))
      : false;
  const footer =
    (status === "ready" && (hasLinks(links) || tab === "stream" || ownLinks)) ||
    (tab === "track" && status === "none" && links.search != null) ||
    (tab === "album" && onCopy);

  return (
    <aside data-side-panel style={{ width }} className={cx(SIDE_PANEL, className)}>
      <PanelResizeHandle dragging={dragging} snapped={snapped} handleProps={handleProps} />
      <div className="flex items-center justify-between px-6 pt-5 pb-3">
        <div className="microlabel text-ink/80 flex items-center gap-2">
          <TabIcon size={13} />
          {tab}
        </div>
        <div className="flex items-center gap-1">
          {/* the full screen of what this panel glances at (0.18.0, Liner Notes) */}
          <button
            onClick={() => {
              setArtistOpen(false);
              setScreen("liner-notes");
            }}
            aria-label="Open Liner Notes"
            data-tip="Open Liner Notes"
            data-open-liner-notes
            className="tip-bottom tip-end p-1.5 rounded-full text-dim hover:text-ink hover:bg-veil2 motion-safe:active:scale-90 transition-all"
          >
            <BookOpen size={13} />
          </button>
          <button
            onClick={refresh}
            disabled={status === "loading"}
            aria-label="Refresh details"
            data-tip="Refresh details"
            className="tip-bottom tip-end p-1.5 rounded-full text-dim hover:text-ink hover:bg-veil2 motion-safe:active:scale-90 transition-all disabled:opacity-40 disabled:pointer-events-none"
          >
            <RotateCw size={13} className={cx(refreshing && "motion-safe:animate-spin")} />
          </button>
          <button
            onClick={() => setArtistOpen(false)}
            aria-label="Close Liner notes"
            className="p-1.5 rounded-full text-dim hover:text-ink hover:bg-veil2 motion-safe:active:scale-90 transition-all"
          >
            <X size={15} />
          </button>
        </div>
      </div>

      {artist && (
        <div className="px-6 pb-3">
          <Segmented<Tab>
            className="w-fit"
            value={tab}
            onChange={setContextTab}
            options={[
              { value: "artist", label: "Artist" },
              ...(album ? [{ value: "album" as Tab, label: "Album" }] : []),
              ...(trackable ? [{ value: "track" as Tab, label: "Track" }] : []),
              { value: "stream", label: "Stream" },
            ]}
          />
        </div>
      )}

      <div className="flex-1 min-h-0 overflow-y-auto px-6 pb-4">
        {status === "loading" && (
          <div className="text-[13px] text-dim pt-2 motion-safe:animate-pulse">
            Retrieving {tab} details…
          </div>
        )}

        {status === "none" && (
          <div className="text-[13px] text-faint pt-2">
            {tab === "artist"
              ? artist
                ? `Nothing found for ${artist}.`
                : "Artist info needs track metadata, which this source doesn't provide."
              : tab === "album"
                ? album
                  ? `Nothing found for ${album}.`
                  : "Album info needs track metadata, which this source doesn't provide."
                : tab === "track"
                  ? title
                    ? `Nothing found for ${title}.`
                    : "Track info needs track metadata, which this source doesn't provide."
                  : "Nothing is playing."}
          </div>
        )}

        {tab === "artist" && artistStatus === "ready" && artistInfo && artist && (
          <div className="space-y-3 py-1" data-artist-tab>
            <ArtistNotesText
              info={artistInfo}
              name={artist}
              logo={{ height: 22, maxWidth: 240 }}
              head={
                <div className="font-display font-bold text-[19px] tracking-tight">
                  {artistInfo.name}
                </div>
              }
            />
          </div>
        )}

        {tab === "album" && albumStatus === "ready" && albumInfo && (
          <div className="space-y-3 py-1" data-album-tab>
            <AlbumNotesText
              info={albumInfo}
              artist={artist ?? null}
              head={
                <div className="font-display font-bold text-[19px] tracking-tight">
                  {albumInfo.title}
                </div>
              }
            />
          </div>
        )}

        {tab === "stream" && streamTarget && (
          <div className="space-y-5 py-1" data-stream-tab>
            {/* EXPERIMENT (0.7 exploration): the waveform, from the file's
                own bytes, for indexed local media only — FIRST, under the
                art: the tab's one picture leads, the facts follow (the
                placement rule, 2026-09-01: the waveform lives directly
                beneath the art wherever a track is studied). */}
            {streamTarget.node.serverUdn && streamTarget.node.id && (
              <Waveform
                serverUdn={streamTarget.node.serverUdn}
                objectId={streamTarget.node.id}
                contentKey={audioAnalysisKey(streamTarget.node)}
              />
            )}
            {discTwin?.serverUdn && discTwin.id && (
              <div data-disc-twin>
                <Waveform
                  serverUdn={discTwin.serverUdn}
                  objectId={discTwin.id}
                  contentKey={audioAnalysisKey(discTwin)}
                />
                <div className="mt-1.5 text-[11.5px] text-faint">
                  Measured from the same track in your library.
                </div>
              </div>
            )}
            <InfoSections>
              <Section
                title="Stream"
                rows={streamTarget.stream ? streamRows(streamTarget.stream) : []}
              />
              <Section
                title="Format"
                rows={trackFormatRows(streamTarget.node, playingDr, playingLoud, playingMeasured)}
              />
              <Section
                title="Source"
                rows={sourceRows(
                  streamTarget.node,
                  streamTarget.serverName ?? null,
                  streamTarget.serverProfile,
                )}
              />
            </InfoSections>
          </div>
        )}

        {tab === "track" && trackStatus === "ready" && trackInfo && (
          <div className="space-y-3 py-1" data-track-tab>
            <TrackNotesText
              info={trackInfo}
              album={album ?? null}
              head={
                <div className="font-display font-bold text-[19px] tracking-tight">
                  {trackInfo.title}
                </div>
              }
            />
          </div>
        )}
      </div>

      {footer && (
        <div className="px-6 py-3 border-t border-edge flex flex-wrap items-center gap-x-4 gap-y-2">
          {tab === "stream" && streamTarget && (
            <HeaderChip
              onClick={() => {
                void navigator.clipboard
                  .writeText(
                    JSON.stringify(
                      { node: streamTarget.node, stream: streamTarget.stream },
                      null,
                      2,
                    ),
                  )
                  .then(() => {
                    setStreamCopied(true);
                    setTimeout(() => setStreamCopied(false), 1500);
                  });
              }}
              className="microlabel flex items-center gap-1.5 px-2.5 py-1.5 motion-safe:active:scale-90"
            >
              {streamCopied ? <Check size={10} /> : <Copy size={10} />}
              {streamCopied ? "copied" : "copy as json"}
            </HeaderChip>
          )}
          <NotesLinkChips links={links}>
            {tab === "artist" && artistInfo && <OwnLinkChips info={artistInfo} />}
            {tab === "album" && onCopy && releaseQuery && (
              <HeaderChip
                onClick={() => setReleaseChooser({ playing: releaseQuery })}
                className="microlabel flex items-center gap-1.5 px-2.5 py-1.5 motion-safe:active:scale-90"
                data-release-chip
              >
                wrong album?
              </HeaderChip>
            )}
          </NotesLinkChips>
        </div>
      )}
    </aside>
  );
}
