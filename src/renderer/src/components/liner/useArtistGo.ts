import { useStore } from "@/store";
import { useIndexPools } from "@/hooks/useIndexPools";
import { onDisplayPage } from "@/lib/onDisplayPage";
import { libraryHas, openArtist } from "@/lib/openArtist";

/**
 * WHERE AN ARTIST'S NAME LEADS FROM LINER NOTES: where it leads everywhere (lib/openArtist), their
 * Library page where the library has them, else their Liner Notes. On a second screen, which has no
 * artist pages of its own, always their Liner Notes.
 */
export function useArtistGo(): {
  /** Leads to the artist's page: the Library's, else their Liner Notes; by their id where it's
   *  known (always their Liner Notes then: a Library page by the name could be a namesake's). */
  go(name: string, mbid?: string | null): void;
  /** Whether the library has a page for them (never on a second screen). */
  has(name: string): boolean;
} {
  const page = onDisplayPage();
  const pools = useIndexPools(!page);
  const setLinerHold = useStore((s) => s.setLinerHold);
  const has = (name: string): boolean => !page && pools != null && libraryHas(pools, name);
  return {
    has,
    go: (name, mbid) => {
      if (mbid) setLinerHold({ artist: name, mbid });
      else if (page) setLinerHold({ artist: name });
      else void openArtist(name);
    },
  };
}
