import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, ExternalLink, Search } from "lucide-react";
import {
  STREAMING_NAMES,
  streamingPlaces,
  type StreamingPlace,
  type StreamingSubject,
} from "@shared/streaming";
import { tt } from "@/api";
import { cx } from "@/lib/format";
import { HeaderChip } from "@/components/chrome/Chrome";
import { PopoverCard } from "@/components/chrome/Overlay";

/**
 * OPEN IN A STREAMING SERVICE (0.20.0, shared/streaming): the four services as a menu's rows, for
 * the chip among Liner Notes' links and for the menus of what no library has (components/media/
 * RowMenu). Each row's mark says what it opens: a link out for its page there, a magnifier for a
 * search, as the YouTube chip's do. The rows stand at once and take their marks when MusicBrainz
 * has answered; one clicked before that waits for it a moment, then opens the best known.
 */
const WAIT_MS = 2500;

export const MENU_ROW =
  "w-full px-2.5 py-1.5 rounded-lg text-left text-[13px] text-dim hover:text-ink hover:bg-veil transition-colors";

/** Where the services have it, asked as the rows open; the searches until then, and when the ask
 *  fails. */
function useStreamingPlaces(subject: StreamingSubject): {
  places: StreamingPlace[];
  settled: boolean;
  /** The answer, or what is known once the wait is up. */
  best(): Promise<StreamingPlace[]>;
} {
  const { kind, artist, title, id, edition } = subject;
  const searches = useMemo(
    () =>
      streamingPlaces({ kind, artist, title, id }, [], new Intl.Locale(navigator.language).region),
    [kind, artist, title, id],
  );
  const [found, setFound] = useState<StreamingPlace[] | null>(null);
  const asked = useRef<Promise<StreamingPlace[]>>(Promise.resolve(searches));
  useEffect(() => {
    let gone = false;
    setFound(null);
    const p = tt.streamingPlaces({ kind, artist, title, id, edition }).catch(() => searches);
    asked.current = p;
    void p.then((got) => {
      if (!gone) setFound(got);
    });
    return () => {
      gone = true;
    };
  }, [kind, artist, title, id, edition, searches]);
  return {
    places: found ?? searches,
    settled: found != null,
    best: () =>
      Promise.race([
        asked.current,
        new Promise<StreamingPlace[]>((r) => setTimeout(() => r(searches), WAIT_MS)),
      ]),
  };
}

export function StreamingRows({
  subject,
  onClose,
}: {
  subject: StreamingSubject;
  onClose(): void;
}): React.JSX.Element {
  const { places, settled, best } = useStreamingPlaces(subject);
  const [waiting, setWaiting] = useState<StreamingPlace["service"] | null>(null);
  // closed while a click waits: nothing opens after it
  const open = useRef(true);
  useEffect(() => {
    open.current = true;
    return () => {
      open.current = false;
    };
  }, []);
  const go = async (service: StreamingPlace["service"]): Promise<void> => {
    if (waiting) return;
    setWaiting(service);
    const place = (settled ? places : await best()).find((p) => p.service === service);
    if (!open.current) return;
    onClose();
    if (place) void tt.openExternal(place.url);
  };
  return (
    <>
      <div className="px-2.5 pt-1 pb-1.5 text-[11px] text-faint">Open in</div>
      {places.map(({ service, page }) => {
        const Mark = page ? ExternalLink : Search;
        const name = STREAMING_NAMES[service];
        return (
          <button
            key={service}
            data-streaming={service}
            data-streaming-opens={settled ? (page ? "page" : "search") : "asking"}
            aria-label={settled && !page ? `Search ${name}` : `Open in ${name}`}
            onClick={() => void go(service)}
            className={cx(
              MENU_ROW,
              "flex items-center justify-between gap-3",
              waiting === service && "motion-safe:animate-pulse",
            )}
          >
            {name}
            {settled && <Mark size={11} className="shrink-0 text-faint" />}
          </button>
        );
      })}
    </>
  );
}

/** The chip among a page's links out: its menu the four services. */
export function StreamingChip({
  subject,
  className,
}: {
  subject: StreamingSubject;
  className?: string;
}): React.JSX.Element {
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  return (
    <>
      <HeaderChip
        // under the chip, never over it
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          setAt({ x: r.left, y: r.bottom + 6 });
        }}
        aria-haspopup="dialog"
        aria-expanded={at != null}
        aria-label="Open in a streaming service"
        className={className}
        data-streaming-chip={subject.kind}
      >
        streaming <ChevronDown size={10} />
      </HeaderChip>
      {at && (
        <PopoverCard
          at={at}
          width="w-44"
          onClose={() => setAt(null)}
          className="p-1.5 space-y-0.5"
          data-streaming-menu
        >
          <StreamingRows subject={subject} onClose={() => setAt(null)} />
        </PopoverCard>
      )}
    </>
  );
}
