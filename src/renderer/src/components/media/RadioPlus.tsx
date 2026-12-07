import { useId } from "react";
import { cx } from "@/lib/format";

/**
 * SAVE TO A PRESET (0.18.0): the Presets screen's own icon (lucide's Radio, lib/screens) with a
 * small plus at its corner, as Add to playlist is the list with a plus: where it goes, and that it
 * adds. The radio alone read as a way to Presets, not a save; the bookmark-plus it replaced said
 * "add" but not where. Lucide's paths and strokes, the arcs masked where the plus sits so it reads
 * on any ground. Redraw it if the Presets screen's icon changes.
 */
export function RadioPlus({
  size = 24,
  className,
  strokeWidth = 2,
}: {
  size?: number;
  className?: string;
  strokeWidth?: number;
}): React.JSX.Element {
  // an id safe inside url(#…)
  const mask = `radio-plus-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={cx("lucide", className)}
      aria-hidden="true"
      data-radio-plus
    >
      <mask id={mask} maskUnits="userSpaceOnUse" x="0" y="0" width="24" height="24">
        <rect width="24" height="24" fill="white" stroke="none" />
        <circle cx="18.5" cy="18.5" r="6" fill="black" stroke="none" />
      </mask>
      <g mask={`url(#${mask})`}>
        {/* the radio a little smaller (its stroke kept at the icon's width), the plus a little
            larger, so the plus reads at 14 and 16 pixels */}
        <g transform="translate(1.2 1.2) scale(0.84)" strokeWidth={strokeWidth / 0.84}>
          <path d="M4.9 19.1C1 15.2 1 8.8 4.9 4.9" />
          <path d="M7.8 16.2c-2.3-2.3-2.3-6.1 0-8.5" />
          <circle cx="12" cy="12" r="2" />
          <path d="M16.2 7.8c2.3 2.3 2.3 6.1 0 8.5" />
          <path d="M19.1 4.9C23 8.8 23 15.1 19.1 19" />
        </g>
      </g>
      <path d="M18.5 14.5v8M14.5 18.5h8" />
    </svg>
  );
}
