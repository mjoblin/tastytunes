import { useEffect, useState } from "react";
import { controlsLocked, keepRemoteLayout, lockControls, remoteLayout } from "./pageSettings";

/**
 * THIS SCREEN'S CONTROL SETTINGS, AS HOOKS (0.18.0, display/PageTransport's seams): the lock and
 * the phone remote layout, kept in the browser (display/pageSettings), heard by the page and its
 * Settings row alike.
 */

/** Whether the screen's lock is on, as a hook (kept in the browser, display/pageSettings). */
let locked = controlsLocked();
const lockHeard = new Set<() => void>();
/** The phone remote layout, as this screen keeps it (display/pageSettings), heard by the page and
 *  its setting alike. */
let remote = remoteLayout();
const remoteHeard = new Set<() => void>();
export function useRemoteLayout(): [boolean, (on: boolean) => void] {
  const [on, setOn] = useState(remote);
  useEffect(() => {
    const l = (): void => setOn(remote);
    remoteHeard.add(l);
    return () => void remoteHeard.delete(l);
  }, []);
  return [
    on,
    (next) => {
      remote = next;
      keepRemoteLayout(next);
      for (const l of remoteHeard) l();
    },
  ];
}

export function useLocked(): [boolean, (on: boolean) => void] {
  const [on, setOn] = useState(locked);
  useEffect(() => {
    const l = (): void => setOn(locked);
    lockHeard.add(l);
    return () => void lockHeard.delete(l);
  }, []);
  return [
    on,
    (next) => {
      locked = next;
      lockControls(next);
      for (const l of lockHeard) l();
    },
  ];
}
