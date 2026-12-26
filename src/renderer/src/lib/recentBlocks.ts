import type { RecentTrack } from "@shared/model";
import { fmtDayBucket } from "@/lib/format";

/**
 * THE RECENT LIST IN GROUPS (from History's Recent, 0.20.0, for a second screen's Search too): the
 * newest-first log as sessions (a station, AirPlay) and lone tracks, under the days they were
 * played.
 */

export interface RecentBlock {
  session: string | null;
  /** Newest-first, songless rows already hidden when the block has real songs. */
  entries: RecentTrack[];
  id: string;
}

/** Partition the newest-first log into session blocks, hiding songless noise. */
export function buildBlocks(recents: readonly RecentTrack[]): RecentBlock[] {
  const blocks: RecentBlock[] = [];
  for (const e of recents) {
    const last = blocks[blocks.length - 1];
    // Only continuous sessions (non-null session) absorb consecutive entries;
    // discrete queued tracks (session null) each stand alone.
    if (last && last.session != null && last.session === e.session) last.entries.push(e);
    else blocks.push({ session: e.session, entries: [e], id: "" });
  }
  for (const b of blocks) {
    const hasSong = b.entries.some((e) => e.title != null);
    b.entries = hasSong ? b.entries.filter((e) => e.title != null) : [b.entries[0]];
    b.id = `${b.session ?? "d"}@${b.entries[b.entries.length - 1].at}`;
  }
  return blocks;
}

/** The blocks under the day each one's newest entry was played, newest day first. */
export function byDay(
  blocks: readonly RecentBlock[],
  now: number,
): Array<{ label: string; blocks: RecentBlock[] }> {
  const days: Array<{ label: string; blocks: RecentBlock[] }> = [];
  for (const b of blocks) {
    const label = fmtDayBucket(b.entries[0].at, now);
    const last = days[days.length - 1];
    if (last && last.label === label) last.blocks.push(b);
    else days.push({ label, blocks: [b] });
  }
  return days;
}

/** An entry's song in one line: a station's as it sent it, else the title and the artist. */
export const songText = (e: RecentTrack): string | null =>
  e.isRadio ? e.title : [e.title, e.artist].filter(Boolean).join(" — ") || null;
