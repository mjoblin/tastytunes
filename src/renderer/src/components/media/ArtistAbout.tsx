import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ExternalLink, Globe, RotateCw } from "lucide-react";
import { type ArtistInfo, type ArtistLogo } from "@shared/model";
import { artistNotes } from "@shared/artistNotes";
import { tt } from "@/api";
import { useStore } from "@/store";
import { GAP_BETWEEN, GAP_WITHIN, HeaderChip } from "@/components/chrome/Chrome";
import { cx } from "@/lib/format";
import { artistFactLines, siteAddress } from "@/lib/artistFacts";
import { Lru } from "@/lib/lru";
import { answeredOrHad, recall } from "@/lib/rememberedAnswers";
import {
  artistHad,
  artistKey,
  artistUnanswered,
  artistUnknown,
  askArtist,
  refreshArtist,
} from "@/lib/artistAnswers";
import { saidUnanswered } from "@/lib/askAgain";
import { notesRetryIn } from "@/lib/notesRetry";
import { whenBack } from "@/lib/backAgain";

// ONE HOME for an artist's summary block (lifted 2026-10-11 from History › Elsewhere when the
// artist page took the same block): the lookup and its session cache, and the clamped
// Wikipedia extract with "read more" and the two links out, as the Liner notes panel has them.

/** Every view of an artist hears a refresh of them (the artist page's header and its block). */
const refreshed = new Set<(name: string) => void>();
/** The logos asked this session (main keeps them across sessions). */
const logoCache = new Lru<string, Promise<ArtistLogo | null>>(300);

/** The artist asked about again past main's cache, their logo with them, every view of them
 *  hearing it (the artist page's Refresh details and Liner Notes'; lib/artistAnswers keeps what was
 *  held). */
export function refreshArtistAbout(name: string, mbid: string | null = null): Promise<unknown> {
  const p = refreshArtist(name, mbid);
  logoCache.delete(artistKey(name, mbid));
  for (const r of refreshed) r(name);
  return p;
}

/** An ask kept for the session's views, let go if it fails, so the next view asks again. */
function keptUnlessFailed<T>(
  cache: Lru<string, Promise<T>>,
  name: string,
  p: Promise<T>,
): Promise<T> {
  cache.set(name, p);
  p.catch(() => {
    if (cache.peek(name) === p) cache.delete(name);
  });
  return p;
}

/** A count that moves each time the artist is refreshed: every view of an artist that asks
 *  something of main asks again on it. */
function useRefreshRound(name: string): number {
  const [round, setRound] = useState(0);
  useEffect(() => {
    const hear = (n: string): void => {
      if (n === name) setRound((r) => r + 1);
    };
    refreshed.add(hear);
    return () => {
      refreshed.delete(hear);
    };
  }, [name]);
  return round;
}

interface ArtistAbout {
  status: "off" | "loading" | "ready" | "none";
  info: ArtistInfo | null;
  /** As a track's and an album's notes say them (components/notes/useNotes Notes): they came in
   *  part, or MusicBrainz never answered, "again" while another ask is coming. */
  partial: boolean;
  unanswered: "again" | "spent" | null;
}

/** The artist's summary, asked when a view of them opens and the Artist info setting is on (the
 *  same gate and the same main-process chain as Now Playing's panel), one ask shared by them all
 *  (lib/artistAnswers), and asked again while the view stays on notes that came in part or not at
 *  all, as a track's and an album's are (lib/notesRetry, lib/backAgain). */
