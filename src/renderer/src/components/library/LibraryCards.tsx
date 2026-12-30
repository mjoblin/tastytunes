import { useRef } from "react";
import { Disc3, Folder, Heart, MoreHorizontal, Play, UserRound } from "lucide-react";
import { performerLine, trackPosition, type MediaNode } from "@shared/model";
import { cx } from "@/lib/format";
import { isAlbumClass, isArtistClass, isMutedArt } from "@/lib/media";
import { FACT_SEP } from "@/lib/mediaFacts";
import { useArtistPicture } from "@/lib/artistPictures";
import { RowAction } from "@/components/media/RowAction";
import { RowHeart } from "@/components/media/RowHeart";
import { ArtImage } from "@/components/media/ArtImage";
import { MediaArt } from "@/components/media/MediaArt";
import { cardChip } from "@/components/chrome/Chrome";
import { DrBadge, DrPending, fmtLufs } from "@/components/media/Waveform";
import { drTone } from "@/lib/drTone";
import { SignalDot } from "@/components/device/SignalLamp";
import type { CardDetails } from "@/components/library/useCardDetails";
import { DURATION_WIDE, DurationCell } from "@/components/media/DurationCell";
import { Eqbars } from "@/components/media/Eqbars";
import { NameLine, NameLink } from "@/components/media/NameLine";
import { artKeyOf, artSrc } from "@/lib/artSrc";
import { useInListKeys, type ListItemAttrs } from "@/hooks/useListKeys";
import { CARD_HELD, CARD_HOVER, CARD_TRANSITION } from "@/lib/cardHover";

// The Library's four listing renderers — cards and rows for containers and
// tracks. Pure presentation: every action arrives as a callback.

/**
 * Art-corner heart (top-right — the preset-card speaker-chip idiom):
 * hover-revealed control normally, but a set heart stays visible in the accent —
 * presence + color IS the indicator. A DIRECT child of the (scaling) card,
 * not of the art tile: it still zooms with the hover animation, but its
 * tooltip escapes the art's overflow-hidden clip (tip grows inward via
 * tip-end so it never pokes past the scrollport either).
 */
function HeartChip({
  favorited,
  held,
  onHeart,
}: {
  favorited: boolean;
  /** The card's menu is open — match the other chips' held visibility. */
  held: boolean;
  onHeart(): void;
}): React.JSX.Element {
  // a real button, named, out of the Tab order (0.14.0, as the card's Play and More: ArtActions)
  return (
    <button
      type="button"
      tabIndex={-1}
      aria-label={favorited ? "Remove from favorites" : "Add to favorites"}
      aria-pressed={favorited}
      data-tip={favorited ? "Remove from favorites" : "Add to favorites"}
      data-card-heart={favorited ? "on" : "off"}
      onClick={(e) => {
        e.stopPropagation();
        onHeart();
      }}
      className={cx(
        // 14px = the card's p-2 plus the chips' 6px inset from the art corner
        "tip-bottom tip-end absolute top-3.5 right-3.5 z-10 transition-all motion-safe:active:scale-90 cursor-pointer",
        cardChip(),
        favorited
          ? "text-accent opacity-100"
          : cx(
              "text-dim hover:text-ink",
              held ? "opacity-100" : "opacity-0 group-hover:opacity-100 group-kbd:opacity-100",
            ),
      )}
    >
      <Heart size={14} fill={favorited ? "currentColor" : "none"} />
    </button>
  );
}

