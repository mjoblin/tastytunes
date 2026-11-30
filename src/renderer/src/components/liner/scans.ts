import { useEffect, useState } from "react";
import type { ReleaseScan } from "@shared/model";
import { tt } from "@/api";
import { FACT_SEP } from "@/lib/mediaFacts";

/** A scan from the archive through the app's one picture path (main fetches it, the requests
 *  console logs it), as a data URL; null while it comes or when it can't. */
export function useScanPicture(url: string | null): string | null {
  const [got, setGot] = useState<{ url: string; data: string | null } | null>(null);
  useEffect(() => {
    if (!url) return;
    let stale = false;
    void tt
      .fetchArt(url)
      .then((r) => {
        if (!stale) setGot({ url, data: r?.dataUrl ?? null });
      })
      .catch(() => {
        if (!stale) setGot({ url, data: null });
      });
    return () => {
      stale = true;
    };
  }, [url]);
  return got && got.url === url ? got.data : null;
}

/** A scan's name: its first type, and the archive's comment when it has one ("Booklet · page 4"). */
export const scanName = (s: ReleaseScan): string =>
  [s.types[0] ?? "Scan", s.comment].filter(Boolean).join(FACT_SEP);
