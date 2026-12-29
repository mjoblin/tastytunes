import { z } from "zod";
import { albumNotesOut, artistNotesOut } from "../../export/notesOut";
import { EQ_GAIN_MAX, EQ_GAIN_MIN, brightnessOptions } from "@shared/smoip";
import { getSettings } from "../../data/persist";
import { clampSpec } from "../../device/commandFrames";
import { fetchArtistInfoForCredit } from "../../lookups/artistInfo";
import { fetchAlbumInfo } from "../../lookups/albumInfo";
import { fetchLyrics } from "../../lookups/lyrics";
import { type ToolContext, type ToolImpl, ok, err, toneCaps, defineTool } from "./toolkit";
import { nameKey } from "@shared/keys";

// The MCP bridge's audio tools (audio: tone and EQ, the analysis readouts, the display, the
// lookups), one of six tool modules split out of mcpServer.ts 2026-09-13; the shapes and helpers
// they share live in ./toolkit.

/** What a tone write sent, which stops at the end of the streamer's range (commandFrames). */
const toneSet = (what: string, asked: number, sent: number): string =>
  Math.round(asked) === sent
    ? `${what} set to ${sent}.`
    : `${what} set to ${sent}, as far as it goes on this streamer.`;

export function audioTools(ctx: ToolContext): Record<string, ToolImpl> {
  const { dm } = ctx;
  return {
    // ---- tone & EQ (feature-detected; toneCaps errors cleanly without)
    get_audio_settings: defineTool({
      handler: () => {
        const { s, caps } = toneCaps(ctx);
        const za = s.zoneAudio;
        return ok({
          user_eq_enabled: za?.user_eq?.enabled ?? false,
          band_gains_db: za?.user_eq?.bands?.map((b) => b.gain) ?? null,
          tilt: za?.tilt_eq ?? null,
          balance: za?.balance ?? null,
          ranges: {
            band_gain_db: { min: EQ_GAIN_MIN, max: EQ_GAIN_MAX },
            tilt: caps.tilt ? caps.tiltRange : null,
            balance: caps.balance ? caps.balanceRange : null,
          },
          saved_presets: getSettings().eqPresets.map((p) => p.name),
        });
      },
    }),
    set_eq_band: defineTool({
      inputSchema: {
        band: z
          .number()
          .int()
          .min(0)
          .max(6)
          .describe("Band index 0 (lowest) … 6 (highest frequency)."),
        gain_db: z.number().min(EQ_GAIN_MIN).max(EQ_GAIN_MAX),
      },
      handler: async (a) => {
        const { s } = toneCaps(ctx);
        if (s.zoneAudio?.user_eq?.enabled !== true)
          await dm.command({ type: "setUserEq", enabled: true });
        await dm.command({
          type: "setEqBandGain",
          index: a.band,
          gain: a.gain_db,
        });
        return ok(`Band ${String(a.band)} set to ${String(a.gain_db)} dB.`);
      },
    }),
    set_tilt: defineTool({
      inputSchema: {
        intensity: z
          .number()
          .describe("Negative = warmer, positive = brighter (range from get_audio_settings)."),
      },
      handler: async (a) => {
        const { s, caps } = toneCaps(ctx);
        if (!caps.tilt) return err("This streamer has no tone tilt.");
        if (s.zoneAudio?.tilt_eq?.enabled !== true)
          await dm.command({ type: "setTiltEq", enabled: true });
        await dm.command({ type: "setTiltIntensity", intensity: a.intensity });
        return ok(toneSet("Tilt", a.intensity, clampSpec(a.intensity, s.audioSpec?.tilt_eq)));
      },
    }),
    set_balance: defineTool({
      inputSchema: {
        balance: z
          .number()
          .describe("Negative = left, positive = right (range from get_audio_settings)."),
      },
      handler: async (a) => {
        const { s, caps } = toneCaps(ctx);
        if (!caps.balance) return err("This streamer has no balance control.");
        await dm.command({ type: "setBalance", balance: a.balance });
        return ok(toneSet("Balance", a.balance, clampSpec(a.balance, s.audioSpec?.balance)));
      },
    }),
    apply_eq_preset: defineTool({
      inputSchema: { name: z.string().describe("A saved preset name from get_audio_settings.") },
      handler: async (a) => {
        toneCaps(ctx);
        const preset = getSettings().eqPresets.find((p) => nameKey(p.name) === nameKey(a.name));
        if (!preset)
          return err(
            `No saved EQ preset named '${String(a.name)}'. get_audio_settings lists them.`,
          );
        await dm.command({ type: "setUserEq", enabled: true });
        await dm.command({ type: "setEqBands", gains: preset.gains });
        return ok(`Applied EQ preset "${preset.name}".`);
      },
    }),
    reset_eq: defineTool({
      handler: async () => {
        toneCaps(ctx);
        await dm.command({ type: "setEqBands", gains: [0, 0, 0, 0, 0, 0, 0] });
        return ok("EQ reset to flat.");
      },
    }),
    // ---- display
    set_display_brightness: defineTool({
      inputSchema: { level: z.enum(["off", "dim", "bright"]) },
      handler: async (a) => {
        const s = ctx.connected();
        const options = brightnessOptions(s.displaySpec);
        if (!options) return err("This streamer has no front-panel display.");
        if (!options.includes(a.level)) {
          return err(`This display only supports: ${options.join(", ")}.`);
        }
        await dm.command({ type: "setBrightness", brightness: a.level });
        return ok(`Display set to ${String(a.level)}.`);
      },
    }),
    // ---- lookups (each behind its Connections toggle: off = no requests, ever)
    get_lyrics: defineTool({
      handler: async () => {
        if (!getSettings().lyrics) {
          return err(
            "Lyrics lookups are switched off in Settings › Connections (off means no requests, ever).",
          );
        }
        const s = ctx.connected();
        const md = s.playState?.metadata;
        if (!md?.title || !md.artist) return err("Need a playing track with a title and artist.");
        const r = await fetchLyrics({
          artist: md.artist,
          title: md.title,
          album: md.album ?? null,
          duration: md.duration ?? null,
        });
        if (r === "unreachable") return err("lrclib.net didn't answer. Try again in a moment.");
        if (!r) return ok("No lyrics found for this track.");
        if (r.instrumental) return ok("Instrumental — no lyrics.");
        return ok({ title: md.title, artist: md.artist, lyrics: r.plain ?? r.synced });
      },
    }),
    get_artist_info: defineTool({
      inputSchema: { artist: z.string().optional().describe("Defaults to the playing artist.") },
      handler: async (a) => {
        if (!getSettings().artistInfo) {
          return err(
            "Liner notes are switched off in Settings › Connections (off means no requests, ever).",
          );
        }
        // only what is playing takes a streamer: a named artist is looked up without one
        const name = a.artist ?? ctx.connected().playState?.metadata?.artist ?? null;
        if (!name) return err("No artist playing — pass artist explicitly.");
        // the whole credit, then its lead name (artistInfo's fetchArtistInfoForCredit)
        const info = await fetchArtistInfoForCredit(name);
        if (info === undefined) return err("MusicBrainz didn't answer. Try again in a moment.");
        if (!info)
          return err(`No artist found for "${name}". Pass artist with the artist's name alone.`);
        return ok(artistNotesOut(info));
      },
    }),
    get_album_info: defineTool({
      inputSchema: {
        artist: z.string().optional().describe("Defaults to the playing artist."),
        album: z.string().optional().describe("Defaults to the playing album."),
      },
      handler: async (a) => {
        // one toggle governs both context tabs in the app — same here
        if (!getSettings().artistInfo) {
          return err(
            "Liner notes are switched off in Settings › Connections (off means no requests, ever).",
          );
        }
        // as with an artist: a named album takes no streamer
        const artist = a.artist ?? ctx.connected().playState?.metadata?.artist ?? null;
        const album = a.album ?? ctx.connected().playState?.metadata?.album ?? null;
        if (!artist || !album) return err("No album playing — pass artist and album explicitly.");
        const info = await fetchAlbumInfo(artist, album, false, true);
        if (info === undefined) return err("MusicBrainz didn't answer. Try again in a moment.");
        if (!info)
          return err(
            `No album found for "${album}" by ${artist}. Pass artist and album as the album credits them.`,
          );
        return ok(albumNotesOut(info, getSettings().albumRatings));
      },
    }),
  };
}
