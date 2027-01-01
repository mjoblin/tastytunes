import type { QueueList } from "@shared/smoip";

/** One entry from one place to another, as the streamer takes it. */
export interface QueuePlaces {
  from: number;
  to: number;
}

/**
 * WHERE A MOVE ASKED FOR BY ITS NEIGHBOR GOES (0.20.0, a second screen's drag): a screen is sent only
 * a part of a long queue and is a moment behind the rest, so it names the track moved and the one it
 * was let go beside, and the places are worked out here, from the queue as it is now. A second move
 * can come before the streamer has announced the first, so the order the last one left stands until
 * another list arrives.
 */
let listed: QueueList | null = null;
let order: number[] = [];

/** The places of a move of `id` to just below (or above) `beside`, alike when it is there already;
 *  null with either of them gone from the queue. */
export function placesBeside(
  queue: QueueList | null,
  id: number,
  beside: number,
  below: boolean,
): QueuePlaces | null {
  if (queue !== listed) {
    listed = queue;
    // an entry with no id keeps its place in the count
    order = (queue?.items ?? []).map((it) => it.id ?? -1);
  }
  const from = order.indexOf(id);
  if (from < 0 || id === beside || !order.includes(beside)) return null;
  const rest = order.filter((_, i) => i !== from);
  const to = rest.indexOf(beside) + (below ? 1 : 0);
  rest.splice(to, 0, id);
  order = rest;
  return { from, to };
}