export function useArtistAbout(
  name: string,
  wanted: boolean,
  /** Asked by their MusicBrainz id, never the name's best match (S338). */
  mbid: string | null = null,
): ArtistAbout {
  const enabled = useStore((s) => s.settings.artistInfo);
  const key = artistKey(name, mbid);
  const [got, setGot] = useState<{
    name: string;
    info: ArtistInfo | null;
    unanswered: boolean;
    retrying: boolean;
  } | null>(null);
  const round = useRefreshRound(name);
  useEffect(() => {
    if (!wanted || !enabled) return;
    let live = true;
    let timer = 0;
    let leave = (): void => {};
    const ask = (asked: number): void => {
      void askArtist(name, mbid).then(({ info, unanswered, whole }) => {
        if (!live) return;
        const next = whole ? null : notesRetryIn(null, asked);
        setGot({ name: key, info, unanswered, retrying: next != null });
        if (next != null) timer = window.setTimeout(() => ask(asked + 1), next);
        else if (!whole) leave = whenBack("musicbrainz", () => ask(asked + 1));
      });
    };
    ask(0);
    return () => {
      live = false;
      window.clearTimeout(timer);
      leave();
    };
  }, [name, key, mbid, wanted, enabled, round]);
  const quiet = { partial: false, unanswered: null };
  if (!enabled) return { status: "off", info: null, ...quiet };
  if (!got || got.name !== key) {
    // notes had before show in the first frame a view is drawn (lib/rememberedAnswers), not a
    // frame after: a page shown again draws whole at once. Before the ask is wanted too: a screen
    // back on the music it follows waits out a skip before it asks again (useSubjectSettled), and
    // what it already knew drew as on its way for those two seconds
    const had = artistHad(key);
    if (had) return { status: "ready", info: had, ...quiet };
    // what MusicBrainz last left unanswered says so at once (lib/askAgain)
    if (artistUnanswered(key))
      return { status: "none", info: null, partial: false, unanswered: "again" };
    // and nothing on record, as it was, while it is asked again
    return { status: artistUnknown(key) ? "none" : "loading", info: null, ...quiet };
  }
  return {
    status: got.info ? "ready" : "none",
    info: got.info,
    partial: !!got.info?.incomplete && !got.retrying,
    unanswered: saidUnanswered(got.unanswered && !got.info, got.retrying),
  };
}

/** The artist's logo, asked once their notes are in (never before: the page's own lookup comes
 *  first), and heard again on a refresh. */
export function useArtistLogo(
  name: string,
  ready: boolean,
  mbid: string | null = null,
): ArtistLogo | null {
  const key = artistKey(name, mbid);
  const [got, setGot] = useState<{ name: string; logo: ArtistLogo | null } | null>(null);
  const round = useRefreshRound(name);
  useEffect(() => {
    if (!ready) return;
    let live = true;
    const p = logoCache.get(key) ?? keptUnlessFailed(logoCache, key, tt.artistLogo(name, mbid));
    void answeredOrHad("artist-logo", key, p).then((logo) => {
      if (live) setGot({ name: key, logo });
    });
    return () => {
      live = false;
    };
  }, [name, key, mbid, ready, round]);
  return got && got.name === key
    ? got.logo
    : ready
      ? (recall<ArtistLogo>("artist-logo", key) ?? null)
      : null;
}

/** The artist's logo as the mark draws it: once their notes are in and a logo came, else null.
 *  Their page's name, drawn under the mark, reads it too, to step down to a caption there (as apps
 *  that show a logo let it stand for the name) and stay the title where none is; the Liner Notes
 *  Artist tab sets the mark beside the name instead, at its top right. */
export function useShownLogo(name: string, mbid: string | null = null): ArtistLogo | null {
  // no name, nothing asked (a compilation's tab has no artist)
  const { status } = useArtistAbout(name, name !== "", mbid);
  const logo = useArtistLogo(name, status === "ready", mbid);
  return status === "ready" ? logo : null;
}

/**
 * THE ARTIST'S LOGO (0.17.0-rc.5), above the name on the artist's page and the Artist tab: a
 * mark in the text's own color, its picture's transparency the mask, so it reads on the light
 * theme and the dark one alike. The name stays below it as text (for a screen reader, for
 * search, and for an emblem that doesn't spell it), a caption's size under it on their page
 * (useShownLogo), the title beside it on the Liner Notes Artist tab; with no logo, nothing, and no
 * room kept.
 */
