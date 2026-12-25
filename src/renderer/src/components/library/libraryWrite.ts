import { queueWrite, type QueueOutcome } from "@/api";
import { awayNotice } from "@/components/library/LibraryAway";

/** One wording for a queue write that didn't land, whichever verb sent it. */
const QUEUE_FAILED = "Couldn't reach the streamer. Nothing was queued.";

/**
 * EVERY WRITE THE LIBRARY MAKES TO THE QUEUE goes through here (0.19.0): a row's verbs, a
 * container's Play, Play album from here, the selection bar's and a drop's. With any of its
 * libraries away it says so at once and writes nothing, rather than wait on a server that isn't
 * there and blame the streamer; a write that didn't land is said in the one wording; a decline at
 * the large-queue ask is neither (api queueWrite). The rule had been asked by each verb in two
 * hooks, so a new one could have left it out.
 */
export async function libraryWrite(
  udns: readonly (string | null)[],
  say: (words: string) => void,
  write: () => Promise<unknown>,
): Promise<QueueOutcome | "away"> {
  const away = awayNotice(udns);
  if (away) {
    say(away);
    return "away";
  }
  const outcome = await queueWrite(write);
  // asked again once it failed: a library that dropped off while the write waited on it is the
  // reason, not the streamer
  if (outcome === "failed") say(awayNotice(udns) ?? QUEUE_FAILED);
  return outcome;
}
