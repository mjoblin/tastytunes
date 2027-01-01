import type { PlaylistItem } from "./model";
import type { QueueListItem } from "./smoip";

/**
 * THE QUEUE AS A PLAYLIST (0.20.0: the window's Queue and a second screen's, one home for both).
 * Entries carry CONTENT, the durable key; a queue's rows name no server or object, and each is
 * found by its content as the playlist plays.
 */
export const queueAsPlaylist = (items: readonly QueueListItem[]): PlaylistItem[] =>
  items.flatMap(({ id, metadata: m }) =>
    id == null || m == null
      ? []
      : [
          {
            title: m.title ?? "Unknown track",
            artist: m.artist ?? null,
            album: m.album ?? null,
            artUrl: m.art_url ?? null,
            serverUdn: null,
            serverName: null,
            objectId: null,
            durationSecs: m.duration ?? null,
          },
        ],
  );

/** "Queue — Jul 24, 7:49 PM": the window's name for one, and the name a second screen's asks with,
 *  for when it was taken, with the time (the date alone is the same for two of one day). In the
 *  reader's own way of writing it, or `locale`'s. */
export const queuePlaylistName = (at: Date, locale?: string): string =>
  `Queue — ${at.toLocaleString(locale, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  })}`;
