// A STATION'S LOGO WHERE THE STREAMER HAS NONE (0.18.0-rc.2). A station played from the radio
// directory or the favorites is a stream address, and the streamer's stream verb takes an address
// and a name, no picture: it reports no art for the station, and a preset saved from it has none.
// A station from the streamer's own directory brings its logo; one the app started showed an empty
// Now Playing. The app knows the logo it showed in the list, so it keeps it by the station's name
// when it starts the station (settings.stationLogos), and the state it passes on (play_state, the
// presets list) carries it where the streamer gave no picture: every surface, here and on a second
// screen, draws what the streamer reports, so one fill reaches them all. A station hearted in the
// favorites lends its logo too. The streamer's own picture always wins. Pure, so the rules are
// unit-tested; DeviceManager applies them.

import { nameKey } from "@shared/keys";
import {
  isRadioMetadata,
  type Presets,
  type ZoneNowPlaying,
  type ZonePlayState,
} from "@shared/smoip";

/** The logos kept: a station played once a year still has its own; the oldest go first. */
export const LOGOS_MAX = 150;

/** A picture address worth keeping (a directory's favicon field can hold anything). */
const isPicture = (art: string | null | undefined): art is string =>
  typeof art === "string" && /^https?:\/\/\S+$/i.test(art.trim());

/** The logos with this station's, the most recent last, or null when nothing changes. */
export function withLogo(
  logos: Readonly<Record<string, string>>,
  name: string | null | undefined,
  art: string | null | undefined,
  max = LOGOS_MAX,
): Record<string, string> | null {
  const key = name ? nameKey(name) : "";
  if (!key || !isPicture(art)) return null;
  const keys = Object.keys(logos);
  if (logos[key] === art.trim() && keys[keys.length - 1] === key) return null;
  const next: Record<string, string> = {};
  for (const k of keys) if (k !== key) next[k] = logos[k];
  next[key] = art.trim();
  const over = Object.keys(next).length - max;
  for (const k of Object.keys(next).slice(0, Math.max(over, 0))) delete next[k];
  return next;
}

/** The logos with a renamed preset's logo kept under its new name too, or null. */
export function renamedLogo(
  logos: Readonly<Record<string, string>>,
  from: string | null | undefined,
  to: string | null | undefined,
): Record<string, string> | null {
  const was = from ? logos[nameKey(from)] : undefined;
  return was ? withLogo(logos, to, was) : null;
}

/** A station's logo by its name: the one kept when the app played it, else a hearted station's. */
export type LogoOf = (name: string | null | undefined) => string | null;
export function logoOfFrom(
  logos: Readonly<Record<string, unknown>>,
  favorites: ReadonlyArray<{ kind?: string; name?: string; favicon?: string | null }>,
): LogoOf {
  return (name) => {
    const key = name ? nameKey(name) : "";
    if (!key) return null;
    const kept = logos[key];
    if (typeof kept === "string" && isPicture(kept)) return kept;
    const fav = favorites.find((f) => f.kind === "station" && f.name && nameKey(f.name) === key);
    return isPicture(fav?.favicon) ? fav.favicon.trim() : null;
  };
}

/** The playing station with its logo where the streamer reports no picture (nor does its
 *  now_playing): otherwise the same object. */
export function playStateWithLogo(
  playState: ZonePlayState | null | undefined,
  nowPlaying: ZoneNowPlaying | null | undefined,
  logoOf: LogoOf,
): ZonePlayState | null {
  const md = playState?.metadata;
  if (!playState || !md || !isRadioMetadata(md) || md.art_url || nowPlaying?.display?.art_url)
    return playState ?? null;
  const logo = logoOf(md.station ?? md.name);
  return logo ? { ...playState, metadata: { ...md, art_url: logo } } : playState;
}

/** The logo the playing station is passed on with, or null where it carries none (its own
 *  picture, now_playing's, no logo kept, not a station). */
export function logoFill(
  playState: ZonePlayState | null | undefined,
  nowPlaying: ZoneNowPlaying | null | undefined,
  logoOf: LogoOf,
): string | null {
  const filled = playStateWithLogo(playState, nowPlaying, logoOf);
  return filled && filled !== playState ? (filled.metadata?.art_url ?? null) : null;
}

/** The presets with a station's logo on each that has no picture of its own: otherwise the same
 *  object. */
export function presetsWithLogos(
  presets: Presets | null | undefined,
  logoOf: LogoOf,
): Presets | null {
  if (!presets?.presets) return presets ?? null;
  let changed = false;
  const list = presets.presets.map((p) => {
    if (p.art_url || (p.art_urls?.length ?? 0) > 0) return p;
    const logo = logoOf(p.name);
    if (!logo) return p;
    changed = true;
    return { ...p, art_url: logo };
  });
  return changed ? { ...presets, presets: list } : presets;
}

/**
 * What a streamer reports, as everything beyond its own connection reads it: the playing station
 * and the presets with a station's logo where the streamer gave no picture. ONE READING for a
 * window's first state, a second screen's presets, the system's Now Playing and what is held to
 * pick up again, so none can read the plain one and show a station without its logo. Worked out
 * only when read, as most readers want neither.
 */
export function reportedWithLogos<
  T extends {
    playState: ZonePlayState | null;
    nowPlaying: ZoneNowPlaying | null;
    presets: Presets | null;
  },
>(said: Readonly<T>, logoOf: LogoOf): Readonly<T> {
  return {
    ...said,
    get playState() {
      return playStateWithLogo(said.playState, said.nowPlaying, logoOf);
    },
    get presets() {
      return presetsWithLogos(said.presets, logoOf);
    },
  };
}
