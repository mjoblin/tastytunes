import { useEffect, useState } from "react";
import { tt } from "@/api";
import { onDisplayPage } from "@/lib/onDisplayPage";

/**
 * Whether the reader's own fanart.tv key or Discogs token is saved (the secrets store's status,
 * never the value), for the Liner Notes hints that ask for one (components/liner/LinerHint).
 * Undefined while asked, and always on a second screen, which can't read the store and doesn't
 * show those hints.
 */
export function useKeySaved(which: "fanartKey" | "discogsToken"): boolean | undefined {
  const page = onDisplayPage();
  const [saved, setSaved] = useState<boolean | undefined>(undefined);
  useEffect(() => {
    if (page) return;
    let live = true;
    void tt
      .secretsStatus()
      .then((s) => {
        if (live) setSaved(s[which].saved);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [page, which]);
  return saved;
}
