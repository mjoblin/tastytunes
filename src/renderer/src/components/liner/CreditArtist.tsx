import type { CreditArtist } from "@shared/model";
import { tt } from "@/api";
import { useStore } from "@/store";
import { andList } from "@/lib/libraryAway";
import { useSettledAsk } from "./useSettledAsk";
import type { LinerSubject } from "./useLinerSubject";

/**
 * WHO THE ARTIST TAB IS ABOUT ON A SHARED CREDIT (0.18.0-rc.4): a track several names are credited
 * on ("ISOxo & Brutalismus 3000" on ISOxo's album) is about the artist main finds for the credit
 * on the playing album (lookups/artistInfo creditArtist), every part of the tab asking by that one
 * name. Undefined while it is asked (nothing had before), null for a credit of one artist or one
 * main couldn't settle, the credit's own name then standing. Not asked for an artist held by their
 * MusicBrainz id: they are who the tab is about.
 */
export function useCreditArtist(
  subject: LinerSubject,
  credit: string | null,
  mbid: string | null,
): CreditArtist | null | undefined {
  const album = subject.album?.trim() || null;
  return useSettledAsk<CreditArtist>(
    "credit-artist",
    subject,
    credit && !mbid ? `${credit}\u0000${album ?? ""}` : null,
    () => tt.creditArtist(credit ?? "", album),
  );
}

/** The track's other artists under the Artist tab's name: "On this track with Brutalismus 3000",
 *  each name holding the screen on their Artist tab, found by their name as the credit writes it
 *  (as the tab found the track's own artist). */
export function AlongsideLine({ names }: { names: string[] }): React.JSX.Element | null {
  const setLinerHold = useStore((s) => s.setLinerHold);
  if (names.length === 0) return null;
  const links = names.map((name) => (
    <button
      key={name}
      type="button"
      data-liner-alongside-name={name}
      aria-label={`Liner Notes for ${name}`}
      onClick={(e) => {
        e.stopPropagation();
        setLinerHold({ artist: name });
      }}
      className="text-dim hover:text-ink hover:underline decoration-accent/50 underline-offset-2 [-webkit-tap-highlight-color:transparent]"
    >
      {name}
    </button>
  ));
  // the names laid out as andList writes them: "A", "A and B", "A, B and C"
  const joined = links.flatMap((link, i) =>
    i === 0 ? [link] : [i === links.length - 1 ? " and " : ", ", link],
  );
  return (
    <p className="mt-1 text-[14px] text-faint" data-liner-alongside={andList(names)}>
      On this track with {joined}
    </p>
  );
}