export function ArtistLogoMark({
  name,
  mbid = null,
  height,
  maxWidth,
  className,
}: {
  name: string;
  /** The artist's MusicBrainz id, where they're held by it. */
  mbid?: string | null;
  /** The mark's height in pixels; its width follows the logo's shape, up to maxWidth. */
  height: number;
  maxWidth: number;
  /** Its spacing, on the mark itself, so no logo leaves no gap. */
  className?: string;
}): React.JSX.Element | null {
  const logo = useShownLogo(name, mbid);
  if (!logo) return null;
  const width = Math.min(maxWidth, Math.round((height * logo.width) / logo.height));
  const mask = `url("${logo.src}") left center / contain no-repeat`;
  return (
    <span
      role="img"
      aria-label={name}
      data-artist-logo={logo.source}
      className={cx("block shrink-0 bg-current text-ink art-fade-in", className)}
      style={{ height, width, mask, WebkitMask: mask }}
    />
  );
}

/** The artist's summary, as Now Playing's context panel has it: the name
 *  MusicBrainz matched, the Wikipedia extract clamped to a few lines until
 *  asked, and the two links out. Nothing at all when the setting is off — the
 *  row's menu still offers Look it up. */
export function ArtistAbout({
  name,
  quiet = false,
  header = false,
}: {
  name: string;
  /** The artist page: nothing while it loads or when nothing is found (the page's picture and
   *  name already say who it is); History › Elsewhere says both. */
  quiet?: boolean;
  /** In the artist page's header: the summary alone, two lines until asked, its read more a
   *  quiet link under the words; the links out sit on the name's line (ArtistLinks). */
  header?: boolean;
}): React.JSX.Element | null {
  const { status, info, unanswered } = useArtistAbout(name, true);
  // read in full for this artist only: the next artist's summary opens clamped
  const [wholeFor, setWholeFor] = useState<string | null>(null);
  const whole = wholeFor === name;
  // "read more" only when the clamp cuts something (a short summary had one that did nothing)
  const textRef = useRef<HTMLParagraphElement | null>(null);
  const [clamped, setClamped] = useState(false);
  const summary = info?.summary ?? null;
  useLayoutEffect(() => {
    const el = textRef.current;
    if (!el || whole) return;
    const check = (): void => setClamped(el.scrollHeight > el.clientHeight + 1);
    check();
    const ro = new ResizeObserver(check);
    ro.observe(el);
    return () => ro.disconnect();
  }, [summary, whole]);
  if (status === "off") return null;
  // a toggle (read more had no way back): both labels
  // hold one grid cell, the other kept invisible, so it is one width whichever it says
  const labels = (
    <>
      <span className={cx("[grid-area:1/1]", whole && "invisible")}>read more</span>
      <span className={cx("[grid-area:1/1]", !whole && "invisible")}>read less</span>
    </>
  );
  const toggle = (): void => setWholeFor(whole ? null : name);
  if (header) {
    if (status !== "ready" || !info?.summary) return null;
    return (
      <div className="flex flex-col items-start gap-1" data-elsewhere-about="ready">
        <p
          ref={textRef}
          className={cx(
            "text-[13px] leading-relaxed text-dim whitespace-pre-wrap max-w-xl",
            !whole && "line-clamp-2",
          )}
        >
          {info.summary}
        </p>
        {clamped && (
          <button
            onClick={toggle}
            aria-expanded={whole}
            data-artist-read={whole ? "less" : "more"}
            className="grid text-left text-[12px] text-faint hover:text-ink hover:underline underline-offset-2 transition-colors"
          >
            {labels}
          </button>
        )}
      </div>
    );
  }
  if (quiet && (status === "loading" || status === "none" || !info?.summary)) return null;
  if (status === "loading")
    return (
      <div className="px-1 text-[12px] text-faint" data-elsewhere-about="loading">
        Looking up {name}…
      </div>
    );
  if (status === "none" || !info)
    return (
      <div className="px-1 text-[12px] text-faint" data-elsewhere-about="none">
        {unanswered
          ? `MusicBrainz didn't answer about ${name}.`
          : `Nothing found on MusicBrainz for ${name}.`}
      </div>
    );
  return (
    <div className={cx("space-y-2", !quiet && "px-1")} data-elsewhere-about="ready">
      {info.summary ? (
        <p
          ref={textRef}
          className={cx(
            "text-[13px] leading-relaxed text-dim whitespace-pre-wrap max-w-xl",
            !whole && "line-clamp-4",
          )}
        >
          {info.summary}
        </p>
      ) : (
        <p className="text-[12px] text-faint">
          Matched on MusicBrainz, but no Wikipedia summary is linked.
        </p>
      )}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        {info.summary && clamped && (
          <HeaderChip
            onClick={toggle}
            aria-expanded={whole}
            data-artist-read={whole ? "less" : "more"}
            className="microlabel grid px-2.5 py-1.5 motion-safe:active:scale-90"
          >
            {labels}
          </HeaderChip>
        )}
        {info.wikipediaUrl && (
          <HeaderChip
            onClick={() => void tt.openExternal(info.wikipediaUrl ?? "")}
            className="microlabel flex items-center gap-1.5 px-2.5 py-1.5 motion-safe:active:scale-90"
          >
            wikipedia <ExternalLink size={10} />
          </HeaderChip>
        )}
        {info.musicbrainzUrl && (
          <HeaderChip
            onClick={() => void tt.openExternal(info.musicbrainzUrl ?? "")}
            className="microlabel flex items-center gap-1.5 px-2.5 py-1.5 motion-safe:active:scale-90"
          >
            musicbrainz <ExternalLink size={10} />
          </HeaderChip>
        )}
        <OwnLinkChips info={info} />
      </div>
    </div>
  );
}

