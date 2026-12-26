import {
  MARK_BOX,
  MARK_EDGE,
  MARK_GROUND,
  MARK_ICON,
  MARK_INK,
  MARK_SPINES,
  MARK_STROKE,
} from "@/lib/libraryMark";

/** The disc's size on a cover or a face, in pixels. */
const MARK_PX = 21;

/**
 * The library mark (lib/libraryMark) in the bottom right corner of a picture that's in the library:
 * drawn inside the picture's own box, which must be `relative`. Hidden from a screen reader, since
 * the button around it says "in your library".
 */
export function LibraryMark(): React.JSX.Element {
  return (
    <span
      aria-hidden
      data-library-mark
      className="pointer-events-none absolute bottom-[5px] right-[5px] grid place-items-center rounded-full"
      style={{
        width: MARK_PX,
        height: MARK_PX,
        background: MARK_GROUND,
        color: MARK_INK,
        boxShadow: `0 0 0 1px ${MARK_EDGE}`,
      }}
    >
      <Spines size={MARK_PX * MARK_ICON} />
    </span>
  );
}

/** The mark's icon alone, in the words' own color: beside the count, where it says what the mark on
 *  the covers means. */
export function Spines({ size }: { size: number }): React.JSX.Element {
  return (
    <svg
      aria-hidden
      width={size}
      height={size}
      viewBox={`0 0 ${MARK_BOX} ${MARK_BOX}`}
      fill="none"
      stroke="currentColor"
      strokeWidth={MARK_STROKE}
      strokeLinecap="round"
      className="shrink-0"
    >
      {MARK_SPINES.map(([x1, y1, x2, y2]) => (
        <path key={x1} d={`M${x1} ${y1}L${x2} ${y2}`} />
      ))}
    </svg>
  );
}
