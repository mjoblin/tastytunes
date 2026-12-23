import { useEffect, useState } from "react";
import { tt } from "@/api";

/**
 * Whether the reader's own fanart.tv key or Discogs token is saved (yes or no, never the value
 * nor how it ends), for the Liner Notes hints that ask for one (components/liner/LinerHint).
 * Undefined while asked. A second screen asks the app too (0.18.0-rc.2, the keysSaved page read),
 * so its hints say where the key is added: in TastyTunes on the computer.
 */
export function useKeySaved(which: "fanartKey" | "discogsToken"): boolean | undefined {
  const [saved, setSaved] = useState<boolean | undefined>(undefined);
  useEffect(() => {
    let live = true;
    void tt
      .keysSaved()
      .then((s) => {
        if (live) setSaved(s[which]);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [which]);
  return saved;
}
