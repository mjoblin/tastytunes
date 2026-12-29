import { useEffect, useRef, useState } from "react";
import { Check, ExternalLink, Loader2, RotateCw } from "lucide-react";
import {
  type AlbumReleasePick,
  pressingKnown,
  type AlbumReleaseRef,
  type AlbumReleaseState,
  type ReleaseChoice,
} from "@shared/model";
import { tt } from "@/api";
import { useStore } from "@/store";
import { ModalShell } from "@/components/chrome/Overlay";
import { HeaderChip } from "@/components/chrome/Chrome";
import { CloseButton } from "@/components/controls/CloseButton";
import { Field } from "@/components/controls/Field";
import { chooseRelease } from "@/lib/albumRelease";
import { cx } from "@/lib/format";
import { FACT_SEP } from "@/lib/mediaFacts";
import {
  refreshedListing,
  releaseLabelLine,
  releaseLine,
  trackCount,
  type ListingShown,
} from "@/lib/releaseFacts";

/**
 * WHICH RELEASE IS THIS (0.18.0, Liner Notes step 1): the chooser for an album copy's release,
 * opened from an album's menu in the Library and from the Album tab of Now Playing's panel. It
 * opens on what main holds, asking nothing (the copy and its match), then lists the releases the
 * copy could be (main/lookups/releaseChoices), the matched one marked and those with the copy's
 * track count first. A pick is kept as a choice that stands; "None of these" keeps the copy
 * unmatched for good; "Match again" clears the match and makes it now. Each change bumps the
 * store's release nonce, so an open panel reads the album's tracks again. The list is kept thirty
 * days, so it is there at once; "Refresh list" asks MusicBrainz for it again, the rows staying up
 * meanwhile, and staying when it doesn't answer.
 */

const MB_RELEASE = "https://musicbrainz.org/release/";

/** What the chooser says above the list, for the copy's match. */
export function matchSentence(s: AlbumReleaseState): string {
  if (s.later) return "A later version of TastyTunes matched this album, so it stays as it is.";
  const m = s.match;
  if (!m) return "Not matched yet. Choose its release, or TastyTunes will match it on its own.";
  if (!m.release)
    return m.chosen
      ? "Marked as none of these, so its tracks are looked up by their names."
      : "No release on MusicBrainz has this copy's tracks. Choose one if it's listed.";
  const misfit =
    s.release?.tracks != null && s.release.tracks !== s.tracks
      ? ` It has ${trackCount(s.release.tracks)} and this copy ${trackCount(s.tracks)}, so the tracks are looked up by their names.`
      : "";
  if (m.chosen) return `Chosen by you, marked below.${misfit}`;
  // a track list, or the recordings' codes, finds the album among pressings that share them
  if (!pressingKnown({ how: m.how, chosen: m.chosen }))
    return `Matched by its ${m.how === "isrc" ? "recordings' codes" : "track list"}, so the album is right but the edition may not be. Choose yours below if you know it.${misfit}`;
  return `Matched to the release marked below. Choose another if it's wrong.${misfit}`;
}

function ReleaseRow({
  c,
  current,
  busy,
  onPick,
}: {
  c: ReleaseChoice;
  current: boolean;
  busy: boolean;
  onPick(): void;
}): React.JSX.Element {
  const label = releaseLabelLine(c);
  return (
    <li className="flex items-stretch gap-1">
      <button
        type="button"
        disabled={busy || current}
        onClick={onPick}
        data-release-choice={c.id}
        data-current={current || undefined}
        className={cx(
          "flex-1 min-w-0 flex items-start gap-2.5 rounded-lg px-3 py-2 text-left",
          current ? "bg-raised ring-1 ring-edge2" : "hover:bg-raised/70",
          !c.fits && !current && "opacity-60",
        )}
      >
        <span className="w-3.5 shrink-0 pt-0.5">
          {current && <Check size={13} className="text-accent" />}
        </span>
        <span className="min-w-0">
          <span className="block text-[12.5px] text-ink tabular-nums">{releaseLine(c)}</span>
          {label && <span className="block text-[11.5px] text-faint truncate">{label}</span>}
          {c.title && <span className="sr-only">{c.title}</span>}
        </span>
      </button>
      <button
        type="button"
        onClick={() => void tt.openExternal(`${MB_RELEASE}${c.id}`)}
        className="tip-left shrink-0 px-2 rounded-lg text-faint hover:text-ink hover:bg-raised/70"
        aria-label="Open on MusicBrainz"
        data-tip="Open on MusicBrainz"
      >
        <ExternalLink size={12} />
      </button>
    </li>
  );
}

