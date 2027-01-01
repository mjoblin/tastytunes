import type { CreditArtist } from "@shared/model";
import { tt } from "@/api";
import { useStore } from "@/store";
import { creditParts } from "@shared/credits";
import { plainKey } from "@shared/keys";
import { listed } from "@shared/listed";
import { artistHad, artistKey } from "@/lib/artistAnswers";
import { useSettledAsk } from "./useSettledAsk";
import type { LinerSubject } from "./useLinerSubject";

/** Whether a credit is known to be one artist's with nothing asked: it names no one else, or
 *  MusicBrainz knows an artist by the whole of it ("Simon & Garfunkel"), whose notes were had
 *  before. A featured credit's notes are had under its lead's name, so they never say so. */
export const oneArtist = (credit: string): boolean =>
  creditParts(credit).length < 2 ||
  plainKey(artistHad(artistKey(credit, null))?.name) === plainKey(credit);

/**
 * WHO THE ARTIST TAB IS ABOUT ON A SHARED CREDIT (0.18.0-rc.4): a track several names are credited
 * on ("ISOxo & Brutalismus 3000" on ISOxo's album) is about the artist main finds for the credit
 * on the playing album (lookups/artistInfo creditArtist), every part of the tab asking by that one
 * name. Undefined while it is asked (nothing had before), null for a credit of one artist or one
 * main couldn't settle, the credit's own name then standing. Not asked for an artist held by their
 * MusicBrainz id: they are who the tab is about. Nor for a credit that is one artist's (oneArtist):
 * every tab waited on that answer, which is null and so never had before (lib/rememberedAnswers), and
 * back on the music an artist's discography came in again each time, their library's albums first.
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
    credit && !mbid && !oneArtist(credit) ? `${credit}\u0000${album ?? ""}` : null,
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
  // the names laid out as listed writes them: "A", "A and B", "A, B and C"
  const joined = links.flatMap((link, i) =>
    i === 0 ? [link] : [i === links.length - 1 ? " and " : ", ", link],
  );
  return (
    <p className="mt-1 text-[14px] text-faint" data-liner-alongside={listed(names)}>
      On this track with {joined}
    </p>
  );
}
