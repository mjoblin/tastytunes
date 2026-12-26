import { FACT_SEP, type RadioStation } from "@shared/model";
import { tt } from "@/api";
import { useStore } from "@/store";

/** Radio search is a network call to the directory: type-ahead waits this long. ONE number for the Radio screen and unified search (2026-08-16). */
export const RADIO_DEBOUNCE_MS = 350;

// the playing station's name: one home in shared/smoip, beside isRadioMetadata (0.18.0: a second
// screen's favorites light by it too, from main)
export { playingStationName } from "@shared/smoip";

/**
 * What playing a station actually needs. Structural rather than `RadioStation`
 * so a FAVORITED station plays through the same path — a favorite carries a
 * url, a name and a favicon but none of the directory metadata.
 */
export interface PlayableStation {
  url: string;
  name: string;
  favicon: string | null;
  /** radio-browser's id when it came from the directory. */
  uuid?: string;
}

/**
 * Play an internet-radio station on the streamer.
 *
 * Shared by the Radio screen and unified search (2026-07-25) — not because the
 * command is hard, but because of the SIDE EFFECT next to it: `lastStation` is
 * the only record of the URL behind what's playing, since play_state carries no
 * URL, and it's what lets Now Playing heart a stream the app started. A second
 * play path that forgot to set it would leave the heart mysteriously dead for
 * stations played from search.
 *
 * Rejections are toasted centrally by the api layer; the boolean is for callers
 * that show their own pending state (the Radio screen's "tuning in…").
 */
export async function playStation(station: PlayableStation): Promise<boolean> {
  // radio-browser uses the URL as the uuid for hand-entered stations
  const directoryId = station.uuid && station.uuid !== station.url ? station.uuid : null;
  try {
    await tt.command({
      type: "streamRadio",
      url: station.url,
      name: station.name,
      art: station.favicon,
      directoryId,
    });
  } catch {
    return false;
  }
  // Recorded only once the command LANDED: a station that never played must
  // not become the heartable "last station". The command resolves on the
  // device's instant GET reply, seconds before the stream itself starts, so
  // this is still in place well before anyone can reach for the heart.
  useStore.getState().setLastStation({
    url: station.url,
    name: station.name,
    favicon: station.favicon,
    radioBrowserUuid: directoryId,
  });
  return true;
}

/**
 * A station's More menu (0.14.0, for the keyboard's "." and a right-click, wherever a station is
 * a row): its heart, and on the playing station the save to a preset, the two buttons a keyed
 * list takes out of the Tab order.
 */
export function stationMenuItems(o: {
  favorited: boolean;
  onHeart(): void;
  /** The playing station on the Radio screen, the one place the save is offered. */
  onSave?: () => void;
}): Array<{ label: string; run(): void }> {
  return [
    { label: o.favorited ? "Remove from favorites" : "Add to favorites", run: o.onHeart },
    ...(o.onSave ? [{ label: "Save to preset…", run: o.onSave }] : []),
  ];
}

/**
 * The curated category layer — the airable-style rails the official app gets
 * from its licensed directory, rebuilt on radio-browser tag facets. Each
 * category is any-of its tags, popularity-ranked; curation here keeps the community
 * directory's junk tags out of the UI. TWO PICKERS, ONE CHOICE (0.16.0-rc.8: fifteen
 * chips wrapped onto a second line): the genres and the decades are each a PickerPill,
 * the library lenses' facet grammar, and one category is chosen at a time, so a decade
 * clears the genre and a genre the decade; Favorites stays a chip of its own.
 */
export const RADIO_GENRES: Array<{ label: string; tags: string[] }> = [
  { label: "Pop", tags: ["pop"] },
  { label: "Rock", tags: ["rock"] },
  { label: "Jazz", tags: ["jazz"] },
  { label: "Classical", tags: ["classical"] },
  { label: "Dance & Electronic", tags: ["dance", "electronic", "house"] },
  { label: "Talk & News", tags: ["talk", "news"] },
  { label: "Sport", tags: ["sport", "sports"] },
  { label: "Oldies", tags: ["oldies"] },
  { label: "Country", tags: ["country"] },
  { label: "Hip-Hop", tags: ["hip hop", "rap"] },
];
export const RADIO_DECADES: Array<{ label: string; tags: string[] }> = [
  { label: "60s", tags: ["60s"] },
  { label: "70s", tags: ["70s"] },
  { label: "80s", tags: ["80s"] },
  { label: "90s", tags: ["90s"] },
];
export const RADIO_CATEGORIES = [...RADIO_GENRES, ...RADIO_DECADES];

/** What a station's row says under its name, and its quality: up to three of the directory's tags
 *  and its country; its codec and bitrate (the window's Radio rows and a second screen's alike). */
export function stationLines(station: RadioStation): { subtitle: string; quality: string } {
  const tags = station.tags
    .split(",")
    .map((t) => t.trim())
    .filter(Boolean)
    .slice(0, 3)
    .join(FACT_SEP);
  return {
    subtitle: [tags, station.country].filter(Boolean).join(" — "),
    quality: [station.codec, station.bitrate > 0 ? `${station.bitrate}k` : null]
      .filter(Boolean)
      .join(" "),
  };
}
