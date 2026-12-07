import { BookOpen } from "lucide-react";
import { useStore, type LinerHold } from "@/store";
import { cx } from "@/lib/format";
import { HeaderChip } from "@/components/chrome/Chrome";
import { verbPillButton } from "@/components/chrome/VerbPill";

/**
 * THE WAY IN FROM A PAGE (0.18.0, Liner Notes step 3): an album's page and an artist's page open
 * Liner Notes holding on what the page is about: a round button in the artist page's links, a
 * verb in the album page's pill (components/chrome/VerbPill).
 */
export function LinerNotesButton({
  hold,
  size,
  pill,
  className,
}: {
  hold: LinerHold;
  /** The icon's size: the album header's verbs take 16, the artist's links 14. */
  size: number;
  /** Drawn as a verb in a VerbPill of this size, rather than a round button of its own. */
  pill?: "sm" | "md";
  className?: string;
}): React.JSX.Element {
  const openLinerNotes = useStore((s) => s.openLinerNotes);
  if (pill)
    return (
      <button
        type="button"
        onClick={() => openLinerNotes(hold)}
        aria-label="Open in Liner Notes"
        data-tip="Open in Liner Notes"
        data-open-liner-notes={"album" in hold ? "album" : "artist"}
        className={cx(verbPillButton(pill), "tip-bottom", className)}
      >
        <BookOpen size={size} />
      </button>
    );
  return (
    <HeaderChip
      shape="full"
      onClick={() => openLinerNotes(hold)}
      aria-label="Open in Liner Notes"
      data-tip="Open in Liner Notes"
      data-open-liner-notes={"album" in hold ? "album" : "artist"}
      className={cx("tip-bottom", className)}
    >
      <BookOpen size={size} />
    </HeaderChip>
  );
}