export function ContainerCard({
  node,
  playing,
  menuOpen,
  folderMenu = false,
  selected = false,
  favorited,
  badge,
  badgeTip,
  note,
  subtitle: line,
  details,
  analyzing,
  onHeart,
  onEnter,
  onPlay,
  borrowsCover,
  onMenu,
  onNavDrag,
  item,
}: {
  node: MediaNode;
  /** In a keyed list (hooks/useListKeys, 0.14.0): the item's id and index for the list. */
  item?: ListItemAttrs;
  /** The playing track belongs to this album (and the queue source is live). */
  playing: boolean;
  /** This card's ⋯ menu or preset picker is open — hold the hover treatment. */
  menuOpen: boolean;
  /** Part of a multi-selection (album multi-select, 0.8.0): the tracks' own
   *  raised veil and edge ring, so a picked card reads as picked, not playing. */
  selected?: boolean;
  /** With onHeart: the art-corner heart chip (albums only make sense). */
  favorited?: boolean;
  /** Provenance chip on the subtitle line (lens grids pooling several servers). */
  badge?: string;
  /** What the chip means (CardBadge). */
  badgeTip?: string;
  /** A quiet fact this surface knows about the album, under its names — how far
   *  a listen got, when it last played (History's Rediscover). Inside the card
   *  so it lifts with it; a line outside is covered by the hover glow. "" keeps its room, for a
   *  card with none among cards that have one. */
  note?: string;
  /** The line under the name in place of the artist and year: an artist's card in the Artists
   *  lens says what the row says ("12 albums"; 0.13.0 round 12). */
  subtitle?: string;
  /** An album's format line under its names (useCardDetails), absent where the surface has none
   *  or View options turns it off. */
  details?: CardDetails;
  /** The album is being analyzed (useAlbumAnalyzing): with no DR yet, the format line holds its place. */
  analyzing?: { at: number; of: number } | null;
  onHeart?(): void;
  /** The body click, with its event: a caller with a selection model reads the
   *  chord (⌘/ctrl, shift) and decides whether this click opens or picks. */
  onEnter(e: React.MouseEvent): void;
  /** Without them the card only opens: a new release the library doesn't have has nothing to play
   *  and no verbs (0.19.0). */
  onPlay?(el: HTMLElement | null): void;
  /** A card with nothing to play takes no other copy's cover (a new release the library doesn't
   *  have), but for a favorite, whose own picture can be away with its server. */
  borrowsCover?: boolean;
  onMenu?(e: React.MouseEvent): void;
  /** A plain folder takes a ⋯ too while its server is browsed (0.13.0): its one verb, Use as
   *  Recently added (useLibraryMenus). Elsewhere a folder stays menu-less. */
  folderMenu?: boolean;
  /** Albums drag to the nav rail (2026-09-02): a press on the card BODY arms
   *  the shared drag; the corner chips (play bloom, heart, ⋯) never do. */
  onNavDrag?(e: React.PointerEvent): void;
}): React.JSX.Element {
  const ref = useRef<HTMLDivElement | null>(null);
  // Queue/preset verbs only make sense on albums — plain folders (USB
  // volumes, Asset's virtual views) get no chips and no menu, but for the ⋯
  // their server's browse gives them (folderMenu, 0.13.0: Use as Recently
  // added). ARTIST containers carry the ⋯ (their menu holds only the
  // search-everywhere pivot — see ItemMenu) but never the play chip.
  const album = isAlbumClass(node.upnpClass);
  const artist = isArtistClass(node.upnpClass);
  const menuable = onMenu != null && (album || artist || folderMenu);
  const muted = isMutedArt(node);
  const subtitle = line ?? [node.artist, node.year].filter(Boolean).join(FACT_SEP);
  // an artist takes main's picture (a real server one, a known photo, an album cover)
  const artistPic = useArtistPicture(artist ? node.title : null);
  const inList = useInListKeys();
  return (
    // Preset-card idiom: inset tile, hover grow + lift + glow; the highlight
    // wraps the gray tile so it stays legible over gold/orange covers.
    <div
      ref={ref}
      {...item}
      onContextMenu={menuable ? onMenu : undefined}
      data-library-card
      data-selected={selected || undefined}
      className={cx(
        "group relative text-left rounded-2xl p-2 pb-2.5",
        CARD_TRANSITION,
        CARD_HOVER,
        playing
          ? "bg-goldtile/70 tile-playing"
          : selected
            ? "bg-veil2 ring-2 ring-edge2"
            : "bg-raised/50 ring-1 ring-edge card-hover-glow",
        // held while this card's ⋯ menu / preset picker is open — the pointer
        // has left, but the card is still what's being acted on: keep the
        // full hover treatment (grow + glow), not just a ring
        menuOpen && cx("ring-1 ring-edge2 card-glow-held", CARD_HELD),
      )}
    >
      {/* the card CENTER always enters — play/menu are corner chips on the
          art, never intercepting the open gesture (unlike preset cards,
          whose whole-card click IS the play action) */}
      <button
        className="block w-full cursor-pointer"
        // a keyed list is one Tab stop: its cards are reached with the arrows
        tabIndex={inList ? -1 : undefined}
        onClick={onEnter}
        onPointerDown={(e) => {
          // only the body: a press that lands on a nested control (the bloom) is that control's
          if ((e.target as HTMLElement).closest("button") !== e.currentTarget) return;
          onNavDrag?.(e);
        }}
      >
        {/* the art well is a veil LIFT over the card, not a panel hole: the same
            theme-flipping tint either way, so the ambient wash reads through
            the well as it does through the shell (panel is darker than the
            shell in the dark theme and lighter in the light one — a hole on
            the faceplate, a plateau on paper) */}
        <div className="relative aspect-square w-full rounded-lg overflow-hidden bg-veil flex items-center justify-center">
          <ArtImage
            src={artistPic ? artSrc(artistPic, 240) : artSrc(node.artUrl, 240, artKeyOf(node))}
            fallbackArt={
              album && (onPlay || borrowsCover)
                ? { artist: node.albumArtist ?? node.artist, album: node.title }
                : undefined
            }
            lazy
            shimmer
            portraitTop={artist}
            className={cx("h-full w-full object-cover", muted && "opacity-60 saturate-[.6]")}
            fallback={
              album ? (
                <Disc3 size={34} strokeWidth={1.2} className="text-dim" />
              ) : artist ? (
                <UserRound size={34} strokeWidth={1.2} className="text-dim" />
              ) : (
                <Folder size={34} strokeWidth={1.2} className="text-dim" />
              )
            }
          />
          {muted && node.artUrl && (
            <div className="absolute inset-0 pointer-events-none bg-panel/30" />
          )}
          {playing && (
            <span className={cx("absolute top-1.5 left-1.5", cardChip())}>
              <Eqbars />
            </span>
          )}
        </div>
        <div
          className={cx(
            "pt-1.5 text-[12.5px] truncate text-left",
            playing ? "text-gold" : "text-ink",
          )}
        >
          {node.title}
        </div>
        {/* an album that names no artist and no year keeps the line's room, as tall as the cards
            beside it: a long grid is placed by one row's height (hooks/useWindowedList) */}
        {(subtitle || badge || album) && (
          <div className={badge ? CARD_BADGE_LINE : "flex min-w-0"}>
            <div className="text-[11.5px] text-faint truncate text-left">
              {subtitle || "\u00a0"}
            </div>
            {badge && <CardBadge label={badge} tip={badgeTip} />}
          </div>
        )}
        {details && <CardFormatLine details={details} analyzing={analyzing} />}
        {note && (
          // LAST, under the names: the card's own artist and year are what it
          // says about itself, and a surface's fact goes after them, never
          // between them. Inside the card, so it lifts with
          // it — a line outside is covered the moment the card glows.
          <div data-card-note className="text-[11px] text-faint/80 tabular-nums truncate text-left">
            {note}
          </div>
        )}
        {note === "" && <div className="text-[11px]">{"\u00a0"}</div>}
      </button>
      {((album && onPlay) || menuable) && (
        <ArtActions>
          {album && onPlay && (
            <button
              type="button"
              tabIndex={-1}
              aria-label="Play, replacing the queue"
              onClick={() => onPlay(ref.current)}
              data-tip="Play, replacing the queue"
              className={cx(
                "pointer-events-auto tip-bottom tip-start absolute bottom-1.5 left-1.5 h-11 w-11 rounded-full bg-accent text-bg flex items-center justify-center transition-all duration-150 motion-safe:hover:scale-110 hover:shadow-[0_0_24px_rgb(var(--accent-rgb)_/_0.6)]",
                menuOpen
                  ? "opacity-100"
                  : "opacity-0 group-hover:opacity-100 group-kbd:opacity-100",
              )}
            >
              <Play size={18} fill="currentColor" />
            </button>
          )}
          {menuable && (
            <button
              type="button"
              tabIndex={-1}
              aria-label="More actions"
              onClick={onMenu}
              className={cx(
                "pointer-events-auto absolute bottom-1.5 right-1.5 text-dim hover:text-ink transition-all",
                cardChip(),
                menuOpen
                  ? "opacity-100"
                  : "opacity-0 group-hover:opacity-100 group-kbd:opacity-100",
              )}
            >
              <MoreHorizontal size={15} />
            </button>
          )}
        </ArtActions>
      )}
      {album && onHeart && (
        <HeartChip favorited={favorited === true} held={menuOpen} onHeart={onHeart} />
      )}
    </div>
  );
}

