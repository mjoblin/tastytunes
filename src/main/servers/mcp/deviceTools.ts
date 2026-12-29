import { z } from "zod";
import { sleepActionOf, sleepTrackKey } from "@shared/model";
import type { Snapshot } from "@shared/ipc";
import { isCbusMode, isPreAmpMode, selectableSources } from "@shared/smoip";
import { isThisStreamer } from "@shared/streamerHost";
import { getSettings } from "../../data/persist";
import { seekLanding } from "../../device/commandFrames";
import { litFromCache } from "../../device/streamerCache";
import {
  type ToolContext,
  type ToolImpl,
  ok,
  err,
  status,
  scheduleOut,
  defineTool,
  rowIds,
  acted,
  itemReached,
  silenced,
  type Target,
  trackMoved,
  volumeTop,
  streamerHostOf,
  DEVICE_ARG,
  PRESET_ARG,
} from "./toolkit";

// The MCP bridge's device tools (the streamer itself: status and the lists, transport, volume,
// presets, sources, power, devices and the sleep timer), one of six tool modules split out of
// mcpServer.ts 2026-09-13; the shapes and helpers they share live in ./toolkit.

/** Why this streamer has no volume to change, or null: the window's own rule, which shows one in
 *  Pre-Amp mode and on a Control Bus (playback/VolumeCluster). One asleep, or not heard from yet,
 *  hasn't said. */
const noVolume = (s: Snapshot): string | null => {
  const z = s.zoneState;
  const asleep = s.systemPower != null && s.systemPower.power !== "ON";
  return z == null || asleep || isPreAmpMode(z) || isCbusMode(z)
    ? null
    : "This streamer's pre-amp is off, so its volume is set on the amplifier.";
};

/** The volume is an amplifier's on the Control Bus: steps, and no level. */
const stepsOnly = (s: Snapshot): boolean => isCbusMode(s.zoneState) && !isPreAmpMode(s.zoneState);

/** Why a level can't be set on this streamer, or null: a schedule's volume, which it would ignore. */
export const noLevel = (s: Snapshot): string | null =>
  noVolume(s) ??
  (stepsOnly(s)
    ? "This streamer turns its amplifier up or down by steps and has no level to set."
    : null);

