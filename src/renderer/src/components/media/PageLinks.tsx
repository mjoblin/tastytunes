import { tt } from "@/api";
import { cx } from "@/lib/format";
import { GAP_WITHIN, HeaderChip } from "@/components/chrome/Chrome";

/** A round link out, the album header's heart and ⋯ shape. */
export const ROUND_LINK = "grid h-8 w-8 place-items-center motion-safe:active:scale-90";

/**
 * THE PAGES AN ARTIST, ALBUM OR TRACK HAS ON WIKIPEDIA AND MUSICBRAINZ, one home: two round buttons
 * close together, W and MB (the app's own letters, not the sites' logos), each named by its tip.
 * The artist's page in the Library, Liner Notes' tabs and History's Elsewhere all wear them, so a
 * row of links keeps to one line where the two names in full took half of it. Nothing at all with
 * neither page; children (the artist's page's own round links) sit in the same run.
 */
export function PageLinks({
  wikipedia,
  musicbrainz,
  tip = "tip-top",
  children,
}: {
  wikipedia?: string | null;
  musicbrainz?: string | null;
  /** Where the tips stand. */
  tip?: string;
  children?: React.ReactNode;
}): React.JSX.Element | null {
  if (!wikipedia && !musicbrainz && !children) return null;
  return (
    <div className={cx("flex items-center empty:hidden", GAP_WITHIN)} data-page-links>
      {wikipedia && (
        <HeaderChip
          shape="full"
          onClick={() => void tt.openExternal(wikipedia)}
          aria-label="Open on Wikipedia"
          data-tip="Open on Wikipedia"
          data-page-link="wikipedia"
          className={cx(tip, ROUND_LINK)}
        >
          <span className="font-display text-[15px] font-bold leading-none">W</span>
        </HeaderChip>
      )}
      {musicbrainz && (
        <HeaderChip
          shape="full"
          onClick={() => void tt.openExternal(musicbrainz)}
          aria-label="Open on MusicBrainz"
          data-tip="Open on MusicBrainz"
          data-page-link="musicbrainz"
          className={cx(tip, ROUND_LINK)}
        >
          <span className="font-mono text-[10px] font-bold leading-none tracking-tight">MB</span>
        </HeaderChip>
      )}
      {children}
    </div>
  );
}