/**
 * A CARD'S ART ACTIONS, BESIDE ITS OWN BUTTON (0.14.0): Play and More were spans drawn inside
 * the card's button, a control within a control that nothing could name or reach. They are real
 * buttons now, laid over the art where they were (the card's p-2 inset, the art's square), named
 * for VoiceOver and kept out of the Tab order: the keyboard reaches them through the card's More
 * menu. The layer takes no pointer itself, so the card under it still opens.
 */
export function ArtActions({ children }: { children: React.ReactNode }): React.JSX.Element {
  return (
    <div data-card-actions className="pointer-events-none absolute inset-x-2 top-2 aspect-square">
      {children}
    </div>
  );
}

/**
 * A TRACK'S CARD (0.13.0-rc.4: the Tracks lens follows the Library's one Rows or Cards choice,
 * and a track card's click plays). The album card's look for
 * a track: its cover, the title, and under it what the caller says (the artist and the album, or
 * the figure the list is sorted by). Its click is a track row's: a selection chord picks, any
 * other click plays, so Play blooms in the middle as on the Queue's and the presets' cards; the
 * heart and the ⋯ sit where an album card has them, and a right-click opens the same menu.
 */
export function TrackCard({
  node,
  playing,
  menuOpen,
  selected = false,
  favorited,
  subtitle,
  details,
  onClick,
  onPlayNow,
  onHeart,
  onMenu,
  onNavDrag,
  item,
}: {
  node: MediaNode;
  /** In a keyed list (hooks/useListKeys, 0.14.0): the item's id and index for the list. */
  item?: ListItemAttrs;
  /** The playing track (and the queue source is live). */
  playing: boolean;
  menuOpen: boolean;
  selected?: boolean;
  favorited: boolean;
  subtitle: string;
  /** The track's format line, an album card's (useTrackCardDetails), absent while Settings ›
   *  Layout turns it off. */
  details?: CardDetails;
  /** The selection grammar's first look at the click: true when it was a chord that picked. */
  onClick(e: React.MouseEvent): boolean;
  onPlayNow(el: HTMLElement | null): void;
  onHeart(): void;
  onMenu(e: React.MouseEvent): void;
  onNavDrag?(e: React.PointerEvent): void;
}): React.JSX.Element {
  const ref = useRef<HTMLDivElement | null>(null);
  const inList = useInListKeys();
  return (
    <div
      ref={ref}
      {...item}
      onContextMenu={onMenu}
      data-library-card
      data-track-card={node.title}
      data-selected={selected || undefined}
      className={cx(
        "group relative text-left rounded-2xl p-2 pb-2.5",
        CARD_TRANSITION,
        CARD_HOVER,
        playing
          ? "bg-goldtile/70 tile-playing"
          : selected
            ? "bg-veil2 ring-2 ring-edge2"
            : "bg-raised/50 ring-1 ring-edge card-hover-glow",
        menuOpen && cx("ring-1 ring-edge2 card-glow-held", CARD_HELD),
      )}
    >
      <button
        className="block w-full cursor-pointer"
        tabIndex={inList ? -1 : undefined}
        onClick={(e) => {
          if (onClick(e)) return;
          onPlayNow(ref.current);
        }}
        onPointerDown={(e) => {
          if ((e.target as HTMLElement).closest("button") !== e.currentTarget) return;
          onNavDrag?.(e);
        }}
      >
        <div className="relative aspect-square w-full rounded-lg overflow-hidden bg-veil flex items-center justify-center">
          <ArtImage
            src={artSrc(node.artUrl, 240, artKeyOf(node))}
            fallbackArt={
              node.album
                ? { artist: node.albumArtist ?? node.artist, album: node.album }
                : undefined
            }
            lazy
            shimmer
            className="h-full w-full object-cover"
            fallback={<Disc3 size={34} strokeWidth={1.2} className="text-dim" />}
          />
          {playing && (
            <span className={cx("absolute top-1.5 left-1.5", cardChip())}>
              <Eqbars />
            </span>
          )}
          {/* the card's click plays: the bloom says so, and is the card's own click */}
          <span
            aria-hidden
            className={cx(
              "absolute inset-0 m-auto h-11 w-11 rounded-full bg-accent text-bg flex items-center justify-center transition-all duration-150 motion-safe:group-hover:scale-105 hover:shadow-[0_0_24px_rgb(var(--accent-rgb)_/_0.6)]",
              menuOpen ? "opacity-100" : "opacity-0 group-hover:opacity-100 group-kbd:opacity-100",
            )}
          >
            <Play size={18} fill="currentColor" strokeWidth={0} className="translate-x-[1px]" />
          </span>
        </div>
        <div
          className={cx(
            "pt-1.5 text-[12.5px] truncate text-left",
            playing ? "text-gold" : "text-ink",
          )}
        >
          {node.title}
        </div>
        {/* its room kept by a track that names neither, as an album's card keeps it */}
        <div className="text-[11.5px] text-faint truncate text-left">{subtitle || "\u00a0"}</div>
        {details && <CardFormatLine details={details} />}
      </button>
      <ArtActions>
        <button
          type="button"
          tabIndex={-1}
          aria-label="More actions"
          onClick={onMenu}
          className={cx(
            "pointer-events-auto absolute bottom-1.5 right-1.5 text-dim hover:text-ink transition-all",
            cardChip(),
            menuOpen ? "opacity-100" : "opacity-0 group-hover:opacity-100 group-kbd:opacity-100",
          )}
        >
          <MoreHorizontal size={15} />
        </button>
      </ArtActions>
      <HeartChip favorited={favorited} held={menuOpen} onHeart={onHeart} />
    </div>
  );
}