/**
 * THE ARTIST'S FACTS (0.17.0-rc.5): two plain lines under the name, as the Liner notes Artist tab
 * and the artist's page both show them, "Formed 1988 in London" and the members, or "Born 1968 in
 * London"; each line only when it has something to say (lib/artistFacts).
 */
export function ArtistFactLines({
  info,
  className,
  lifeClassName,
}: {
  info: ArtistInfo;
  className?: string;
  /** The life line's own ink, where it sits a step under the members (the artist's notes). */
  lifeClassName?: string;
}): React.JSX.Element | null {
  const { life, members, named, rest } = artistFactLines(artistNotes(info));
  if (!life && !members) return null;
  return (
    <div className={cx("text-[12.5px]", className)} data-artist-about-facts>
      {/* who they are before when they began: the members first */}
      {/* each name kept whole: the line wraps between names, never inside one; the dot before
          each name stands in a box the row pulls past its left edge and clips, so a line never
          ends on a dot, nor starts on one (one was left hanging at a wrap) */}
      {members && (
        <div data-artist-members aria-label={members} className="overflow-hidden">
          <div className="-ml-[1.3em] flex flex-wrap">
            {[...named, ...(rest ? [rest] : [])].map((part) => (
              <span
                key={part}
                className="whitespace-nowrap before:inline-block before:w-[1.3em] before:text-center before:content-['·']"
              >
                {part}
              </span>
            ))}
          </div>
        </div>
      )}
      {life && (
        <div data-artist-life className={lifeClassName}>
          {life}
        </div>
      )}
    </div>
  );
}

/** The artist's page's facts lines, from the page's own lookup (the same answer its summary
 *  and links read). */
export function ArtistPageFacts({ name }: { name: string }): React.JSX.Element | null {
  const { status, info } = useArtistAbout(name, true);
  if (status !== "ready" || !info) return null;
  return <ArtistFactLines info={info} className="text-faint" />;
}

/** Their own links (the website and Bandcamp), each a chip as the summary's links out are, each
 *  named by where it goes: the website by its address, a long one cut short. */
