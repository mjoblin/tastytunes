import { Disc3, Heart, MoreHorizontal, Play } from "lucide-react";
import { albumFormatChips, FACT_SEP } from "@/lib/mediaFacts";
import { cx, fmtAgo } from "@/lib/format";
import { useStore } from "@/store";
import { artSrc, artKeyOf } from "@/lib/artSrc";
import type { MediaNode } from "@shared/model";
import { HeaderArt } from "@/components/library/HeaderArt";
import { HEADER_ART_PX, useHeaderArtSize } from "@/hooks/useHeaderArtSize";
import { NameLink } from "@/components/media/NameLine";
import { DrChip, LufsChip } from "@/components/media/Waveform";
import { VerbPill, verbPillButton } from "@/components/chrome/VerbPill";
import { Segmented } from "@/components/controls/Segmented";
import { LinerNotesButton } from "@/components/liner/LinerNotesButton";
import type { useLibraryFavorites } from "@/components/library/useLibraryFavorites";
import type { useLibraryMenus } from "@/components/library/useLibraryMenus";

// The Library's ALBUM HEADER and the box set's volume pills, lifted out of
// LibraryScreen's render (2026-09-13, the fifth lift's second part): the art,
// the title and artist link, the facts line with last played and the queue,
// the format chips with the DR and loudness (or the sweep's pulse), the
// composer credit, the Play, heart and ⋯ verbs, and the pills that switch a
// set's volumes. The screen derives every fact and hands it in; the header
// only shows.

type Fav = ReturnType<typeof useLibraryFavorites>;
type Men = ReturnType<typeof useLibraryMenus>;
type Store = ReturnType<typeof useStore.getState>;