/**
 * A LINE WITH A COPY'S CHIP (0.13.0-rc.4: the chip never takes more than half the line, so the
 * artist keeps the other half): two columns no wider than their text,
 * the line's free width shared equally between them, so each keeps up to half and either uses
 * what the other leaves, the chip at the line's right end, and either shortened with "…" past its
 * share. The name's column is always there, empty when there is no name.
 */
export const CARD_BADGE_LINE =
  "grid grid-cols-[minmax(0,max-content)_minmax(0,max-content)] justify-between items-center gap-1.5 min-w-0";

/**
 * An album's chip at the end of its line (a set's volume count, or which copy it is: the lens
 * index's copyBadge), one home for the cards, the rows and the Artists lens's album column
 * (0.13.0-rc.4, when its tip arrived: three hand-written copies before). `tip` says what it means.
 */
export function CardBadge({ label, tip }: { label: string; tip?: string }): React.JSX.Element {
  return (
    <span
      data-card-badge={label}
      data-tip={tip}
      className={cx(
        "ml-auto shrink-0 truncate text-[9.5px] px-1.5 py-px rounded-full ring-1 ring-edge text-faint",
        tip && "tip-bottom tip-end",
      )}
    >
      {label}
    </span>
  );
}

/**
 * AN ALBUM CARD'S FORMAT LINE (0.13.0-rc.4): the status lamp's glyph
 * for its quality, its format, and DR's badge at the right once Audio analysis has measured it,
 * one tip over the line in two short lines (the format, then the dynamic range) so a tip under a
 * narrow card stays about its width. Held at its height when nothing is known, so every card in
 * a grid keeps one height.
 */
