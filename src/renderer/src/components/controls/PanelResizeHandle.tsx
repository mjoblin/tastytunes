import { cx } from "@/lib/format";
import type { useDragExtent } from "@/hooks/useDragExtent";

type Props = Pick<ReturnType<typeof useDragExtent>, "dragging" | "snapped" | "handleProps"> & {
  /** Which edge it sits on: `vertical` is the drawers' LEFT edge (the width
   *  grip), `horizontal` the diagnostics drawer's TOP edge (its height). */
  orientation?: "vertical" | "horizontal";
  /** Where a vertical grip stands: on the drawers' left, inside a frame's right, or past the ends of
   *  a column of bare rows, whose own controls reach to their right (chrome/ScreenWidth). */
  side?: "left" | "right" | "past";
  label?: string;
};

/**
 * The drawers' edge resize grip: invisible until hovered (or dragging), the accent
 * while sitting on the default detent so the snap is felt AND seen.
 */
export function PanelResizeHandle({
  dragging,
  snapped,
  handleProps,
  orientation = "vertical",
  side = "left",
  label = "Resize panel",
}: Props): React.JSX.Element {
  const vertical = orientation === "vertical";
  return (
    <div
      {...handleProps}
      // a press here is the edge's alone: the Queue's ground takes a click as letting its selection go
      onClick={(e) => e.stopPropagation()}
      role="separator"
      aria-orientation={orientation}
      aria-label={label}
      className={cx(
        "group absolute touch-none z-10",
        vertical
          ? cx(
              "w-2 cursor-col-resize",
              // clear of a frame's round corners, square on the drawers' left
              { left: "inset-y-0 left-0", right: "inset-y-4 right-0", past: "inset-y-0 -right-1" }[
                side
              ],
            )
          : "inset-x-0 top-0 h-2 cursor-row-resize",
      )}
    >
      <div
        className={cx(
          "absolute rounded-full transition-opacity",
          vertical
            ? cx(
                "inset-y-0 w-[3px]",
                { left: "left-[2px]", right: "right-[2px]", past: "right-0" }[side],
              )
            : "inset-x-0 top-[2px] h-[3px]",
          dragging ? "opacity-100" : "opacity-0 group-hover:opacity-100 group-kbd:opacity-100",
          dragging && snapped ? "bg-accent/70" : "bg-edge2",
        )}
      />
    </div>
  );
}
