import { Shuffle } from "lucide-react";
import type { TransportAbilities } from "@shared/transport";
import { cx } from "@/lib/format";
import { REPEAT_TIP, RepeatGlyph } from "@/components/playback/Transport";
import { useControl } from "./control";
import { Disc } from "./pagePress";
import { useBarRoom } from "./sheetBar";

/** Where they stand, and from what width: the display's row, on any tablet; the same row with the
 *  volume in it, whose three columns need 924 with them (PageTransport BOTTOM_ROW's 776, and 148 for
 *  the two and the step before them); the bar along the foot, from where it steps up in size (styles.css --bar-disc),
 *  narrower the names and the volume needing it all. In the bar they keep the 44. */
const PLACE = {
  row: "",
  columns: "max-[923px]:hidden",
  bar: "max-[999px]:hidden [--bar-disc:44px]",
};

/**
 * SHUFFLE AND REPEAT BESIDE THE TRANSPORT (0.20.0): shuffle before previous and repeat
 * after next, as in the window's playback bar, on a screen with the room (a tablet or larger): the
 * display's row, and the bar along Liner Notes, the Library and Radio. Six discs in a row read as
 * clutter, so these two are bare signs a step out from the three between them, each a disc in the
 * accent while on, and dimmed in their places while what plays offers neither (a station), as the
 * window's are. A phone has the two over its queue (display/PageList QueueModes), as every screen does.
 */
export function PageModeDisc({
  mode,
  can,
  place,
}: {
  mode: "shuffle" | "repeat";
  can: TransportAbilities;
  place: keyof typeof PLACE;
}): React.JSX.Element | null {
  const room = useBarRoom();
  const { modes, state } = useControl();
  // a screen not yet allowed isn't told how they stand: its tap asks the app, as every button's does
  const usable =
    (mode === "shuffle" ? can.canShuffle : can.canRepeat) && (state === "ask" || modes != null);
  if (!room) return null;
  const repeat = (usable && modes?.repeat) || "off";
  const on = mode === "shuffle" ? usable && modes?.shuffle === true : repeat !== "off";
  return (
    <span
      className={cx(PLACE[place], place !== "bar" && (mode === "shuffle" ? "mr-3.5" : "ml-3.5"))}
    >
      <Disc
        verb={mode}
        label={mode === "shuffle" ? "Shuffle" : REPEAT_TIP[repeat]}
        size="bar"
        bare={place === "bar" ? "panel" : "picture"}
        active={on}
        disabled={!usable}
      >
        {mode === "shuffle" ? <Shuffle size={18} /> : <RepeatGlyph size={18} mode={repeat} />}
      </Disc>
    </span>
  );
}