function CardFormatLine({
  details,
  analyzing,
}: {
  details: CardDetails;
  /** The album is being analyzed: with no DR yet, the line's end holds its place. */
  analyzing?: { at: number; of: number } | null;
}): React.JSX.Element {
  const dr = details.dr != null && details.dr > 0 ? details.dr : null;
  const drWords =
    dr != null
      ? `DR${dr}, ${drTone(dr).word}${details.lufs != null ? `, ${fmtLufs(details.lufs)}` : ""}`
      : null;
  const tip = [details.tip, drWords].filter(Boolean).join("\n");
  return (
    <div
      data-card-format={details.label ?? ""}
      data-tip={tip || undefined}
      className={cx(
        // text-dim, not the names' faint: new text clears the contrast floor in dark too (at
        // faint/80 the line sat near 2.8 to 1 on the dark card, 0.13.0-rc.4)
        "mt-1.5 h-4 flex items-center gap-1 min-w-0 text-[10.5px] text-dim tabular-nums text-left",
        tip && "tip-bottom tip-lines",
      )}
    >
      {details.quality && (
        // the hi-res ring reaches past the dot: a box its width, so every label starts in line
        <span className="w-[13px] shrink-0 flex justify-center">
          <SignalDot quality={details.quality} className="h-1.5 w-1.5" />
        </span>
      )}
      {details.label && <span className="truncate">{details.label}</span>}
      {dr != null ? (
        <DrBadge
          dr={dr}
          of="album"
          titled={false}
          className="ml-auto shrink-0 font-mono text-[10px] leading-[13px]"
        />
      ) : (
        analyzing && (
          <DrPending
            at={analyzing.at}
            of={analyzing.of}
            className="ml-auto shrink-0 font-mono text-[10px] leading-[13px]"
          />
        )
      )}
    </div>
  );
}

/** Row-cluster heart: hover-revealed control, permanently the accent when set. */