export function deviceTools(ctx: ToolContext): Record<string, ToolImpl> {
  const { dm } = ctx;
  /** The presets playing now, those the app lights, never the streamer's own flag, which stays on
   *  for a station left behind and reads false for an album playing (shared/litPresets) (0.20.0). */
  const litOn = (t: Target): Set<number> =>
    t.window
      ? dm.litPresetsNow()
      : litFromCache(
          t.snapshot(),
          { lastRecalled: null, dead: [], waking: false },
          getSettings().queueSignatures,
        );
  return {
    // ---- status & lists
    get_status: defineTool({
      inputSchema: { device: DEVICE_ARG },
      handler: async (a) =>
        ok(a.device != null ? status(ctx, await ctx.target(a.device)) : status(ctx)),
    }),
    list_queue: defineTool({
      inputSchema: {
        device: DEVICE_ARG,
        limit: z.number().int().min(1).max(200).optional().describe("Default 50."),
        offset: z
          .number()
          .int()
          .min(0)
          .optional()
          .describe(
            "Where the page starts. Default: a few before the playing track, so the page shows what just played and what comes next.",
          ),
      },
      handler: async (a) => {
        const t = await ctx.target(a.device);
        const s = t.snapshot();
        // bounded (0.16.0: a queue can hold thousands of tracks), and by default a window around
        // the playing track, the part an agent asks about
        const items = s.queue?.items ?? [];
        const playing = items.findIndex((i) => i.id === s.queue?.play_id);
        const offset = a.offset ?? Math.max(0, playing - 5);
        const limit = a.limit ?? 50;
        const page = items.slice(offset, offset + limit);
        const ids = rowIds();
        return ok({
          current_id: s.queue?.play_id ?? null,
          current_position: playing >= 0 ? playing : null,
          total: s.queue?.total ?? 0,
          offset,
          returned: page.length,
          // each entry's library ids when the index has its content (0.16.0): a queue entry
          // carries none of its own
          items: page.map((i) => ({
            id: i.id,
            position: i.position,
            title: i.metadata?.title ?? i.metadata?.name ?? null,
            artist: i.metadata?.artist ?? null,
            album: i.metadata?.album ?? null,
            duration_seconds: i.metadata?.duration ?? null,
            ...ids.track({
              title: i.metadata?.title ?? null,
              artist: i.metadata?.artist,
              album: i.metadata?.album,
              artUrl: i.metadata?.art_url,
            }),
          })),
        });
      },
    }),
    list_presets: defineTool({
      inputSchema: { device: DEVICE_ARG },
      handler: async (a) => {
        const t = await ctx.target(a.device);
        const s = t.snapshot();
        const lit = litOn(t);
        return ok(
          (s.presets?.presets ?? []).map((p) => ({
            id: p.id,
            name: p.name,
            kind: p.class,
            is_playing: p.id != null && lit.has(p.id),
          })),
        );
      },
    }),
    list_sources: defineTool({
      inputSchema: { device: DEVICE_ARG },
      handler: async (a) => {
        const t = await ctx.target(a.device);
        const s = t.snapshot();
        const active = s.zoneState?.source ?? s.nowPlaying?.source?.id ?? null;
        return ok(
          selectableSources(s.sources).map((x) => ({
            id: x.id,
            name: x.name,
            kind: x.class,
            active: x.id === active,
          })),
        );
      },
    }),
    list_devices: defineTool({
      handler: () => {
        const s = dm.snapshot();
        const host = s.connection.phase === "connected" ? s.connection.host : null;
        // by the udn each says, as the window's list: one connected to by its name, or by a second
        // address, is still the one connected to
        const connected = (d: { udn: string; host: string }): boolean =>
          isThisStreamer(d, { udn: s.systemInfo?.udn, host });
        // the streamers seen on the network now, and the ones the device book remembers (0.16.0:
        // any of them can be named as a tool's device)
        const seen = new Set(s.devices.map((d) => d.udn));
        return ok([
          ...s.devices.map((d) => ({
            udn: d.udn,
            host: d.host,
            name: d.friendlyName,
            model: d.model,
            connected: connected(d),
            seen_now: true,
          })),
          ...getSettings()
            .knownDevices.filter((d) => !seen.has(d.udn))
            .map((d) => ({
              udn: d.udn,
              host: d.host,
              name: d.friendlyName,
              model: d.model,
              connected: connected(d),
              seen_now: false,
            })),
        ]);
      },
    }),
    list_schedules: defineTool({
      handler: () =>
        ok({
          note: "Schedules fire only while TastyTunes is running and connected.",
          schedules: getSettings().schedules.map(scheduleOut),
        }),
    }),
    // ---- transport
    play: defineTool({
      inputSchema: { device: DEVICE_ARG },
      handler: async (a) => {
        const t = await ctx.target(a.device);
        return acted(
          t,
          () => t.command({ type: "play" }),
          "Playing.",
          (_b, n) => n.playState?.state === "play",
        );
      },
    }),
    pause: defineTool({
      inputSchema: { device: DEVICE_ARG },
      handler: async (a) => {
        const t = await ctx.target(a.device);
        return acted(t, () => t.command({ type: "pause" }), "Paused.", silenced);
      },
    }),
    stop: defineTool({
      inputSchema: { device: DEVICE_ARG },
      handler: async (a) => {
        const t = await ctx.target(a.device);
        return acted(
          t,
          () => t.command({ type: "stop" }),
          "Stopped.",
          (_b, n) => n.playState?.state === "stop",
        );
      },
    }),
    next_track: defineTool({
      inputSchema: { device: DEVICE_ARG },
      handler: async (a) => {
        const t = await ctx.target(a.device);
        return acted(
          t,
          () => t.command({ type: "nextTrack" }),
          "Skipped to the next track.",
          trackMoved,
        );
      },
    }),
    previous_track: defineTool({
      inputSchema: { device: DEVICE_ARG },
      handler: async (a) => {
        const t = await ctx.target(a.device);
        return acted(
          t,
          () => t.command({ type: "previousTrack" }),
          "Went back to the previous track.",
          trackMoved,
        );
      },
    }),
    seek: defineTool({
      inputSchema: {
        device: DEVICE_ARG,
        position_seconds: z
          .number()
          .min(0)
          .optional()
          .describe("Position in the current track, in seconds."),
        relative_seconds: z
          .number()
          .optional()
          .describe(
            "Instead: seconds from where it is now, back when negative ('go back 30 seconds').",
          ),
      },
      handler: async (a) => {
        const t = await ctx.target(a.device);
        const s = t.snapshot();
        if ((a.position_seconds == null) === (a.relative_seconds == null))
          return err("Give position_seconds or relative_seconds, one of them.");
        // from where it is now (0.16.0: a relative seek had needed the position first)
        const at = s.position?.position ?? s.playState?.position ?? 0;
        const wanted = Math.max(0, a.position_seconds ?? at + (a.relative_seconds ?? 0));
        // where it lands is the device layer's to say (seekLanding): into the track's last second,
        // or past it, the next track
        const land = seekLanding(wanted, s);
        if ("next" in land)
          return acted(
            t,
            () => t.command({ type: "seek", positionSecs: wanted }),
            "Went on to the next track.",
            trackMoved,
          );
        return acted(
          t,
          () => t.command({ type: "seek", positionSecs: wanted }),
          `Moved to ${land.at}s.`,
          (_b, n) => Math.abs((n.position?.position ?? n.playState?.position ?? -99) - land.at) < 3,
        );
      },
    }),
    play_queue_item: defineTool({
      inputSchema: {
        device: DEVICE_ARG,
        id: z.number().int().describe("Queue item id from list_queue."),
      },
      handler: async (a) => {
        const t = await ctx.target(a.device);
        return acted(
          t,
          () => t.command({ type: "playQueueId", queueId: a.id }),
          `Playing queue item ${String(a.id)}.`,
          itemReached(a.id),
        );
      },
    }),
    set_shuffle: defineTool({
      inputSchema: {
        device: DEVICE_ARG,
        on: z.boolean(),
      },
      handler: async (a) => {
        const t = await ctx.target(a.device);
        const mode = a.on ? "all" : "off";
        return acted(
          t,
          () => t.command({ type: "setShuffle", mode }),
          `Shuffle ${a.on ? "on" : "off"}.`,
          (_b, n) => n.playState?.mode_shuffle === mode,
        );
      },
    }),
    set_repeat: defineTool({
      inputSchema: {
        device: DEVICE_ARG,
        mode: z
          .enum(["off", "all", "one"])
          .describe("off, all (the whole queue) or one (the current track)."),
      },
      handler: async (a) => {
        const t = await ctx.target(a.device);
        const mode = a.mode;
        return acted(
          t,
          () => t.command({ type: "setRepeat", mode }),
          `Repeat ${mode}.`,
          (b, n) =>
            n.playState?.mode_repeat !== b.playState?.mode_repeat ||
            n.playState?.mode_repeat === mode,
        );
      },
    }),
    // ---- volume
    set_volume: defineTool({
      inputSchema: {
        device: DEVICE_ARG,
        volume_percent: z.number().min(0).max(100).describe("The volume to set, 0–100."),
      },
      handler: async (a) => {
        const t = await ctx.target(a.device);
        const s = t.snapshot();
        const none = noVolume(s);
        if (none) return err(none);
        if (stepsOnly(s))
          return err(
            "This streamer turns its amplifier up or down by steps and has no level to set. Use change_volume.",
          );
        const top = volumeTop(s);
        const asked = a.volume_percent;
        const capped = top != null && asked > top.percent;
        const target = capped ? top.percent : asked;
        return acted(
          t,
          () => t.command({ type: "setVolumePercent", percent: asked }),
          `Volume set to ${target}%${capped ? ` (${top.why})` : ""}.`,
          (_b, n) => Math.abs((n.zoneState?.volume_percent ?? -99) - target) <= 1,
        );
      },
    }),
    change_volume: defineTool({
      inputSchema: {
        device: DEVICE_ARG,
        steps: z
          .number()
          .int()
          .min(-20)
          .max(20)
          .describe("Steps up (positive) or down (negative)."),
      },
      handler: async (a) => {
        const t = await ctx.target(a.device);
        const s = t.snapshot();
        const none = noVolume(s);
        if (none) return err(none);
        const up = a.steps > 0;
        const said = `Volume ${up ? "up" : "down"} ${Math.abs(a.steps)} ${Math.abs(a.steps) === 1 ? "step" : "steps"}`;
        const send = (): Promise<void> => t.command({ type: "volumeStepChange", delta: a.steps });
        const atOnce = (): boolean => true;
        // the amplifier takes the steps and reports no level, so there is none to wait for
        if (stepsOnly(s)) return acted(t, send, `${said}.`, atOnce);
        // at the end the steps lead to, nothing changes: said, and no change waited for
        const top = volumeTop(s) ?? { percent: 100, why: "the loudest it goes" };
        const level = s.zoneState?.volume_percent;
        if (level != null && (up ? level >= top.percent : level <= 0 || a.steps === 0))
          return acted(
            t,
            () => Promise.resolve(),
            `The volume stays at ${level}%${up ? `, ${top.why}` : ""}.`,
            atOnce,
          );
        return acted(
          t,
          send,
          (n, confirmed) => {
            const now = n.zoneState?.volume_percent;
            if (!confirmed) return `${said}.`;
            return `${said}, now ${now ?? "?"}%${up && now === top.percent ? ` (${top.why})` : ""}.`;
          },
          (b, n) => n.zoneState?.volume_percent !== b.zoneState?.volume_percent,
        );
      },
    }),
    set_mute: defineTool({
      inputSchema: {
        device: DEVICE_ARG,
        muted: z.boolean(),
      },
      handler: async (a) => {
        const t = await ctx.target(a.device);
        return acted(
          t,
          () => t.command({ type: "setMute", mute: a.muted }),
          a.muted ? "Muted." : "Unmuted.",
          (_b, n) => n.zoneState?.mute === a.muted,
        );
      },
    }),
    // ---- presets / sources / power / devices
    recall_preset: defineTool({
      inputSchema: {
        device: DEVICE_ARG,
        preset_id: PRESET_ARG,
      },
      handler: async (a) => {
        const t = await ctx.target(a.device);
        const s = t.snapshot();
        const preset = (s.presets?.presets ?? []).find((p) => p.id === a.preset_id);
        if (!preset) return err(`No preset ${String(a.preset_id)}. Use list_presets.`);
        const asked = Date.now();
        return acted(
          t,
          () => t.command({ type: "recallPreset", presetId: a.preset_id }),
          `Recalled preset ${String(a.preset_id)}${preset.name ? ` (${preset.name})` : ""}.`,
          // one already playing may change nothing: given a second to move, it is confirmed by
          // its playing
          (b, n) =>
            trackMoved(b, n) ||
            (Date.now() - asked > 1000 &&
              n.playState?.state === "play" &&
              litOn(t).has(a.preset_id)),
        );
      },
    }),
    set_source: defineTool({
      inputSchema: {
        device: DEVICE_ARG,
        id: z.string().describe("Source id from list_sources, e.g. MEDIA_PLAYER or IR."),
      },
      handler: async (a) => {
        const t = await ctx.target(a.device);
        const s = t.snapshot();
        const src = (s.sources?.sources ?? []).find((x) => x.id === a.id);
        if (!src) return err(`Unknown source '${String(a.id)}'. Use list_sources.`);
        return acted(
          t,
          () => t.command({ type: "setSource", sourceId: a.id }),
          `Switched to ${src.name}.`,
          (_b, n) => n.zoneState?.source === a.id,
        );
      },
    }),
    set_power: defineTool({
      inputSchema: {
        device: DEVICE_ARG,
        state: z.enum(["on", "standby"]),
      },
      handler: async (a) => {
        const t = await ctx.target(a.device);
        await t.command({ type: "power", power: a.state === "on" ? "ON" : "NETWORK" });
        return ok(a.state === "on" ? "Powering on." : "Going to network standby.");
      },
    }),
    connect_device: defineTool({
      inputSchema: {
        device: z.string().describe("The streamer by name, host or IP (from list_devices)."),
      },
      handler: (a) => {
        // the window's streamer becomes trusted (its pictures, its media servers): on this
        // network only, named as every tool's device argument names one (mcp/toolkit)
        const s = dm.snapshot();
        const named = streamerHostOf(a.device, [...s.devices, ...getSettings().knownDevices]);
        if ("error" in named) return err(named.error);
        dm.connect(named.host);
        return ok(`Connecting to ${named.host}. Call get_status to confirm.`);
      },
    }),
    // ---- sleep timer
    set_sleep_timer: defineTool({
      inputSchema: {
        device: DEVICE_ARG,
        minutes: z
          .number()
          .min(1)
          .max(720)
          .optional()
          .describe("Minutes from now. Omit when using end_of_track."),
        end_of_track: z.boolean().optional().describe("Fire when the current track ends."),
        action: z
          .enum(["pause", "standby"])
          .optional()
          .describe("Defaults to the user's configured action."),
      },
      handler: async (a) => {
        const t = await ctx.target(a.device);
        const s = t.snapshot();
        const action = a.action ?? sleepActionOf(getSettings().sleepAction);
        if (a.end_of_track) {
          const key = sleepTrackKey(s.playState);
          if (key == null) return err("Nothing identifiable is playing — use minutes instead.");
          t.setSleep({ action, minutes: null, firesAt: null, trackKey: key });
          return ok(`Sleep timer armed: ${action} at the end of the current track.`);
        }
        if (typeof a.minutes !== "number") return err("Provide minutes, or end_of_track: true.");
        t.setSleep({
          action,
          minutes: a.minutes,
          firesAt: Date.now() + a.minutes * 60_000,
          trackKey: null,
        });
        return ok(`Sleep timer armed: ${action} in ${a.minutes} minute(s).`);
      },
    }),
    cancel_sleep_timer: defineTool({
      inputSchema: { device: DEVICE_ARG },
      handler: async (a) => {
        const t = await ctx.target(a.device);
        t.setSleep(null);
        return ok("Sleep timer cleared.");
      },
    }),
  };
}
