import { useEffect, useRef, useState } from "react";
import { Activity, Check, Copy } from "lucide-react";
import { CloseButton } from "@/components/controls/CloseButton";
import type { MediaInfoTarget, MediaNode } from "@shared/model";
import { audioAnalysisKey, playingFacts } from "@shared/model";
import { tt } from "@/api";
import { useStore } from "@/store";
import { deriveNowPlaying, cx } from "@/lib/format";
import { nowPlayingInfoTarget } from "@/lib/mediaInfo";
import { usePanelWidth } from "@/hooks/usePanelWidth";
import { PanelResizeHandle } from "@/components/controls/PanelResizeHandle";
import { HeaderChip } from "@/components/chrome/Chrome";
import {
  InfoSections,
  Section,
  sourceRows,
  streamRows,
  trackFormatRows,
} from "@/components/media/InfoRows";
import { Waveform } from "@/components/media/Waveform";
import {
  usePlayingDr,
  usePlayingLoudness,
  usePlayingMeasured,
} from "@/components/media/waveformAnalysis";
import { SIDE_PANEL } from "@/components/chrome/Overlay";

/**
 * THE STREAM DRAWER ON NOW PLAYING (0.18.0; the context drawer before it): what the streamer is
 * playing, for every source, radio and cast included: what the streamer reports of the stream, the
 * file's format with its measures, and where it comes from, with the file's waveform first for
 * indexed local media. It shares its row builders with the Info modal (InfoRows). The drawer's
 * Artist, Album and Track tabs went to the Liner Notes screen, which holds all of them and more
 * (the track's title on Now Playing opens it). Same shell as the lyrics drawer; the two are
 * mutually exclusive (the store's setters enforce it). Its one lookup is local.
 */
export function StreamPanel({ className }: { className?: string }): React.JSX.Element {
  const playingDr = usePlayingDr();
  const playingLoud = usePlayingLoudness();
  const playingMeasured = usePlayingMeasured();
  const playState = useStore((s) => s.playState);
  const nowPlaying = useStore((s) => s.nowPlaying);
  const setStreamOpen = useStore((s) => s.setStreamOpen);
  const meta = deriveNowPlaying(playState, nowPlaying);
  const { width, dragging, snapped, handleProps } = usePanelWidth();

  const [streamTarget, setStreamTarget] = useState<MediaInfoTarget | null>(null);
  // a disc's twin in the library (lib/mediaInfo): its waveform and measures, never its file facts
  const [discTwin, setDiscTwin] = useState<MediaNode | null>(null);
  const [copied, setCopied] = useState(false);
  // The lookup keys on the track's identity, not the playState object: play_state pushes every
  // position tick and the drawer must not re-derive per second. The refs hand the effect the
  // freshest push when it does run.
  const playStateRef = useRef(playState);
  playStateRef.current = playState;
  const nowPlayingRef = useRef(nowPlaying);
  nowPlayingRef.current = nowPlaying;
  const streamKey = `${meta.title ?? ""}|${meta.subtitle ?? ""}|${meta.album ?? ""}|${playState?.metadata?.station ?? ""}`;

  // which file of those names (usePlayingFileRef's rule): its length, rate and depth land after the
  // title, and the library is asked again as they do, what is shown staying until it answers
  const factsKey = JSON.stringify(playingFacts(playState?.metadata));
  const foundFor = useRef<string | null>(null);

  useEffect(() => {
    const built = nowPlayingInfoTarget(playStateRef.current, nowPlayingRef.current);
    if (!built) {
      foundFor.current = null;
      setStreamTarget(null);
      return;
    }
    // Stream facts land at once; for local media the library node joins when
    // the (local, unmetered) content lookup answers — the modal's pattern.
    if (foundFor.current !== streamKey) {
      foundFor.current = null;
      setStreamTarget(built.target);
      setDiscTwin(null);
    } else if (built.target.node.durationSecs == null) return;
    if (!built.localQuery) return;
    let stale = false;
    const disc = built.localQuery.durationSecs != null;
    void tt
      .mediaNodeInfo(built.localQuery, "show")
      .then((found) => {
        if (stale || !found) return;
        foundFor.current = streamKey;
        // a disc stays the disc: the library file is not what plays (its format and its server
        // are not the stream's), so only its waveform and measures are borrowed, and said so
        if (disc) {
          setDiscTwin(found.node);
          return;
        }
        setStreamTarget({
          ...found,
          stream: built.target.stream,
          node: { ...found.node, artUrl: found.node.artUrl ?? built.target.node.artUrl },
        });
      })
      .catch(() => {});
    return () => {
      stale = true;
    };
  }, [streamKey, factsKey]);

  return (
    <aside data-side-panel style={{ width }} className={cx(SIDE_PANEL, className)}>
      <PanelResizeHandle dragging={dragging} snapped={snapped} handleProps={handleProps} />
      <div className="flex items-center justify-between px-6 pt-5 pb-3">
        <div className="microlabel text-ink/80 flex items-center gap-2">
          <Activity size={13} />
          Stream
        </div>
        {/* the one close every panel uses (controls/CloseButton, 0.18.0) */}
        <CloseButton onClick={() => setStreamOpen(false)} label="Close Stream" size={15} />
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto px-6 pb-4">
        {!streamTarget && <div className="text-[13px] text-faint pt-2">Nothing is playing.</div>}
        {streamTarget && (
          <div className="space-y-5 py-1" data-stream-tab>
            {/* the waveform, from the file's own bytes, for indexed local media only, first: the
                drawer's one picture leads and the facts follow (the waveform lives directly
                beneath the art wherever a track is studied) */}
            {streamTarget.node.serverUdn && streamTarget.node.id && (
              <Waveform
                serverUdn={streamTarget.node.serverUdn}
                objectId={streamTarget.node.id}
                contentKey={audioAnalysisKey(streamTarget.node)}
              />
            )}
            {discTwin?.serverUdn && discTwin.id && (
              <div data-disc-twin>
                <Waveform
                  serverUdn={discTwin.serverUdn}
                  objectId={discTwin.id}
                  contentKey={audioAnalysisKey(discTwin)}
                />
                <div className="mt-1.5 text-[11.5px] text-faint">
                  Measured from the same track in your library.
                </div>
              </div>
            )}
            <InfoSections>
              <Section
                title="Stream"
                rows={streamTarget.stream ? streamRows(streamTarget.stream) : []}
              />
              <Section
                title="Format"
                rows={trackFormatRows(streamTarget.node, playingDr, playingLoud, playingMeasured)}
              />
              <Section
                title="Source"
                rows={sourceRows(
                  streamTarget.node,
                  streamTarget.serverName ?? null,
                  streamTarget.serverProfile,
                )}
              />
            </InfoSections>
          </div>
        )}
      </div>

      {streamTarget && (
        <div className="px-6 py-3 border-t border-edge flex flex-wrap items-center gap-x-4 gap-y-2">
          <HeaderChip
            onClick={() => {
              void navigator.clipboard
                .writeText(
                  JSON.stringify({ node: streamTarget.node, stream: streamTarget.stream }, null, 2),
                )
                .then(() => {
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1500);
                });
            }}
            className="microlabel flex items-center gap-1.5 px-2.5 py-1.5 motion-safe:active:scale-90"
          >
            {copied ? <Check size={10} /> : <Copy size={10} />}
            {copied ? "copied" : "copy as json"}
          </HeaderChip>
        </div>
      )}
    </aside>
  );
}
