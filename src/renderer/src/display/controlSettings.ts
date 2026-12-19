import { useEffect, useState } from "react";
import {
  controlsLocked,
  keepKeepAwake,
  keepRemoteLayout,
  keepSheetBar,
  keepsAwake,
  keepVolumeSide,
  lockControls,
  remoteLayout,
  sheetBarOn,
  volumeSide,
  type VolumeSide,
} from "./pageSettings";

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

/** Which side this screen's volume fader stands on (display/pageSettings), heard by the page and
 *  its Settings row alike. */
let side = volumeSide();
const sideHeard = new Set<() => void>();
export function useVolumeSide(): [VolumeSide, (next: VolumeSide) => void] {
  const [now, setNow] = useState(side);
  useEffect(() => {
    const l = (): void => setNow(side);
    sideHeard.add(l);
    return () => void sideHeard.delete(l);
  }, []);
  return [
    now,
    (next) => {
      side = next;
      keepVolumeSide(next);
      for (const l of sideHeard) l();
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

/** Whether this screen is held on while the music plays (display/awake), as a hook, heard by the
 *  page and its Settings row alike. */
let awake = keepsAwake();
const awakeHeard = new Set<() => void>();
export function useKeepAwakeSetting(): [boolean, (on: boolean) => void] {
  const [on, setOn] = useState(awake);
  useEffect(() => {
    const l = (): void => setOn(awake);
    awakeHeard.add(l);
    return () => void awakeHeard.delete(l);
  }, []);
  return [
    on,
    (next) => {
      awake = next;
      keepKeepAwake(next);
      for (const l of awakeHeard) l();
    },
  ];
}

/** Whether this screen shows the controls along the foot of the screens over the page
 *  (display/sheetBar), as a hook, heard by the bar and its Settings row alike. */
let sheetBar = sheetBarOn();
const sheetBarHeard = new Set<() => void>();
export function useSheetBarSetting(): [boolean, (on: boolean) => void] {
  const [on, setOn] = useState(sheetBar);
  useEffect(() => {
    const l = (): void => setOn(sheetBar);
    sheetBarHeard.add(l);
    return () => void sheetBarHeard.delete(l);
  }, []);
  return [
    on,
    (next) => {
      sheetBar = next;
      keepSheetBar(next);
      for (const l of sheetBarHeard) l();
    },
  ];
}
