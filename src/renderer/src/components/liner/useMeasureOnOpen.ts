import { onDisplayPage } from "@/lib/onDisplayPage";
import { useEffect, useMemo } from "react";
import { audioAnalysisKey, usbServer, type TrackOnCopy } from "@shared/model";
import { tt } from "@/api";
import { useStore } from "@/store";
import { copyId } from "@/lib/albumIdentity";
import { analyzeAlbum, analyzedKeys } from "@/lib/audioAnalysis";
import { useAlbumAnalyzing } from "@/lib/albumOnPlay";
import { TRACK_SETTLE_MS } from "@/components/notes/useNotes";

/** The album copies whose measuring this screen started this session: opening one again never
 *  starts it twice (a track that can't be read stays unmeasured). */
const started = new Set<string>();

/**
 * ANALYSIS ON OPENING (0.18.0, Liner Notes step 2): an album is measured as it plays (the pass
 * while it plays, lib/albumOnPlay); opening its notes starts the same work for one that isn't
 * being measured, the sweep Analyze audio runs (lib/audioAnalysis analyzeAlbum), so every figure
 * of the screen arrives, each as its track is measured. Only with waveforms on, for a copy with a
 * track not measured yet, never on the streamer's own USB drive (out of reach), and once a copy a
 * session. Returns how far the measuring has got, for the leaf to say.
 */
export function useMeasureOnOpen(
  copy: TrackOnCopy | null,
  /** The subject has stood long enough (useSubjectSettled): a skip, or late play facts naming
   *  another copy for a moment, never starts a whole album's sweep. */
  settled = true,
): { at: number; of: number } | null {
  const waveforms = useStore((s) => s.settings.waveforms);
  const analyzing = useAlbumAnalyzing();
  const keys = useMemo(() => copy?.tracks.map((t) => audioAnalysisKey(t)) ?? [], [copy]);
  const progress = copy ? analyzing(copy.album) : null;
  const key = copyId(copy);
  const udn = copy?.album.serverUdn ?? null;
  const busy = progress != null;
  useEffect(() => {
    // never from a second screen: it can't browse a library to measure from (the window measures
    // as an album plays), and the ask belongs where the sweep can run
    if (onDisplayPage()) return;
    if (!settled || !waveforms || !copy || !key || !udn || busy || started.has(key)) return;
    // the copy must stand a moment: a play's rate and depth can arrive after its title, naming the
    // other copy of the album until they do
    const timer = window.setTimeout(() => {
      if (started.has(key)) return;
      started.add(key);
      void (async () => {
        // what main holds already, read as the screen decides (never a decode)
        if ((await analyzedKeys(keys)).length >= keys.length) return;
        const servers = await tt.mediaServers().catch(() => []);
        const server = servers.find((s) => s.udn === udn);
        if (server && usbServer(server)) return;
        await analyzeAlbum(copy.album, udn, []).catch(() => null);
      })();
    }, TRACK_SETTLE_MS);
    return () => window.clearTimeout(timer);
  }, [settled, waveforms, copy, key, udn, busy, keys]);
  return progress;
}
