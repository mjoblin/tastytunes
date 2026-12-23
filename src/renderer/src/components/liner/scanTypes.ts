import type { ReleaseScan } from "@shared/model";

/** Whether an album's scans are more than its front cover (a back, booklet pages, a disc, a tray,
 *  or a scan the archive didn't type): only then is there a booklet to open on its own (0.18.0, a
 *  second screen's Booklet button; most albums' scans are the front alone, which read as the
 *  cover made large). */
export const beyondTheFront = (scans: readonly ReleaseScan[] | null | undefined): boolean =>
  (scans ?? []).some((s) => !(s.types.length === 1 && s.types[0] === "Front"));