export function AlbumHeader(
  p: Pick<Fav, "nodeFavorited" | "heartNode"> &
    Pick<Men, "openMenu"> & {
      albumNode: MediaNode;
      /** The album's server: a browsed node's own, else the one being browsed. */
      albumUdn: string | null;
      albumArt: string | null;
      albumArtist: string | null;
      albumFacts: string | null;
      albumLastPlayed: number | null;
      jumpToHistory: Store["jumpToHistory"];
      albumInQueue: boolean;
      allTracks: MediaNode[];
      albumDrShown: number | null;
      albumLufsShown: number | null;
      albumSweeping: boolean;
      /** How far the album's analysis has got (useAlbumAnalyzing), while albumSweeping. */
      albumAnalyzing: { at: number; of: number } | null;
      albumComposerLine: string | null;
      playContainer(node: MediaNode, el: HTMLElement | null): Promise<void>;
      goToArtistFromLens(node: MediaNode): void;
      /** The browsed album's volume siblings, by volume; null outside a set. */
      setSiblings: MediaNode[] | null;
      volumeMarker(title: string): string;
      openVolume(a: MediaNode): void;
    },
): React.JSX.Element {
  const {
    albumNode,
    albumUdn,
    albumArt,
    albumArtist,
    albumFacts,
    albumLastPlayed,
    jumpToHistory,
    albumInQueue,
    allTracks,
    albumDrShown,
    albumLufsShown,
    albumSweeping,
    albumAnalyzing,
    albumComposerLine,
    playContainer,
    nodeFavorited,
    heartNode,
    openMenu,
    goToArtistFromLens,
    setSiblings,
    volumeMarker,
    openVolume,
  } = p;
  const art = useHeaderArtSize("Resize Album Art");
  return (
    <>
      <div className="flex items-start gap-6 pb-6 pt-2" data-album-header ref={art.attachRow}>
        {/* keyed by the album's content like its card, so the thumb the card's fetch made
            is the one drawn here (a click used to fetch the origin again and show blank
            while it did, 2026-09-14); the well is positioned for the pending line, and
            takes the cards' veil rather than the row thumbs' raised ground so the album's
            well matches the card it was clicked from, its ring stepping up to the stronger
            edge from the first pending frame (a quick rise, not the line's 300 ms wait, which
            left a moment with no border; the ring is a shadow, so the size never moves) and
            settling back slowly when the picture lands; a cached picture lands before the
            rise shows; its size is dragged from the corner, one size with
            the artist header's (HeaderArt, 0.11.0) */}
        <HeaderArt
          art={art}
          label="Resize the album art"
          src={artSrc(albumArt, HEADER_ART_PX, artKeyOf(albumNode))}
          sharp={
            art.settled > HEADER_ART_PX ? artSrc(albumArt, art.settled, artKeyOf(albumNode)) : null
          }
          fallbackArt={{ artist: albumArtist, album: albumNode.title }}
          fallback={(px) => <Disc3 size={px} strokeWidth={1} className="text-faint" />}
        />
        {/* the text column is at least the art's height with the verb row
                pinned to its bottom: a header without a composer line is
                exactly the art's height on every album (the track list starts
                at one place), the verbs sit on the art's bottom edge, and only
                a composer line or a wrapped title grows the header (measured:
                153px of 160 without, ~180 with). A picture dragged
                larger leaves the column as it is, the verbs following the words rather than
                pinned to a bottom edge far below them (0.11.0). */}
        <div className="min-w-0 pt-1 flex min-h-[160px] flex-col gap-1.5">
          {/* title + artist are one thought — set tight */}
          <div className="space-y-0.5">
            <div className="font-display font-bold text-[24px] tracking-tight leading-tight">
              {albumNode.title}
            </div>
            {albumArtist &&
              (albumNode.artist ? (
                <NameLink
                  kind="artist"
                  name={albumNode.artist}
                  onGo={() => goToArtistFromLens(albumNode)}
                  data-album-artist-link
                  className="block max-w-full text-left text-[14px] text-dim truncate hover:text-ink hover:underline underline-offset-2"
                >
                  {albumArtist}
                </NameLink>
              ) : (
                <div data-album-artist className="text-[14px] text-dim truncate">
                  {albumArtist}
                </div>
              ))}
          </div>
          {/* facts + composers are one thought too, set tight (the
                  composer line is only there when every track agrees) */}
          <div className="space-y-0.5">
            {(albumFacts || albumLastPlayed != null || albumInQueue) && (
              <div className="text-[12.5px] text-faint" data-album-facts>
                {albumFacts}
                {albumLastPlayed != null && (
                  <>
                    {albumFacts && FACT_SEP}
                    <button
                      data-album-last-played
                      data-tip="Show in History"
                      onClick={() => jumpToHistory(albumLastPlayed)}
                      className="tip-bottom hover:text-ink hover:underline underline-offset-2 transition-colors"
                    >
                      {`last played ${fmtAgo(albumLastPlayed)}`}
                    </button>
                  </>
                )}
                {albumInQueue && (
                  <>
                    {(albumFacts || albumLastPlayed != null) && FACT_SEP}
                    in the queue
                  </>
                )}
              </div>
            )}
            {/* the format TOKENS as chips, the DR chip (or the sweep's
                    pulse in its place) closing the row — two registers, one
                    home (lib/mediaFacts) */}
            {(allTracks.length > 0 || albumDrShown != null || albumSweeping) && (
              <div className="flex flex-wrap items-center gap-1.5 pt-1" data-album-chips>
                {albumFormatChips(allTracks).map((b) => (
                  <span key={b} className="badge">
                    {b}
                  </span>
                ))}
                {albumSweeping ? (
                  // bare text beside padded badges: 6px of its own air on
                  // the left matches a badge's inset, so the word sits as
                  // far from the last chip as chip text sits from chip text
                  <span
                    className="ml-1.5 text-[11.5px] text-faint motion-safe:animate-pulse"
                    data-album-analyzing
                  >
                    analyzing
                    {albumAnalyzing != null &&
                      albumAnalyzing.at > 0 &&
                      albumAnalyzing.of > 0 &&
                      ` ${albumAnalyzing.at}/${albumAnalyzing.of}`}
                    …
                  </span>
                ) : (
                  <>
                    {albumDrShown != null && <DrChip dr={albumDrShown} of="album" />}
                    {albumLufsShown != null && <LufsChip lufs={albumLufsShown} />}
                  </>
                )}
              </div>
            )}
            {/* the credit gets 8px of air above (6px here + the group's
                    2px rhythm) so it reads as its own thought */}
            {albumComposerLine && (
              <div className="text-[12.5px] text-faint pt-1.5" data-album-composers>
                {albumComposerLine}
              </div>
            )}
          </div>
          <div className="flex items-center gap-2 pt-2 mt-auto" data-album-verbs>
            <button
              data-tip="Replaces the queue"
              // no queue-ack flash on the album screen: the whole-header
              // pulse read as a glitch and even the art square was ruled
              // extra — the button's own press state and
              // the playing row lighting up are feedback enough here
              onClick={() => void playContainer(albumNode, null)}
              className="tip-bottom flex items-center gap-2 px-4 py-2 rounded-full bg-accent text-bg text-[13px] font-medium motion-safe:active:scale-95 transition-all"
            >
              <Play size={14} fill="currentColor" /> Play
            </button>
            {/* the verbs beside Play as one pill, as Liner Notes' album row has them
                (components/chrome/VerbPill) */}
            <VerbPill data-album-verb-pill>
              <button
                data-tip={nodeFavorited(albumNode) ? "Remove from favorites" : "Add to favorites"}
                aria-label={nodeFavorited(albumNode) ? "Remove from favorites" : "Add to favorites"}
                data-album-heart={nodeFavorited(albumNode) ? "on" : "off"}
                aria-pressed={nodeFavorited(albumNode)}
                onClick={() => heartNode(albumNode)}
                className={cx(verbPillButton("md", nodeFavorited(albumNode)), "tip-bottom")}
              >
                <Heart size={16} fill={nodeFavorited(albumNode) ? "currentColor" : "none"} />
              </button>
              <LinerNotesButton
                hold={{ album: albumUdn ? { ...albumNode, serverUdn: albumUdn } : albumNode }}
                size={16}
                pill="md"
              />
              <button
                aria-label="More actions"
                data-tip="More actions"
                onClick={(e) => openMenu(albumNode, e)}
                className={cx(verbPillButton("md"), "tip-bottom")}
              >
                <MoreHorizontal size={16} />
              </button>
            </VerbPill>
          </div>
        </div>
      </div>
      {/* a box set's volumes as the app's own picker — one pill per volume,
            the open one lit, on its own row above the tracks they switch (the
            app's Segmented-above-its-listing idiom; moved out of the header
            column, which is sized to sit beside the art). The old faint ‹ › facts line went
            unnoticed as
            navigation. */}
      {setSiblings && (
        <div className="-mt-1.5 pb-5 flex" data-album-set>
          {/* px-4 pills: a volume row is a few short labels with room to
                spare, so they wear looser padding than the dense partition
                controls */}
          <Segmented<string>
            className="[&>button]:px-4"
            value={albumNode.id}
            options={setSiblings.map((a) => ({
              value: a.id,
              label: volumeMarker(a.title),
            }))}
            onChange={(id) => {
              const next = setSiblings.find((a) => a.id === id);
              if (next) openVolume(next);
            }}
          />
        </div>
      )}
    </>
  );
}

