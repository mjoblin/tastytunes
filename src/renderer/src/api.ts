import { largeQueueCount, type StreamerCommand, type TastyTunesApi } from "@shared/ipc";

const raw: TastyTunesApi = window.tastytunes;

/**
 * Failure text for the HTTP-backed write commands — the only ones whose
 * rejections reach the renderer (WebSocket sends are fire-and-forget in the
 * main process). Centralized here so every call site, current and future,
 * surfaces a failure toast without remembering to attach a catch.
 */
const WRITE_FAILURES: Partial<Record<StreamerCommand["type"], string>> = {
  queueClear: "Couldn't clear the queue",
  queueSavePreset: "Couldn't save the preset",
  presetRename: "Couldn't rename the preset",
  streamRadio: "Couldn't play the station",
  zoneSavePreset: "Couldn't save the preset",
  recallPreset: "Couldn't recall the preset",
  resumeHeld: "Couldn't pick up where you left off",
  presetDelete: "Couldn't delete the preset",
  presetMove: "Couldn't reorder the presets",
  queueDelete: "Couldn't remove the track",
  queueMove: "Couldn't reorder the queue",
  setUserEq: "Couldn't switch the EQ",
  setEqBandGain: "Couldn't adjust the EQ",
  setEqBands: "Couldn't reset the EQ",
  setTiltEq: "Couldn't switch the tone tilt",
  setTiltIntensity: "Couldn't adjust the tone tilt",
  setBalance: "Couldn't adjust the balance",
  setBrightness: "Couldn't change the display brightness",
  setStandbyMode: "Couldn't change the standby mode",
  setAutoPowerDown: "Couldn't change the auto power-down",
};

/**
 * The user said no at the large-queue ask. Nothing was queued and nothing
 * failed, so a caller that heals a stale id by trying again stops on it, and
 * a caller with a failure notice stays quiet: queueWrite reads it as the
 * outcome "declined", the one place that distinction is made.
 */
export class QueueDeclined extends Error {
  constructor() {
    super("The large-queue confirm was declined");
    this.name = "QueueDeclined";
  }
}
/**
 * What a queue write came to. ONE home for the rule that a decline at the
 * large-queue ask is neither success nor failure: not a notice, not a stale id
 * to heal by trying again. Callers run their write through here and branch on
 * the outcome instead of catching, since a catch was where the rule had to be
 * remembered, nine times over by 2026-09-12 (filed 2026-09-10 with the guard
 * as a caller-remembered step; a caller that healed by retrying would have
 * asked twice, one with a notice would have reported a failure after Cancel).
 */
export type QueueOutcome = "ok" | "declined" | "failed";
export async function queueWrite(write: () => Promise<unknown>): Promise<QueueOutcome> {
  try {
    await write();
    return "ok";
  } catch (e) {
    return e instanceof QueueDeclined ? "declined" : "failed";
  }
}

export const tt: TastyTunesApi = {
  ...raw,
  command: async (cmd) => {
    try {
      return await raw.command(cmd);
    } catch (err) {
      // Dynamic import: store.ts imports tt from this module, so the static
      // form would be a cycle; the failure path can afford the lazy load.
      const { useStore } = await import("./store");
      const label = WRITE_FAILURES[cmd.type] ?? "The streamer refused the command";
      useStore.getState().showToast({ kind: "error", text: `${label}.` });
      // Callers that await (dialogs) still need to know it failed.
      throw err;
    }
  },
  // THE LARGE-QUEUE ASK, for every caller at once (2026-09-10). Main refuses a
  // container over LARGE_QUEUE_TRACKS until confirmed (upnpBrowser's guard);
  // the ask lives here so no surface can queue a library-sized container
  // without it. Declining rejects with QueueDeclined.
  mediaQueueAdd: (serverUdn, objectId, action, confirmLarge) =>
    askingWhenLarge(action === "REPLACE", confirmLarge, (yes) =>
      raw.mediaQueueAdd(serverUdn, objectId, action, yes),
    ),
  mediaAlbumPlay: (serverUdn, objectId, opts, confirmLarge) =>
    askingWhenLarge(true, confirmLarge, (yes) =>
      raw.mediaAlbumPlay(serverUdn, objectId, opts, yes),
    ),
  favoriteAct: (fav, act, confirmLarge) =>
    askingWhenLarge(
      act.kind === "play" || (act.kind === "queue" && act.action === "REPLACE"),
      confirmLarge,
      (yes) => raw.favoriteAct(fav, act, yes),
    ),
};

/** A write that may queue a container: main's refusal of a large one read, the person asked, and
 *  the write sent again with their yes. */
async function askingWhenLarge<T>(
  replaces: boolean,
  confirmLarge: boolean | undefined,
  write: (confirmed?: boolean) => Promise<T>,
): Promise<T> {
  try {
    return await write(confirmLarge);
  } catch (err) {
    const tracks = confirmLarge ? null : largeQueueCount(err);
    if (tracks == null) throw err;
    // lazy for the same reason as the store above: the dialog's module
    // reaches modules that import tt
    const { askLargeQueue } = await import("./components/overlays/LargeQueueConfirm");
    if (!(await askLargeQueue(tracks, replaces))) throw new QueueDeclined();
    return write(true);
  }
}
