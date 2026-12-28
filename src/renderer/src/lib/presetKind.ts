import type { PresetItem } from "@shared/smoip";
import { isStationPreset } from "@shared/litPresets";

// the services a preset can name, in their own spelling; any other kind says nothing
const SERVICES: Readonly<Record<string, string>> = {
  spotify: "Spotify",
  tidal: "TIDAL",
  qobuz: "Qobuz",
  deezer: "Deezer",
  amazon: "Amazon Music",
  airplay: "AirPlay",
};

/**
 * A preset's kind in a plain word for its card (0.17.0, a newcomer's walk: the card printed the
 * streamer's class, "MEDIA.UPNP"): "Radio" for a station, "Library" for an album, a track or a
 * saved queue from a library, a service's name where the class names one, else null.
 */
export function presetKind(p: PresetItem): string | null {
  const cls = p.class ?? "";
  if (isStationPreset(p)) return "Radio";
  if (cls.startsWith("stream.media") || p.type === "UPnP" || p.type === "MediaQueue")
    return "Library";
  const service = /^stream\.service\.([a-z]+)/.exec(cls)?.[1];
  return service ? (SERVICES[service] ?? null) : null;
}
