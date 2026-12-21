import { useEffect, useState } from "react";
import type { ReleaseScan } from "@shared/model";
import { tt } from "@/api";
import { FACT_SEP } from "@/lib/mediaFacts";
import { Lru, keptLookup } from "@/lib/lru";

/**
 * THE SCANS ASKED FOR, KEPT A WHILE (0.18.0-rc.2): the booklet reader asks for the pages around
 * its spread before they are turned to (preloadScans), so a turn finds them here and shows them at
 * once; each page had been fetched only as it was turned to, a spinner on every turn. Main keeps no
 * copy of a picture it fetched, so the kept one is the renderer's. A page is the archive's 1200px
 * picture, a few hundred KB as a data URL: twelve hold the spread, the two ahead and the one behind
 * with room, and the stage's scan beside them.
 */
const kept = new Lru<string, Promise<string | null>>(12);
/** Each kept ask's picture once it came, so a page already here is drawn on its first render. */
const came = new WeakMap<Promise<string | null>, string>();

/** A scan from the archive through the app's one picture path (main fetches it, the requests
 *  console logs it), decoded ahead so it shows without a pause; one ask shared, a miss let go. */
function scanPicture(url: string): Promise<string | null> {
  const asked = keptLookup(kept, url, async () => {
    const data = (await tt.fetchArt(url))?.dataUrl ?? null;
    if (data && typeof Image === "function") {
      const img = new Image();
      img.src = data;
      await img.decode().catch(() => {});
    }
    return data;
  });
  void asked.then((data) => {
    if (data) came.set(asked, data);
  });
  return asked;
}

/** The picture of a scan already here, or undefined. */
export function scanReady(url: string): string | undefined {
  const asked = kept.peek(url);
  return asked ? came.get(asked) : undefined;
}

/** The scans asked for ahead of being shown; how many came. */
export async function preloadScans(urls: readonly string[]): Promise<number> {
  const got = await Promise.all(urls.map((u) => scanPicture(u)));
  return got.filter(Boolean).length;
}

/** What a scan is as it is drawn: its picture as a data URL, "coming", or "failed" (the archive
 *  didn't answer, or has it no more), which had looked the same as coming, a spinner for good. */
export type ScanPicture = { src: string } | "coming" | "failed";

/** A scan's picture, at once when it is already here. */
export function useScanPicture(url: string | null): ScanPicture {
  const [got, setGot] = useState<{ url: string; data: string | null } | null>(null);
  const ready = url ? scanReady(url) : undefined;
  useEffect(() => {
    if (!url) return;
    let stale = false;
    void scanPicture(url).then((data) => {
      if (!stale) setGot({ url, data });
    });
    return () => {
      stale = true;
    };
  }, [url]);
  const src = ready ?? (got?.url === url ? got?.data : undefined);
  return src ? { src } : src === null && url ? "failed" : "coming";
}

/** What stands where a scan couldn't be had. */
export const SCAN_FAILED = "Couldn't load this scan.";

/** A scan's name: its first type, and the archive's comment when it has one ("Booklet · page 4"). */
export const scanName = (s: ReleaseScan): string =>
  [s.types[0] ?? "Scan", s.comment].filter(Boolean).join(FACT_SEP);