/** The trail's Play: an album's once its header has scrolled away, a folder's all the while. */
export function TrailPlay({ onClick }: { onClick(): void }): React.JSX.Element {
  return (
    <button
      data-trail-play
      data-tip="Replaces the queue"
      onClick={onClick}
      className="tip-bottom flex h-6 items-center gap-1.5 rounded-full bg-accent px-2.5 text-[12px] font-medium text-bg transition-all motion-safe:active:scale-95"
    >
      <Play size={11} fill="currentColor" /> Play
    </button>
  );
}

/**
 * THE COMPACT BAR (0.13.0 round 5): once the header's verbs have scrolled away on a long album,
 * the trail tightens instead of a bar arriving: the header's Play, heart and menu join the trail's
 * right end (AlbumCompactVerbs), the same verbs with the same handlers, so the album keeps its Play
 * in reach and the album's crumb names it. (Its cover beside the crumb went in 0.16.0: at 18px it
 * barely read, and its arrival pushed the album's name aside.) Pinning the header was ruled out:
 * at the smallest window (800x520) it left about 150px for tracks. LibraryScreen decides when (the
 * verbs' row out of view above the scroller's faded top).
 */
export function AlbumCompactVerbs(
  p: Pick<Fav, "nodeFavorited" | "heartNode"> &
    Pick<Men, "openMenu"> & {
      albumNode: MediaNode;
      playContainer(node: MediaNode, el: HTMLElement | null): Promise<void>;
    },
): React.JSX.Element {
  const { albumNode, nodeFavorited, heartNode, openMenu, playContainer } = p;
  const hearted = nodeFavorited(albumNode);
  return (
    <div data-album-compact className="compact-in flex shrink-0 items-center gap-1.5">
      <TrailPlay onClick={() => void playContainer(albumNode, null)} />
      <button
        data-tip={hearted ? "Remove from favorites" : "Add to favorites"}
        aria-label={hearted ? "Remove from favorites" : "Add to favorites"}
        data-album-compact-heart={hearted ? "on" : "off"}
        aria-pressed={hearted}
        onClick={() => heartNode(albumNode)}
        className={cx(
          "tip-bottom grid h-6 w-6 place-items-center rounded-full transition-all motion-safe:active:scale-90",
          hearted ? "text-accent hover:text-ink" : "text-dim hover:bg-veil hover:text-ink",
        )}
      >
        <Heart size={14} fill={hearted ? "currentColor" : "none"} />
      </button>
      <button
        aria-label="More actions"
        data-album-compact-menu
        onClick={(e) => openMenu(albumNode, e)}
        className="grid h-6 w-6 place-items-center rounded-full text-dim transition-colors hover:bg-veil hover:text-ink"
      >
        <MoreHorizontal size={14} />
      </button>
    </div>
  );
}