export function ContainerRow({
  node,
  playing,
  menuOpen,
  folderMenu = false,
  selected = false,
  selStart = true,
  selEnd = true,
  favorited,
  badge,
  badgeTip,
  dr,
  analyzing,
  length,
  onArtistLink,
  onNavDrag,
  onHeart,
  onEnter,
  onMenu,
  item,
}: {
  node: MediaNode;
  /** In a keyed list (hooks/useListKeys, 0.14.0): the item's id and index for the list. */
  item?: ListItemAttrs;
  playing: boolean;
  menuOpen: boolean;
  /** Part of a multi-selection (album multi-select, 0.8.0): the tracks' own
   *  treatment, a raised veil with an edge outline that runs over neighbours. */
  selected?: boolean;
  selStart?: boolean;
  selEnd?: boolean;
  /** With onHeart: the heart button in the row's action cluster (albums). */
  favorited?: boolean;
  /** Provenance chip beside the subline (lens listings pooling several servers). */
  badge?: string;
  /** What the chip means (CardBadge). */
  badgeTip?: string;
  /** EXPERIMENT (0.7): the album's recorded TT-DR for the data cluster;
   *  null renders the reserved cell empty (absence as absence). */
  dr?: number | null;
  /** The album is being analyzed (useAlbumAnalyzing): with no DR yet, its cell holds the place. */
  analyzing?: { at: number; of: number } | null;
  /** The album's running time in seconds (albumSecs over its own tracks), in the time column a
   *  track row has; null or absent when its tracks aren't known. */
  length?: number | null;
  /** The album artist as a link (rows are the data view: names navigate;
   *  the row itself keeps opening the album). */
  onArtistLink?(): void;
  /** Albums drag to the nav rail: a press on the row body arms the shared drag. */
  onNavDrag?(e: React.PointerEvent): void;
  onHeart?(): void;
  /** The row click, with its event (see ContainerCard.onEnter). */
  onEnter(e: React.MouseEvent): void;
  onMenu(e: React.MouseEvent): void;
  /** A plain folder's ⋯ while its server is browsed (ContainerCard.folderMenu). */
  folderMenu?: boolean;
}): React.JSX.Element {
  // Same rule as cards: albums carry the full ⋯ menu; ARTISTS carry it too now
  // (theirs holds only the search-everywhere pivot — see ItemMenu). Plain
  // folders stay menu-less: a folder is filing, and none of the verbs apply.
  const album = isAlbumClass(node.upnpClass);
  const artist = isArtistClass(node.upnpClass);
  const menuable = album || artist || folderMenu;
  const muted = isMutedArt(node);
  const artistPic = useArtistPicture(artist ? node.title : null);
  const inList = useInListKeys();
  return (
    <div
      {...item}
      className={cx(
        "group relative grid grid-cols-[44px_1fr_auto_auto_auto_auto_auto_auto] items-center gap-3 rounded-lg px-3 py-1.5 cursor-pointer transition-colors",
        playing
          ? "row-playing bg-gold/10"
          : selected
            ? "bg-veil2"
            : menuOpen
              ? "bg-veil"
              : "hover:bg-veil",
        !playing && selected && !selStart && "rounded-t-none",
        !playing && selected && !selEnd && "rounded-b-none",
      )}
      onClick={onEnter}
      onPointerDown={(e) => {
        if ((e.target as HTMLElement).closest("button")) return; // the row's controls and links keep their own presses
        onNavDrag?.(e);
      }}
      onContextMenu={menuable ? onMenu : undefined}
      data-library-row
      data-selected={selected || undefined}
    >
      {!playing && selected && (
        <span
          aria-hidden
          data-sel-run
          className={cx(
            "pointer-events-none absolute inset-0 rounded-[inherit] border-edge2",
            selStart && selEnd
              ? "border"
              : selStart
                ? "border-x border-t"
                : selEnd
                  ? "border-x border-b"
                  : "border-x",
          )}
        />
      )}
      <MediaArt
        src={artistPic ?? artSrc(node.artUrl, 240, artKeyOf(node))}
        fallbackArt={
          album ? { artist: node.albumArtist ?? node.artist, album: node.title } : undefined
        }
        kind={album ? "album" : artist ? "artist" : "folder"}
        className={muted ? "opacity-60 saturate-[.6]" : undefined}
      />
      <div className="min-w-0">
        <div className={cx("text-[13.5px] truncate", playing ? "text-gold" : "text-ink")}>
          {node.title}
        </div>
        {node.artist && (
          <div className="flex min-w-0">
            {onArtistLink ? (
              <NameLink
                kind="artist"
                name={node.artist}
                onGo={onArtistLink}
                className="text-[12px] text-faint truncate hover:text-dim hover:underline underline-offset-2"
              />
            ) : (
              <div className="text-[12px] text-faint truncate">{node.artist}</div>
            )}
          </div>
        )}
      </div>
      {/* the copy's place in its own cell, centered on the row with the year and DR beside it (it
          rode the artist's line, below them) */}
      {badge ? <CardBadge label={badge} tip={badgeTip} /> : <span />}
      {/* The rows view is the data view: year and DR ride RESERVED cells on
          album rows (the duration-cell principle — alignment holds whether or
          not a value exists). A folder's or an artist's row keeps both cells, empty and
          narrow, so its buttons end where an album row's do. */}
      {album ? (
        <div className="w-9 text-right font-mono text-[11px] text-faint tabular-nums" data-row-year>
          {node.year ?? ""}
        </div>
      ) : (
        <span />
      )}
      {album ? (
        <div className="flex w-12 justify-end font-mono text-[10.5px]">
          {dr != null ? (
            <DrBadge dr={dr} of="album" className="" />
          ) : (
            analyzing && <DrPending at={analyzing.at} of={analyzing.of} className="" />
          )}
        </div>
      ) : (
        <span />
      )}
      {/* the bars' cell keeps their width on every row, so the playing row's year and DR stay in
          line with the others' */}
      <span className="flex w-[13px] justify-center" data-row-bars>
        {playing && <Eqbars />}
      </span>
      {/* the buttons in a track row's order, the ⋯ and then the heart beside the time, so where
          albums and tracks share a list their buttons and times line up; a row without one keeps
          its place */}
      <div className="flex items-center gap-0.5">
        {menuable ? (
          <button
            aria-label="More actions"
            tabIndex={inList ? -1 : undefined}
            onClick={onMenu}
            className={cx(
              "p-1.5 rounded-lg text-dim hover:text-ink hover:bg-veil2 transition-all",
              menuOpen ? "opacity-100" : "opacity-0 group-hover:opacity-100 group-kbd:opacity-100",
            )}
          >
            <MoreHorizontal size={14} />
          </button>
        ) : (
          <span aria-hidden className="w-[26px]" />
        )}
        {album && onHeart ? (
          <RowHeart favorited={favorited === true} held={menuOpen} onHeart={onHeart} />
        ) : (
          <span aria-hidden className="w-[25px]" />
        )}
      </div>
      {/* the album's running time where a track row has its own (unknown: the cell kept, empty) */}
      {album && length != null && length > 0 ? (
        <DurationCell secs={length} wide />
      ) : (
        <span aria-hidden className={cx("font-mono text-[11px]", DURATION_WIDE)} />
      )}
    </div>
  );
}

/** Every TrackRow column set as a literal class (Tailwind's scanner needs the
 *  whole string): position · art · title · actions · [DR] · duration. */
