import { useEffect, useSyncExternalStore } from "react";
import { ModalShell } from "@/components/chrome/Overlay";
import { ConfirmActions } from "@/components/chrome/Confirm";

/**
 * A LINK OUT, ASKED FIRST (0.18.0, a second screen): the Liner Notes screen's links (Wikipedia,
 * MusicBrainz, YouTube, an artist's website and Bandcamp, Discogs) open a new browser tab, which on
 * a tablet's Home Screen app leaves TastyTunes for the browser. So a tap names where it goes and
 * opens it only on Open: nothing leaves the page by accident, and a tap is always safe to try. The
 * tab opens from Open's own tap, which a browser lets through (one opened later would be blocked).
 */
let asked: string | null = null;
const heard = new Set<() => void>();
const say = (url: string | null): void => {
  asked = url;
  for (const l of heard) l();
};

/** The page's bridge: a link out waits here for Open (display/webBridge openExternal). */
export function askToLeave(url: string): void {
  if (/^https?:\/\//i.test(url)) say(url);
}

/** The card a link out waits in, mounted once in the page. */
export function LeavingCard(): React.JSX.Element | null {
  const url = useSyncExternalStore(
    (l) => {
      heard.add(l);
      return () => heard.delete(l);
    },
    () => asked,
  );
  // the screen going dark (the card unmounted with the rest) lets the ask go: kept, it came back
  // over the display at the next wake, holding the keyboard
  useEffect(() => () => say(null), []);
  let host = "";
  try {
    host = url ? new URL(url).hostname.replace(/^www\./, "") : "";
  } catch {
    host = "";
  }
  return (
    <ModalShell
      open={url != null}
      onClose={() => say(null)}
      escapeCloses
      above
      label="Open a link"
      className="w-80 p-4"
    >
      {url && (
        <div data-page-card data-page-leaving={host}>
          <div className="text-[14px] text-ink leading-snug">Open {host}?</div>
          <div className="mt-1 text-[12.5px] text-dim leading-snug">
            It opens in a new browser tab, outside TastyTunes.
          </div>
          <ConfirmActions
            modal
            tone="accent"
            verb="Open"
            onCancel={() => say(null)}
            onConfirm={() => {
              window.open(url, "_blank", "noopener");
              say(null);
            }}
          />
        </div>
      )}
    </ModalShell>
  );
}
