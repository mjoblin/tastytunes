import { IPC } from "@shared/ipc";
import { unhurried } from "@shared/model";
import {
  broadcastAlbumDrs,
  broadcastAnalysisStats,
  broadcastSettings,
  tellScreensMeasured,
} from "../app/broadcast";
import { displayServer } from "../app/display";
import { streamerHost } from "../app/runtime";
import { getSettings, updateSettings } from "../data/persist";
import {
  albumDrMap,
  albumDrPut,
  audioAnalysisGet,
  audioAnalysisPut,
  audioDrMany,
  audioStatsMany,
  audioLoudMany,
  refreshAnalysisSummaries,
  recordAlbumDrsFromTracks,
} from "../lookups/audioAnalysis";
import { pools } from "../media/mediaIndex";
import { audioRes, audioResUrl } from "../media/upnpBrowser";
import { windowsGone } from "../app/crashReload";
import { windowAnalyzing } from "../app/analysisRuns";
import { loggedFetch } from "../netlog";
import { closeAudioStream, openAudioStream, readAudioStream } from "../media/audioStream";
import { handle } from "../app/guard";

/**
 * THE LARGEST FILE THE ANALYSIS READS (0.12.0: 24/192 FLACs past about
 * 5:40 had no waveform). The renderer decodes the whole file at its native rate, so a file costs
 * its own size again as samples (a 6-minute 24/192 track is about 525 MB of them); the cap is a
 * memory bound. It was 256 MiB, with the renderer holding three copies of the file and main two.
 * With those copies gone, 512 MiB (about 11 minutes of 24/192 music, 22 of 24/96) costs about
 * what 256 MiB did, measured 2026-10-17 on 24/192 FLACs: a 507 MB file raised the window's
 * process by 2.2 GB and main's by 0.6 GB, where the old code took 2.0 GB and 0.7 GB for a 249 MB
 * one. The streaming decoder (0.14.0) retires the cap.
 * TASTYTUNES_ANALYSIS_MAX_BYTES lets a harness set it small.
 */
const ANALYSIS_MAX_BYTES =
  Number(process.env["TASTYTUNES_ANALYSIS_MAX_BYTES"]) || 512 * 1024 * 1024;

/**
 * THE LONGEST FILE A WHOLE DECODE TAKES (0.16.0). The file's size bounds a lossless file's
 * samples (about its own size again), never a lossy one's: an MP3 is a tenth of its samples, so a
 * one-hour MP3 under the size cap decodes to about 1.3 GB of them and a two-hour mix to 2.5 GB,
 * and the window holds about twice that while it decodes, as soon as the track plays. If the
 * window dies it reloads onto the same track and starts again. The samples a decode would make
 * (32-bit, at the file's own rate, every channel) are estimated from what the server says of the
 * track before a byte is fetched, and past this the file is refused by its length; one handed
 * out before a window stopped is not handed out again this session.
 */
const DECODED_MAX_BYTES = 1024 * 1024 * 1024;
/** How long an unhurried whole-file read waits for the server's next bytes before giving up. */
const PACED_IDLE_MS = 30_000;
const handedOut = new Map<string, number>();

// whether this session has asked for the summaries made before tempo and key to be remade
let summariesRefreshed = false;

