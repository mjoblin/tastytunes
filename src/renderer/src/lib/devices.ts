import type { KnownDevice } from "@shared/model";
import { tt } from "@/api";
import { useStore } from "@/store";
import { undoable } from "@/lib/undoStep";

/**
 * Forget a remembered streamer — Bluetooth semantics, one home for the rule
 * (the connect gate and the Device screen both offer it). Deletes the MEMORY,
 * never the device: a forgotten streamer that answers a later sweep reappears
 * as a plain discovery. Three consequences travel together: the book entry
 * goes, `lastHost` clears when it pointed at this device (or the reconnect
 * loop would keep chasing a streamer the user just disowned), and a chase in
 * progress ends. Forgetting is favorites-shaped — pure local state with an
 * exact inverse — so it toasts with Undo and lands on the Cmd-Z stack
 * instead of asking "Sure?".
 */
/**
 * "last seen …" for a device-book row. A streamer seen this session reads
 * "today", not a date that makes two minutes ago sound like history (seen
 * live, 2026-08-30); beyond yesterday the plain date is the honest answer.
 */
export function lastSeenLabel(at: number): string {
  const day = (t: number): string => new Date(t).toDateString();
  if (day(at) === day(Date.now())) return "today";
  if (day(at) === day(Date.now() - 86_400_000)) return "yesterday";
  return new Date(at).toLocaleDateString();
}

export function forgetDevice(dev: KnownDevice): void {
  const { settings, connection, saveSettings } = useStore.getState();
  const prevKnown = settings.knownDevices;
  const at = prevKnown.findIndex((d) => d.udn === dev.udn);
  const prevLast = settings.lastHost;
  const clearingLast = prevLast != null && dev.host === prevLast;
  void saveSettings({
    knownDevices: prevKnown.filter((d) => d.udn !== dev.udn),
    ...(clearingLast ? { lastHost: null } : {}),
  });
  const chasing =
    (connection.phase === "connecting" ||
      (connection.phase === "disconnected" && connection.reconnecting)) &&
    connection.host === dev.host;
  if (chasing) void tt.disconnect();
  undoable(
    `Forget “${dev.friendlyName}”`,
    () => {
      // back among the ones known now: the list as it was would lose one found or renamed since, and
      // a streamer chosen since is the last one
      const { knownDevices, lastHost } = useStore.getState().settings;
      void useStore.getState().saveSettings({
        ...(knownDevices.some((d) => d.udn === dev.udn)
          ? {}
          : { knownDevices: knownDevices.toSpliced(Math.max(at, 0), 0, prevKnown[at] ?? dev) }),
        ...(clearingLast && lastHost == null ? { lastHost: prevLast } : {}),
      });
    },
    { said: `Forgot “${dev.friendlyName}”` },
  );
}