const TRACK_GRID: Record<string, string> = {
  "pos-art-dr": "grid-cols-[26px_44px_1fr_auto_auto_auto]",
  "pos-art": "grid-cols-[26px_44px_1fr_auto_auto]",
  "pos-dr": "grid-cols-[26px_1fr_auto_auto_auto]",
  pos: "grid-cols-[26px_1fr_auto_auto]",
  "art-dr": "grid-cols-[44px_1fr_auto_auto_auto]",
  art: "grid-cols-[44px_1fr_auto_auto]",
  dr: "grid-cols-[1fr_auto_auto_auto]",
  "": "grid-cols-[1fr_auto_auto]",
  // …and with the META cell (the Tracks lens's plays / last-played column,
  // present only while the list is sorted by it)
  "pos-art-dr-meta": "grid-cols-[26px_44px_1fr_auto_auto_auto_auto]",
  "pos-art-meta": "grid-cols-[26px_44px_1fr_auto_auto_auto]",
  "art-dr-meta": "grid-cols-[44px_1fr_auto_auto_auto_auto]",
  "art-meta": "grid-cols-[44px_1fr_auto_auto_auto]",
  "dr-meta": "grid-cols-[1fr_auto_auto_auto_auto]",
  meta: "grid-cols-[1fr_auto_auto_auto]",
};

