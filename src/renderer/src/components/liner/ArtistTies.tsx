import { useEffect, useLayoutEffect, useState } from "react";
import { UserRound } from "lucide-react";
import { TIES_SHOWN, type ArtistTie } from "@shared/model";
import { useStore } from "@/store";
import { cx } from "@/lib/format";
import { artSrc } from "@/lib/artSrc";
import { useArtistPicture } from "@/lib/artistPictures";
import { ArtImage } from "@/components/media/ArtImage";
import { MoreLine } from "./MoreLine";
import { cardsPerRow, tiesShown } from "./tiesRow";

/** A related artist as a card shows them: the line says how they're related, where it can. */
export type TieCard = ArtistTie & { line?: string };

/**
 * THE ARTISTS AROUND AN ARTIST (0.18.0, Liner Notes' Artist tab): who influenced them, who they
 * influenced, who they're connected with, who their listeners also play, each drawn as an artist, a
 * small card with their face and their name under it, or beside it where a line says how they're
 * related (the face the same square either way, the cards the same gap apart). One row,
 * as many as fit the width, then "Show more" opens the rest wrapped beneath (TIES_SHOWN at most)
 * and "Show less" closes them, so the tab only ever scrolls up and down. The order is the
 * answer's (the library's first); those the library lacks are dimmed and grey, as the discography
 * shows albums it lacks. A touch holds the screen on them: the library's by name, the rest by
 * their MusicBrainz id where known.
 */
export function ArtistTies({
  label,
  hint,
  ties,
  attrs,
  cardAttr,
  beside = ties.some((t) => t.line),
  choose,
  note,
  about = ties.map((t) => t.name).join("\u0000"),
}: {
  label: string;
  /** A faint sentence under the heading saying what the section holds, where its name alone
   *  would leave the question. */
  hint?: string;
  ties: readonly TieCard[];
  /** The section's own data attributes (a test's handle). */
  attrs?: Record<`data-${string}`, string | number>;
  /** The data attribute each card carries, its value the artist's name. */
  cardAttr: `data-${string}`;
  /** Each name beside its face rather than under it: where a line says how they're related, unless
   *  the section says (one whose lines come and go keeps its cards' shape). */
  beside?: boolean;
  /** What narrows the section, between its heading and its cards. */
  choose?: React.ReactNode;
  /** A quiet line under the cards. */
  note?: React.ReactNode;
  /** What the cards are about, closed again when it changes: who they are, unless the section says
   *  (one whose cards can grow while it shows stays as it was opened). */
  about?: string;
}): React.JSX.Element | null {
  const setLinerHold = useStore((s) => s.setLinerHold);
  const [open, setOpen] = useState(false);
  useEffect(() => setOpen(false), [about]);
  // how many cards one row holds: the cards are a fixed width, so the row's width says it,
  // measured whenever the row is drawn (a callback ref: a section first drawn with no artists,
  // then given some, is measured as they arrive), null until it has been (tiesRow)
  const [row, setRow] = useState<HTMLDivElement | null>(null);
  const [perRow, setPerRow] = useState<number | null>(null);
  useLayoutEffect(() => {
    if (!row || typeof ResizeObserver === "undefined") return;
    const card = beside ? BESIDE_PX : CARD_PX;
    const fit = (): void => setPerRow(cardsPerRow(row.clientWidth, card, GAP_PX));
    fit();
    const watch = new ResizeObserver(fit);
    watch.observe(row);
    return () => watch.disconnect();
  }, [row, beside]);
  if (ties.length === 0) return null;
  const all = ties.slice(0, TIES_SHOWN);
  const { shown, beyondRow } = tiesShown(all, perRow, open);
  const beyond = ties.length - all.length;
  // names beside the faces and no line under them: the section ends on the faces' own edge, where
  // the next heading stood too close (under names or a line, the words' own space parts the two)
  const endsOnFaces = beside && beyondRow === 0 && !note;
  return (
    <section
      className={cx("liner-arrives flex flex-col gap-2.5 pt-2", endsOnFaces && "not-last:pb-4")}
      {...attrs}
    >
      <div className="flex flex-col gap-1">
        <div className="microlabel text-dim">{label}</div>
        {hint && <div className="text-[11.5px] leading-snug text-faint">{hint}</div>}
      </div>
      {choose}
      <div
        ref={setRow}
        className="flex flex-wrap gap-x-3 gap-y-4"
        data-ties-open={open || undefined}
      >
        {shown.map((t) => (
          <button
            key={t.mbid ?? t.name}
            type="button"
            // the library's by name, so their Library page and chosen picture follow; one the
            // library lacks by their MusicBrainz id where known, never a namesake (main's
            // relatedTies marks the library's only where the ids agree)
            onClick={() =>
              setLinerHold(
                t.inLibrary || !t.mbid ? { artist: t.name } : { artist: t.name, mbid: t.mbid },
              )
            }
            aria-label={`${t.name}${t.inLibrary ? ", in your library" : ""}`}
            {...{ [cardAttr]: t.name }}
            className={cx(
              "group flex shrink-0 items-start text-left motion-safe:active:scale-95 transition-transform",
              beside ? "w-[244px] flex-row gap-3" : "w-[76px] flex-col gap-1.5",
            )}
          >
            <TieFace
              name={t.name}
              image={t.image ?? null}
              inLibrary={t.inLibrary}
              namesake={t.namesake === true}
            />
            <span className={cx("flex min-w-0 flex-col gap-1", beside ? "flex-1 pt-1" : "w-full")}>
              <span
                className={cx(
                  "w-full text-[12px] leading-tight line-clamp-2 transition-colors",
                  t.inLibrary
                    ? "text-ink group-hover:text-accent"
                    : "text-faint group-hover:text-ink",
                )}
              >
                {t.name}
              </span>
              {t.line && (
                <span className="w-full text-[10.5px] leading-snug text-faint line-clamp-3">
                  {t.line}
                </span>
              )}
            </span>
          </button>
        ))}
      </div>
      {beyondRow > 0 && (
        <MoreLine
          open={open}
          onToggle={() => setOpen((o) => !o)}
          more={`Show ${beyondRow} more`}
          data-ties-more
        />
      )}
      {open && beyond > 0 && <div className="text-[11.5px] text-faint">{`And ${beyond} more`}</div>}
      {note}
    </section>
  );
}

