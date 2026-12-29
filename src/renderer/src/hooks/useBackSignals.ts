import { useEffect } from "react";
import { isBack } from "@/lib/backAgain";
import { useStore } from "@/store";

/** A network just joined takes a moment to carry anything. */
const SETTLE_MS = 3_000;

/**
 * What says something is back, for what waits to be asked again (lib/backAgain); a view of the app's
 * and a second screen's page each mount it once. This device's network joined again; the streamer
 * connected, or another media server in the app's list, for what comes from those; and, on a second
 * screen, the app itself heard again (`app`).
 */
export function useBackSignals(app = true): void {
  const connected = useStore((s) => s.connection.phase === "connected");
  const servers = useStore((s) => s.mediaServers?.length ?? 0);
  useEffect(() => {
    if (connected) isBack("near");
  }, [connected, servers]);
  useEffect(() => {
    if (app) isBack();
  }, [app]);
  useEffect(() => {
    let t: ReturnType<typeof setTimeout> | undefined;
    const joined = (): void => {
      clearTimeout(t);
      t = setTimeout(() => isBack(), SETTLE_MS);
    };
    window.addEventListener("online", joined);
    return () => {
      clearTimeout(t);
      window.removeEventListener("online", joined);
    };
  }, []);
}
