import { BookOpen } from "lucide-react";
import { useStore, type LinerHold } from "@/store";
import { cx } from "@/lib/format";
import { HeaderChip } from "@/components/chrome/Chrome";

/**
 * THE WAY IN FROM A PAGE (0.18.0, Liner Notes step 3): an album's page and an artist's page open
 * Liner Notes holding on what the page is about, a round button in the page's own header shape.
 */
export function LinerNotesButton({
  hold,
  size,
  className,
}: {
  hold: LinerHold;
  /** The icon's size: the album header's verbs take 16, the artist's links 14. */
  size: number;
  className?: string;
}): React.JSX.Element {
  const openLinerNotes = useStore((s) => s.openLinerNotes);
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