export function TrackRow({
  node,
  showArt,
  isCurrent,
  queued,
  menuOpen,
  favorited,
  onHeart,
  onPlayNow,
  onMenu,
  selected = false,
  onRowClick,
  onNavDrag,
  onAlbumLink,
  onArtistLink,
  note,
  artistLabel,
  dr,
  lufs = null,
  meta,
  badge,
  badgeTip,
  showPosition = true,
  selStart = true,
  selEnd = true,
  item,
}: {
  node: MediaNode;
  /** In a keyed list (hooks/useListKeys, 0.14.0): the item's id and index for the list. */
  item?: ListItemAttrs;
  /** The listening record's cell (0.8.0): "12 plays" or "3 weeks ago" while
   *  the Tracks lens is sorted by plays / last played; undefined = no cell,
   *  null = the cell reserved but empty (never played). */
  meta?: string | null;
  /** Loose tracks in mixed folders get a thumb; album views carry the art in the header. */
  showArt: boolean;
  /** This is what's playing right now (queue source live) — queue-row treatment. */
  isCurrent: boolean;
  /** Already in the queue — a click jumps there instead of inserting. */
  queued: boolean;
  menuOpen: boolean;
  /** With onHeart: the heart button in the row's action cluster. */
  favorited?: boolean;
  onHeart?(): void;
  onPlayNow(el: HTMLElement | null): void;
  onMenu(e: React.MouseEvent): void;
  /** Part of the current multi-selection (⌘/⇧-click). */
  selected?: boolean;
  /** Selection first: true = the click was a chord and must not play. */
  onRowClick?(e: React.MouseEvent): boolean;
  /** Drag-to-rail: the press that may become a drag (wired only while the
   *  row is selected — the drag carries the selection). */
  onNavDrag?(e: React.PointerEvent): void;
  /** Contiguous-selection run edges — a run draws ONE border, so a row whose
   *  neighbor is also selected drops the shared side. */
  selStart?: boolean;
  selEnd?: boolean;
  /** Search results: the album name renders as a link that navigates there
   *  (the row itself keeps the app-wide click contract: tracks play). */
  onAlbumLink?(): void;
  /** Search results: the artist name links to the artist entity. */
  onArtistLink?(): void;
  /**
   * A quiet note after the title — the ONE case is a track whose format
   * differs from its album's headline ("MP3 · 320 kbps" in a FLAC album);
   * rows that match the album carry nothing (albumFormat decides).
   */
  note?: string | null;
  /**
   * What the second line says instead of the raw `artist` — the album
   * context's "Daft Punk feat. Julian Casablancas" (performerLine). Absent
   * = the packed string, which is the honest default everywhere else.
   */
  artistLabel?: string | null;
  /** EXPERIMENT (0.7): the track's recorded TT-DR for the data cluster —
   *  pass it (null included) to reserve the cell; leave it undefined and
   *  the row has no DR column (album listings, search results). */
  dr?: number | null;
  /** The track's integrated loudness (0.8.0), when known — the DR badge's
   *  tooltip carries it; the cell itself stays the DR number. */
  lufs?: number | null;
  /** In a flat list (the Tracks lens, search results): which copy of its album the track is
   *  from (the lens index's trackCopyBadge), the album rows' chip, set apart from the title
   *  beside the row's buttons. */
  badge?: string;
  /** What the chip means (CardBadge). */
  badgeTip?: string;
  /** The Tracks lens turns the number off: a track's position within ITS
   *  album reads as noise in a flat list across albums. The cell stays —
   *  the playing eqbars still live there (the flat-row rule). */
  showPosition?: boolean;
}): React.JSX.Element {
  const ref = useRef<HTMLDivElement | null>(null);
  return (
    <div
      ref={ref}
      {...item}
      className={cx(
        // 12px of inner room (0.16.0, was 8): the playing ring's room beside the bars and the
        // time; a list that hangs its rows into the margin hangs them as far (-mx-3)
        "group relative grid items-center gap-3 rounded-lg px-3 py-1.5 cursor-pointer transition-colors",
        TRACK_GRID[
          [
            showPosition && "pos",
            showArt && "art",
            dr !== undefined && "dr",
            meta !== undefined && "meta",
          ]
            .filter(Boolean)
            .join("-")
        ],
        isCurrent
          ? "row-playing bg-gold/10"
          : selected
            ? "bg-veil2"
            : menuOpen
              ? "bg-veil"
              : "hover:bg-veil",
        !isCurrent && selected && !selStart && "rounded-t-none",
        !isCurrent && selected && !selEnd && "rounded-b-none",
      )}
      onClick={(e) => {
        if (onRowClick?.(e)) return;
        onPlayNow(ref.current);
      }}
      onPointerDown={onNavDrag}
      onContextMenu={onMenu}
      data-library-track={node.title}
      data-library-track-id={node.id}
      data-library-track-secs={node.durationSecs ?? undefined}
    >
      {!isCurrent && selected && (
        <span
          aria-hidden
          data-sel-run
          className={cx(
            "pointer-events-none absolute inset-0 rounded-[inherit] border-edge2",
            selStart && selEnd
              ? "border"
              : selStart
                ? "border-x border-t"
                : selEnd
                  ? "border-x border-b"
                  : "border-x",
          )}
        />
      )}
      {/* left-justified: numbers sit flush with the header/art above. The
          cell leaves with its number (the Tracks lens) rather than sitting
          as a phantom gutter; the playing eqbars then move inline before the
          title, the floating-row placement. */}
      {showPosition && (
        <span className="font-mono text-[10.5px] text-faint tabular-nums">
          {isCurrent ? <Eqbars /> : (trackPosition(node) ?? "")}
        </span>
      )}
      {showArt && (
        <MediaArt
          src={node.artUrl}
          fallbackArt={{ artist: node.albumArtist ?? node.artist, album: node.album }}
          kind="track"
        />
      )}
      <div className="min-w-0">
        <div className="flex items-baseline gap-2 min-w-0">
          {isCurrent && !showPosition && <Eqbars />}
          <div className={cx("text-[13.5px] truncate", isCurrent ? "text-gold" : "text-ink")}>
            {node.title}
          </div>
          {note && (
            <span
              className="shrink-0 font-mono text-[10px] text-faint tabular-nums ring-1 ring-edge rounded px-1 leading-4"
              data-track-note
            >
              {note}
            </span>
          )}
        </div>
        {(node.artist || (onAlbumLink && node.album)) && (
          <div className="text-[12px] text-faint truncate">
            {/* NameLine owns the link markup; the resolve stays the Library's
                (same-library pools, not a content resolve), and a name with no
                callback reads as text. The album shows only where it links. */}
            <NameLine
              artist={node.artist}
              artistText={artistLabel ?? performerLine(node, node.albumArtist)}
              album={onAlbumLink ? node.album : null}
              onArtist={onArtistLink ?? null}
              onAlbum={onAlbumLink ?? null}
              tone="faint"
            />
          </div>
        )}
      </div>
      {/* per-button reveal (not on the wrapper): a set heart must stay
          visible on the resting row while play/⋯ remain hover-only */}
      <div className="flex items-center gap-0.5">
        {badge && (
          <span className="mr-2 flex">
            <CardBadge label={badge} tip={badgeTip} />
          </span>
        )}
        <RowAction
          icon={Play}
          label="Play"
          tip={
            queued ? "Play, already in the queue" : "Play now, slotted in after the current track"
          }
          pinned={menuOpen}
          onClick={() => onPlayNow(ref.current)}
        />
        <RowAction icon={MoreHorizontal} label="More actions" pinned={menuOpen} onClick={onMenu} />
        {/* heart last: persistent state sits beside the duration, not adrift
            behind the hover-only actions (see QueueRow) */}
        {onHeart && <RowHeart favorited={favorited === true} held={menuOpen} onHeart={onHeart} />}
      </div>
      {/* the Tracks lens's data cluster: a RESERVED DR cell (the duration-cell
          principle) — alignment holds whether or not a value exists */}
      {dr !== undefined && (
        <div className="flex w-12 justify-end font-mono text-[10.5px]" data-track-dr>
          {dr != null && <DrBadge dr={dr} of="track" lufs={lufs} className="" />}
        </div>
      )}
      {meta !== undefined && (
        <div
          className="flex w-24 justify-end font-mono text-[10.5px] text-faint tabular-nums whitespace-nowrap"
          data-track-meta
        >
          {meta}
        </div>
      )}
      <DurationCell secs={node.durationSecs} wide />
    </div>
  );
}

/** A loose track as a card (Title views, mixed folders) — click = Play now. */
