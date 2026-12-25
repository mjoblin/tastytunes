import { ChevronDown, ChevronUp } from "lucide-react";
import { Chip, GAP_WITHIN } from "@/components/chrome/Chrome";
import { fmtCount } from "@/lib/format";

/** How many rows of cards a section opens on, and how many more each ask brings. */
export const COLLAPSED_ROWS = 2;
export const STEP_ROWS = 4;

/** THE CHIP UNDER A SECTION OF CARDS that shows its first rows (History's Rediscover, the Library's
 *  New releases): how many more an ask brings, by their true number, and once they are all there,
 *  the way back. */
export function ShowMoreChip({
  more,
  onMore,
  onCollapse,
  size,
  ...attrs
}: {
  /** The cards the next ask shows; 0 once all are. */
  more: number;
  onMore(): void;
  onCollapse(): void;
  /** A finger's size, on a second screen's page. */
  size?: "touch";
} & Record<`data-${string}`, string>): React.JSX.Element {
  return (
    <Chip {...attrs} size={size} onClick={more > 0 ? onMore : onCollapse} className={GAP_WITHIN}>
      {more > 0 ? <ChevronDown size={14} /> : <ChevronUp size={14} />}
      {more > 0 ? `Show ${fmtCount(more)} more` : "Collapse"}
    </Chip>
  );
}