export function OwnLinkChips({ info }: { info: ArtistInfo }): React.JSX.Element | null {
  const { website, bandcamp } = artistNotes(info);
  const chip = "microlabel flex items-center gap-1.5 px-2.5 py-1.5 motion-safe:active:scale-90";
  return (
    <>
      {website && (
        <HeaderChip
          onClick={() => void tt.openExternal(website)}
          className={chip}
          data-artist-own="website"
        >
          <span className="truncate max-w-[20ch]">{siteAddress(website)}</span>
          <ExternalLink size={10} className="shrink-0" />
        </HeaderChip>
      )}
      {bandcamp && (
        <HeaderChip
          onClick={() => void tt.openExternal(bandcamp)}
          className={chip}
          data-artist-own="bandcamp"
        >
          bandcamp <ExternalLink size={10} />
        </HeaderChip>
      )}
    </>
  );
}

/**
 * THE ARTIST PAGE'S LINKS OUT, on the name's line (right-aligned from the name, they never move
 * up or down and leave the text more room): round icon buttons, the album header's heart and ⋯
 * shape, Wikipedia and MusicBrainz as monograms (the app's own letters, not the sites' logos)
 * close together, Refresh details a step apart. The refresh is a standing slot (disabled while
 * the first lookup is out), so nothing pops in beside the name; the links join it when the
 * lookup finds them.
 */
export function ArtistLinks({ name }: { name: string }): React.JSX.Element | null {
  const { status, info } = useArtistAbout(name, true);
  const [refreshing, setRefreshing] = useState(false);
  if (status === "off") return null;
  const round = "tip-bottom tip-end grid h-8 w-8 place-items-center motion-safe:active:scale-90";
  const own = info ? artistNotes(info) : null;
  return (
    <div className={cx("flex items-center", GAP_BETWEEN)} data-artist-links>
      <div className={cx("flex items-center empty:hidden", GAP_WITHIN)}>
        {info?.wikipediaUrl && (
          <HeaderChip
            shape="full"
            onClick={() => void tt.openExternal(info.wikipediaUrl ?? "")}
            aria-label="Open on Wikipedia"
            data-tip="Open on Wikipedia"
            data-artist-link="wikipedia"
            className={round}
          >
            <span className="font-display text-[15px] font-bold leading-none">W</span>
          </HeaderChip>
        )}
        {info?.musicbrainzUrl && (
          <HeaderChip
            shape="full"
            onClick={() => void tt.openExternal(info.musicbrainzUrl ?? "")}
            aria-label="Open on MusicBrainz"
            data-tip="Open on MusicBrainz"
            data-artist-link="musicbrainz"
            className={round}
          >
            <span className="font-mono text-[10px] font-bold leading-none tracking-tight">MB</span>
          </HeaderChip>
        )}
        {own?.website && (
          <HeaderChip
            shape="full"
            onClick={() => void tt.openExternal(own.website ?? "")}
            aria-label={`Open ${siteAddress(own.website ?? "")}`}
            data-tip={`Open ${siteAddress(own.website ?? "")}`}
            data-artist-link="website"
            className={round}
          >
            <Globe size={14} />
          </HeaderChip>
        )}
        {own?.bandcamp && (
          <HeaderChip
            shape="full"
            onClick={() => void tt.openExternal(own.bandcamp ?? "")}
            aria-label="Open on Bandcamp"
            data-tip="Open on Bandcamp"
            data-artist-link="bandcamp"
            className={round}
          >
            <span className="font-mono text-[10px] font-bold leading-none tracking-tight">BC</span>
          </HeaderChip>
        )}
      </div>
      <HeaderChip
        shape="full"
        onClick={() => {
          setRefreshing(true);
          void refreshArtistAbout(name).finally(() => setRefreshing(false));
        }}
        disabled={refreshing || status === "loading"}
        aria-label="Refresh details"
        data-tip="Refresh details"
        data-artist-refresh
        className={cx(round, "disabled:opacity-60")}
      >
        <RotateCw size={14} className={cx(refreshing && "motion-safe:animate-spin")} />
      </HeaderChip>
    </div>
  );
}