/** A card's width, a card with its name and line beside the face, and the gap between them (the
 *  row's gap-x-3). */
const CARD_PX = 76;
const BESIDE_PX = 244;
const GAP_PX = 12;

/** A related artist's face, the same square in every section (a wider card's too): the app's own
 *  photo of them where it has one (lib/artistPictures, asking nothing), else the picture their
 *  answer brought, else the artist icon; dimmed and grey for one the library lacks. */
function TieFace({
  name,
  image,
  inLibrary,
  namesake,
}: {
  name: string;
  image: string | null;
  inLibrary: boolean;
  /** Another act by the name of one in the library, whose photo the app keeps by that name: never
   *  worn here. */
  namesake: boolean;
}): React.JSX.Element {
  const own = useArtistPicture(namesake ? null : name);
  return (
    <span
      className={cx(
        "relative block h-[76px] w-[76px] overflow-hidden rounded-[6px] ring-1 ring-edge2 bg-raised shadow-[0_6px_16px_rgb(0_0_0/0.28)] page-lift-small transition-[opacity,filter,box-shadow]",
        inLibrary
          ? "group-hover:ring-accent/60"
          : "grayscale opacity-[0.45] group-hover:opacity-70",
      )}
    >
      <ArtImage
        src={artSrc(own ?? image, 76)}
        lazy
        standIn
        portraitTop
        className="h-full w-full object-cover"
        fallback={
          <span className="grid h-full w-full place-items-center">
            <UserRound size={22} strokeWidth={1.5} className="text-faint" />
          </span>
        }
      />
    </span>
  );
}