/** Audio analysis: a track's bytes for the decode, and the stored analyses and album DR. (Split out of index.ts's registerIpc in the 0.11.0 sweep.) */
export function registerAudioIpc(): void {
  // One track's audio bytes for the renderer's analysis decode: a read-only GET against the
  // LOCAL media server, capped (ANALYSIS_MAX_BYTES), refused by its length before a byte of it
  // is downloaded and by a running count when the server sends none, so a file past the cap
  // costs nothing and the renderer can say why it has no waveform.
  // THE EVIDENCE the playback bar keys its taller geometry on (settings.waveformSeen), set once:
  // a track's file opened for measuring, or an analysis served (stored or read back). Since
  // 0.14.0 a waveform draws while its file is measured, so waiting for the stored analysis let
  // the seek strip grow for the first wave and the bar a moment later, two steps on a first run;
  // the file opening comes before any wave, so the bar grows once.
  const noteWaveformSeen = (): void => {
    if (getSettings().waveformSeen) return;
    broadcastSettings(updateSettings({ waveformSeen: true }));
  };
  handle(IPC.expTrackAudio, async (_e, serverUdn: string, objectId: string, opts?: unknown) => {
    // unhurried (shared/model): a measuring nobody is waiting on reads no faster than the pace,
    // and is given up only when the server stops sending, not after a fixed two minutes
    const paced =
      typeof opts === "object" && opts != null && (opts as { pace?: unknown }).pace === true;
    const host = streamerHost();
    if (!host || typeof serverUdn !== "string" || typeof objectId !== "string") return null;
    const res0 = await audioRes(host, serverUdn, objectId);
    if (!res0) return null;
    const { url } = res0;
    if (res0.secs != null) {
      const perSec = (res0.rate ?? 48_000) * (res0.channels ?? 2) * 4;
      if (res0.secs * perSec > DECODED_MAX_BYTES)
        return { tooLong: { secs: res0.secs, maxSecs: Math.floor(DECODED_MAX_BYTES / perSec) } };
    }
    // a file whose decode a window stopped during is not tried again this session (a reload lands
    // on the same playing track, and would decode it again)
    const key = `${serverUdn}|${objectId}`;
    const at = handedOut.get(key);
    if (at != null && windowsGone() > at) return null;
    handedOut.delete(key);
    handedOut.set(key, windowsGone());
    if (handedOut.size > 500) handedOut.delete(handedOut.keys().next().value as string);
    try {
      const quiet = new AbortController();
      let idle: NodeJS.Timeout | null = null;
      const stillSending = (): void => {
        if (idle) clearTimeout(idle);
        idle = setTimeout(() => quiet.abort(), PACED_IDLE_MS);
      };
      if (paced) stillSending();
      const res = await loggedFetch("media-audio", url, {
        signal: paced ? quiet.signal : AbortSignal.timeout(120_000),
      });
      if (!res.ok || !res.body) return null;
      const declared = Number(res.headers.get("content-length") ?? 0);
      const tooLarge = (bytes: number) => ({ tooLarge: { bytes, maxBytes: ANALYSIS_MAX_BYTES } });
      if (declared > ANALYSIS_MAX_BYTES) {
        void res.body.cancel();
        return tooLarge(declared);
      }
      noteWaveformSeen();
      // one buffer the size the server declared (no second copy on the way to the renderer);
      // chunks gathered only when it declared none, or more arrived than it said
      const reader = res.body.getReader();
      const due = paced ? unhurried() : null;
      let out: Buffer | null = declared > 0 ? Buffer.allocUnsafe(declared) : null;
      let chunks: Uint8Array[] = [];
      let total = 0;
      for (;;) {
        // a fetch body's chunks are bytes; node's typings leave the stream's element untyped
        const { done, value } = (await reader.read()) as { done: boolean; value?: Uint8Array };
        if (done || !value) break;
        if (total + value.byteLength > ANALYSIS_MAX_BYTES) {
          await reader.cancel();
          return tooLarge(total + value.byteLength);
        }
        if (out && total + value.byteLength > out.byteLength) {
          chunks = [out.subarray(0, total)];
          out = null;
        }
        if (out) out.set(value, total);
        else chunks.push(value);
        total += value.byteLength;
        if (due) {
          const wait = due(value.byteLength);
          if (wait > 0) await new Promise((r) => setTimeout(r, wait));
          stillSending();
        }
      }
      if (idle) clearTimeout(idle);
      return out ? out.subarray(0, total) : Buffer.concat(chunks, total);
    } catch {
      return null;
    }
  });
  // A TRACK'S FILE IN PIECES (0.14.0, analysis with no size limit): FLAC, WAV and AIFF are
  // measured as they arrive (main/media/audioStream), so no cap applies; the whole-file fetch
  // above stays for the formats only a whole-file decode reads (MP3, AAC, Ogg)
  handle(IPC.audioStreamOpen, async (_e, serverUdn: unknown, objectId: unknown) => {
    const host = streamerHost();
    if (!host || typeof serverUdn !== "string" || typeof objectId !== "string") return null;
    const url = await audioResUrl(host, serverUdn, objectId, { analysis: true });
    const stream = url ? await openAudioStream(url) : null;
    if (stream && "id" in stream) noteWaveformSeen();
    return stream;
  });
  handle(IPC.audioStreamRead, (_e, id: unknown) =>
    typeof id === "number" ? readAudioStream(id) : { error: "closed" as const },
  );
  handle(IPC.audioStreamClose, (_e, id: unknown) => {
    if (typeof id === "number") closeAudioStream(id);
  });
  // EXPERIMENT (0.7 exploration): the persisted analysis stores — content-
  // keyed track analyses and the album-DR map (lookups/audioAnalysis holds
  // the shape guards; the store is a cache, never truth).
  handle(IPC.audioAnalysisGet, (_e, key: unknown) => {
    const hit = typeof key === "string" ? audioAnalysisGet(key) : null;
    if (hit) noteWaveformSeen();
    return hit;
  });
  handle(IPC.audioAnalysisPut, (_e, key: unknown, analysis: unknown) => {
    if (typeof key !== "string") return;
    audioAnalysisPut(key, analysis);
    noteWaveformSeen();
    // a page on another screen showing this track draws it now, not from the next track, and
    // every screen reads its rows' measured facts again (its Liner Notes' DRs and lines)
    displayServer.analysisStored(key);
    tellScreensMeasured();
    // the album this track completes, if it does, gets its DR (as the sweep would give it),
    // and every window hears it
    broadcastAlbumDrs(recordAlbumDrsFromTracks(pools(), key));
  });
  // the window's analysis queue, for an agent's export (app/analysisRuns)
  handle(IPC.analyzingAlbums, (_e, albums: unknown) => windowAnalyzing(albums));
  // albums completed track by track before 2026-10-12 (or while the app was elsewhere)
  handle(IPC.albumDrMap, () => {
    broadcastAlbumDrs(recordAlbumDrsFromTracks(pools()));
    return albumDrMap();
  });
  handle(IPC.audioDrMany, (_e, keys: unknown) =>
    Array.isArray(keys) ? audioDrMany(keys.filter((k): k is string => typeof k === "string")) : {},
  );
  handle(IPC.audioStatsMany, (_e, keys: unknown) => {
    // the first read of a session remakes, in the background, the summaries made before tempo
    // and key were in them, and the rows read again once it has (0.12.0)
    if (!summariesRefreshed) {
      summariesRefreshed = true;
      void refreshAnalysisSummaries().then((n) => {
        if (n > 0) broadcastAnalysisStats();
      });
    }
    return Array.isArray(keys)
      ? audioStatsMany(keys.filter((k): k is string => typeof k === "string"))
      : {};
  });
  handle(IPC.audioLoudMany, (_e, keys: unknown) =>
    Array.isArray(keys)
      ? audioLoudMany(keys.filter((k): k is string => typeof k === "string"))
      : {},
  );
  handle(IPC.albumDrPut, (_e, key: unknown, entry: unknown) => {
    if (typeof key === "string") albumDrPut(key, entry);
  });
}
