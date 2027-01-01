import { useEffect, useState } from "react";
import type { DisplayControlState } from "@shared/displayControl";
import { useControl } from "./control";
import { useLocked, useSheetBarSetting } from "./controlSettings";
import { useQuery } from "./upright";

/**
 * THE CONTROLS ALONG THE FOOT OF THE SCREENS OVER THE PAGE (0.18.0): a bar docked under Liner Notes,
 * the Library and Radio, with a switch to hide it in the screen's Settings: previous, play or pause,
 * next, and the volume with mute, a tap away while reading, where a screen has the room. Shown only where the display's own buttons would be (an
 * allowed screen, or one whose first tap asks; not locked), and kept up while the screen is open.
 */

/** The room the bar takes its place in: any tablet either way up, a laptop's browser; not a phone,
 *  whose remote layout keeps the buttons up already. */
export const BAR_ROOM = "(min-width: 700px) and (min-height: 560px)";

/** Whether the bar shows. */
export function barShows(at: {
  room: boolean;
  on: boolean;
  locked: boolean;
  state: DisplayControlState;
}): boolean {
  return at.room && at.on && !at.locked && (at.state === "allowed" || at.state === "ask");
}

/** Whether the bar shows on this screen now: the bar's own question, and that of what stands beside
 *  a screen's close where there is none (PageSheetQueue). */
export function useBarShows(): boolean {
  const { state } = useControl();
  const [locked] = useLocked();
  const [on] = useSheetBarSetting();
  const room = useBarRoom();
  return barShows({ room, on, locked, state });
}

/** Whether the bar has its place on this screen, whatever the app lets it do: where the list is a
 *  screen like the others, the bar under it (PageListScreen), and not a panel. */
export function useBarPlace(): boolean {
  const [locked] = useLocked();
  const [on] = useSheetBarSetting();
  const room = useBarRoom();
  return barShows({ room, on, locked, state: "allowed" });
}

/** Whether the bar is wide enough for shuffle and repeat (PageModeDisc's own width for it), so the
 *  list over it leaves them to it. */
export const useBarModes = (): boolean => useQuery("(min-width: 1000px)");

/** Whether this screen has the room for the bar, heard as it turns or resizes. */
export function useBarRoom(): boolean {
  const [room, setRoom] = useState(
    () => typeof window !== "undefined" && window.matchMedia?.(BAR_ROOM).matches === true,
  );
  useEffect(() => {
    const m = window.matchMedia?.(BAR_ROOM);
    if (!m) return;
    const heard = (): void => setRoom(m.matches);
    heard();
    m.addEventListener("change", heard);
    return () => m.removeEventListener("change", heard);
  }, []);
  return room;
}