/** How long the releases are looked up before the chooser says MusicBrainz is busy: three
 *  requests at the gate's pace answer in about four seconds, so a longer wait is MusicBrainz
 *  refusing and the gate's pauses (lookups/mb). */
const LONG_WAIT_MS = 8000;

/** Whether a wait has gone on longer than `ms`. */
function useLongWait(waiting: boolean, ms: number): boolean {
  const [long, setLong] = useState(false);
  useEffect(() => {
    setLong(false);
    if (!waiting) return;
    const t = setTimeout(() => setLong(true), ms);
    return () => clearTimeout(t);
  }, [waiting, ms]);
  return long;
}

/** Whether two targets name one album: the chooser closed and opened on it again has a new one, and
 *  an answer still on its way is as much about it. */
const sameRef = (a: AlbumReleaseRef | null, b: AlbumReleaseRef | null): boolean =>
  JSON.stringify(a) === JSON.stringify(b);

export function AlbumReleaseDialog({
  target,
  open,
  onClose,
}: {
  target: AlbumReleaseRef | null;
  open: boolean;
  onClose(): void;
}): React.JSX.Element {
  const releaseNonce = useStore((s) => s.releaseNonce);
  // undefined while main is asked; null when no ready index holds the copy
  const [state, setState] = useState<AlbumReleaseState | null | undefined>(undefined);
  const [listing, setListing] = useState<ListingShown>({ kind: "loading" });
  const [busy, setBusy] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [why, setWhy] = useState<string | null>(null);
  const [link, setLink] = useState("");
  const longWait = useLongWait(listing.kind === "loading", LONG_WAIT_MS);

  // THE ALBUM OPEN NOW, which an answer is checked against: Match again takes seconds, and the
  // chooser opened on another album meanwhile showed the first one's match over its own list
  const showing = useRef(target);
  useEffect(() => {
    showing.current = target;
    if (!target) return;
    let stale = false;
    setBusy(false);
    setRefreshing(false);
    setState(undefined);
    setListing({ kind: "loading" });
    setWhy(null);
    setLink("");
    void tt
      .albumRelease(target)
      .then((s) => {
        if (!stale) setState(s);
      })
      .catch(() => {
        if (!stale) setState(null);
      });
    void tt
      .albumReleaseChoices(target)
      .then((got) => {
        if (!stale) setListing(got ? { kind: "ready", ...got } : { kind: "unreachable" });
      })
      .catch(() => {
        if (!stale) setListing({ kind: "unreachable" });
      });
    return () => {
      stale = true;
    };
  }, [target]);

  // a choice undone while the chooser is open (lib/albumRelease): its match read again
  useEffect(() => {
    if (!target || releaseNonce === 0) return;
    void tt
      .albumRelease(target)
      .then((s) => sameRef(showing.current, target) && setState(s))
      .catch(() => {});
  }, [target, releaseNonce]);

  const pick = (p: AlbumReleasePick): void => {
    if (!target) return;
    setBusy(true);
    setWhy(null);
    const mine = (): boolean => sameRef(showing.current, target);
    // the pick is kept whichever album is open: what reads the album's tracks reads them again
    void chooseRelease(target, p, state ?? null)
      .then((r) => {
        if (!mine()) return;
        if (r.ok) {
          setState(r.state);
          setLink("");
        } else setWhy(r.why);
      })
      .catch(() => mine() && setWhy("Couldn't keep the choice."))
      .finally(() => mine() && setBusy(false));
  };

  const refresh = (): void => {
    if (!target) return;
    setRefreshing(true);
    setWhy(null);
    const mine = (): boolean => sameRef(showing.current, target);
    // the quiet pass may have matched the album since the chooser opened
    void tt
      .albumRelease(target)
      .then((s) => mine() && setState(s))
      .catch(() => {});
    void tt
      .albumReleaseChoices(target, true)
      .catch(() => null)
      .then((got) => {
        if (!mine()) return;
        setListing((had) => refreshedListing(had, got));
        setRefreshing(false);
      });
  };

  const current = state?.match?.release ?? null;
  const choices = listing.kind === "ready" ? listing.choices : [];
  // the matched release, kept, is listed even when no listing names it
  const shown =
    state?.release && !choices.some((c) => c.id === state.release?.id)
      ? [state.release, ...choices]
      : choices;

  // MusicBrainz answered for none or not all of it: what is shown may be old, or part of the list
  const unsure = listing.kind === "unreachable" || (listing.kind === "ready" && !listing.whole);
  const unanswered =
    unsure && shown.length > 0
      ? "MusicBrainz didn't answer, so this list may be incomplete."
      : null;

  return (
    <ModalShell
      open={open}
      onClose={onClose}
      escapeCloses
      label="Which release is this?"
      className="w-[480px] max-h-[80vh] flex flex-col p-5"
    >
      <div className="flex items-start gap-3" data-release-chooser>
        <div className="flex-1 min-w-0">
          <div className="text-[15px] text-ink font-semibold">Which release is this?</div>
          {state && (
            <div className="mt-1 text-[12px] text-dim truncate">
              {[state.title, state.artist, trackCount(state.tracks)].filter(Boolean).join(FACT_SEP)}
            </div>
          )}
        </div>
        <CloseButton onClick={onClose} />
      </div>

      {state && (
        <p className="mt-3 text-[12.5px] text-dim leading-snug" data-release-match>
          {matchSentence(state)}
        </p>
      )}
      {state === null && (
        <p className="mt-3 text-[12.5px] text-dim leading-snug" data-release-match>
          This album isn't in a library TastyTunes has indexed.
        </p>
      )}

      {state !== null && !state?.later && (
        <>
          <div className="mt-3 min-h-0 flex-1 overflow-y-auto -mx-1 px-1">
            {listing.kind === "loading" && (
              <p className="flex items-center gap-2 py-3 text-[12px] text-dim">
                <Loader2 size={13} className="motion-safe:animate-spin" />
                Looking up its releases…
              </p>
            )}
            {listing.kind === "loading" && longWait && (
              <p className="-mt-2 pb-3 pl-[21px] text-[11.5px] text-faint" data-release-slow>
                MusicBrainz is busy right now, so this can take a minute.
              </p>
            )}
            {unsure && shown.length === 0 && (
              <p className="py-3 text-[12px] text-dim">Couldn't reach MusicBrainz.</p>
            )}
            {listing.kind === "ready" && !unsure && shown.length === 0 && (
              <p className="py-3 text-[12px] text-dim">
                MusicBrainz lists no releases of this album.
              </p>
            )}
            {shown.length > 0 && (
              <ul className="space-y-0.5">
                {shown.map((c) => (
                  <ReleaseRow
                    key={c.id}
                    c={c}
                    current={c.id === current}
                    busy={busy}
                    onPick={() => pick({ release: c.id })}
                  />
                ))}
              </ul>
            )}
          </div>

          <div className="mt-4 flex items-center gap-2">
            <Field
              type="text"
              spellCheck={false}
              autoComplete="off"
              value={link}
              placeholder="Paste a MusicBrainz release link"
              aria-label="MusicBrainz release link"
              disabled={busy}
              onChange={(e) => {
                setLink(e.target.value);
                setWhy(null);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" && link.trim()) pick({ release: link });
              }}
              className="flex-1 min-w-0 px-3 py-1.5 text-[12.5px]"
            />
            <HeaderChip
              disabled={busy || !link.trim()}
              onClick={() => pick({ release: link })}
              className="shrink-0 text-[12.5px] px-3 py-1.5 motion-safe:active:scale-90"
            >
              Use this release
            </HeaderChip>
          </div>

          <div aria-live="polite" className="min-h-[1.25rem] mt-2">
            {(why ?? unanswered) && (
              <p className="text-[12px] text-dim" data-release-why>
                {why ?? unanswered}
              </p>
            )}
          </div>

          <div className="mt-1 flex items-center gap-2">
            {!(state?.match && !state.match.release && state.match.chosen) && (
              <HeaderChip
                disabled={busy}
                onClick={() => pick({ none: true })}
                className="text-[12.5px] px-3 py-1.5 motion-safe:active:scale-90"
              >
                None of these
              </HeaderChip>
            )}
            {state?.match && (
              <HeaderChip
                disabled={busy}
                onClick={() => pick({ again: true })}
                className="text-[12.5px] px-3 py-1.5 motion-safe:active:scale-90"
              >
                Match again
              </HeaderChip>
            )}
            {busy && <Loader2 size={13} className="text-dim motion-safe:animate-spin" />}
            <HeaderChip
              disabled={busy || refreshing || listing.kind === "loading"}
              onClick={refresh}
              data-release-refresh
              className="ml-auto flex items-center gap-1.5 text-[12.5px] px-3 py-1.5 motion-safe:active:scale-90 disabled:opacity-60"
            >
              <RotateCw size={13} className={cx(refreshing && "motion-safe:animate-spin")} />
              Refresh list
            </HeaderChip>
          </div>
        </>
      )}
    </ModalShell>
  );
}

/** Mounted once in the window: the chooser for whichever copy the store names. */
export function AlbumReleaseHost(): React.JSX.Element {
  const target = useStore((s) => s.releaseChooser);
  const setReleaseChooser = useStore((s) => s.setReleaseChooser);
  return (
    <AlbumReleaseDialog
      target={target}
      open={target != null}
      onClose={() => setReleaseChooser(null)}
    />
  );
}
