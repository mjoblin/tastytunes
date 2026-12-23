import type { TrackOnCopy } from "@shared/model";
import { tt } from "@/api";
import { useStore } from "@/store";
import { copyId } from "@/lib/albumIdentity";
import type { LinerSubject } from "./useLinerSubject";
import { releaseRefOf } from "./useLinerRecord";
import { useSettledAsk } from "./useSettledAsk";

/**
 * A COPY'S DISC ART (0.18.0, step 6, with a fanart.tv key): the disc's label, cut out, for its
 * matched album, one home for the Album tab's sleeve and the Gallery's. Asked once the album has
 * settled; null with no key, no match or none at fanart.tv.
 */
export function useDiscArt(subject: LinerSubject | null, copy: TrackOnCopy | null): string | null {
  const notesOn = useStore((s) => s.settings.artistInfo);
  const key = notesOn && subject ? copyId(copy) : null;
  return (
    useSettledAsk<string>("disc-art", subject, key, () => {
      const ref = subject ? releaseRefOf(subject, copy) : null;
      return ref ? tt.albumDiscArt(ref) : Promise.resolve(null);
    }) ?? null
  );
}

/** An artist's backdrop at fanart.tv, with who holds its copyright when known: the Gallery's
 *  artist moment, where no Commons photo with its credit is. Asked once the subject has settled. */
export function useArtistBackdrop(
  subject: LinerSubject | null,
  name: string | null,
  /** A person held by their MusicBrainz id: asked by it, kept apart from the name's. */
  mbid: string | null = null,
): { url: string; credit: string | null } | null {
  const notesOn = useStore((s) => s.settings.artistInfo);
  const key = notesOn && name ? (mbid ? `${name}\u0000${mbid}` : name) : null;
  return (
    useSettledAsk("artist-backdrop", subject, key, () => tt.artistBackdrop(name ?? "", mbid)) ??
    null
  );
}
