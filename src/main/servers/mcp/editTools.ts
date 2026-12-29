import { z } from "zod";
import { noLevel } from "./deviceTools";
import { type Schedule, savedSlotFacts } from "@shared/model";
import { resumeTarget } from "@shared/model";
import { getSettings } from "../../data/persist";
import { randomUUID } from "node:crypto";
import { LargeQueueError, presetSave } from "../../media/upnpBrowser";
import { playAlbum } from "../../media/albumPlay";
import { pools as indexPools } from "../../media/mediaIndex";
import {
  type ToolContext,
  type ToolImpl,
  ok,
  err,
  acted,
  queueCleared,
  queueGrew,
  guardSlot,
  scheduleOut,
  freshId,
  defineTool,
  DEVICE_ARG,
  PRESET_ARG,
} from "./toolkit";

// The MCP bridge's edit tools (the writes with a contract: queue edits, preset saves, schedules),
// one of six tool modules split out of mcpServer.ts 2026-09-13; the shapes and helpers they share
// live in ./toolkit.

export function editTools(ctx: ToolContext): Record<string, ToolImpl> {
  const { dm } = ctx;
  return {
    // ---- queue editing (opt-in cluster)
    // the queue edits take device, as list_queue does: ids from another streamer's queue once
    // removed or moved whatever held them in the window's
    remove_queue_item: defineTool({
      inputSchema: {
        device: DEVICE_ARG,
        id: z.number().int().describe("Queue item id from list_queue."),
      },
      handler: async (a) => {
        const t = await ctx.target(a.device);
        const s = t.snapshot();
        const item = (s.queue?.items ?? []).find((i) => i.id === a.id);
        if (!item) return err(`No queue item ${String(a.id)}. Use list_queue.`);
        // with the queue it left, once the streamer says so (0.16.0: a list_queue straight after
        // two removals still counted one of them)
        return acted(
          t,
          () => t.command({ type: "queueDelete", id: a.id }),
          `Removed "${item.metadata?.title ?? `item ${String(a.id)}`}" from the queue.`,
          queueGrew,
        );
      },
    }),
    clear_queue: defineTool({
      inputSchema: { device: DEVICE_ARG },
      handler: async (a) => {
        const t = await ctx.target(a.device);
        const s = t.snapshot();
        const n = s.queue?.total ?? s.queue?.items?.length ?? 0;
        return acted(
          t,
          () => t.command({ type: "queueClear" }),
          `Queue cleared (${n} items removed).`,
          queueCleared,
        );
      },
    }),
    resume_album: defineTool({
      inputSchema: { device: DEVICE_ARG },
      handler: async (a) => {
        // the window's streamer, or another the device argument names: the album is browsed and
        // queued through the one it resumes on
        const t = await ctx.target(a.device);
        const offer = await ctx.resumeOffer();
        if ("reason" in offer) return err(offer.reason);
        const udn = offer.node.serverUdn;
        if (!udn) return err("The album's server is unknown.");
        // the album's id came from the index: a USB server's may have rotted since
        const fresh = await freshId(t.host, udn, offer.node.id);
        if ("error" in fresh) return err(fresh.error);
        let played;
        try {
          played = await playAlbum(t, udn, fresh.id, {
            pick: (tracks) => resumeTarget(offer.run, tracks),
          });
        } catch (e) {
          if (!(e instanceof LargeQueueError)) throw e;
          return err(
            `"${offer.node.title}" lists ${e.tracks} tracks, too many to resume as an album.`,
          );
        }
        if (!played.ok)
          return err(
            played.tracks === 0
              ? "The album could not be read on its server."
              : "The run reached the album's end; nothing to resume.",
          );
        return ok(
          `Resuming "${offer.node.title}" from track ${played.from?.place}, "${played.from?.title}".`,
        );
      },
    }),
    move_queue_item: defineTool({
      inputSchema: {
        device: DEVICE_ARG,
        id: z.number().int().describe("Queue item id from list_queue."),
        to_position: z.number().int().min(0).describe("New 0-based position."),
      },
      handler: async (a) => {
        const t = await ctx.target(a.device);
        const s = t.snapshot();
        const item = (s.queue?.items ?? []).find((i) => i.id === a.id);
        if (!item || item.position == null)
          return err(`No queue item ${String(a.id)}. Use list_queue.`);
        const total = s.queue?.total ?? 0;
        if (a.to_position >= total) return err(`to_position must be below ${total}.`);
        await t.command({
          type: "queueMove",
          id: a.id,
          from: item.position,
          to: a.to_position,
        });
        return ok(
          `Moved "${item.metadata?.title ?? `item ${String(a.id)}`}" to position ${String(a.to_position)}.`,
        );
      },
    }),
    // ---- preset saving (opt-in cluster; explicit-overwrite contract)
    save_queue_as_preset: defineTool({
      inputSchema: {
        preset_id: PRESET_ARG,
        name: z.string().min(1).describe("Name for the saved queue."),
        overwrite: z.boolean().optional().describe("Must be true to replace an occupied slot."),
      },
      handler: async (a) => {
        const s = ctx.connected();
        if ((s.queue?.total ?? 0) === 0) return err("The queue is empty.");
        guardSlot(s, a.preset_id, a.overwrite === true);
        await dm.command({
          type: "queueSavePreset",
          slot: a.preset_id,
          name: a.name,
        });
        return ok(`Saved the queue to preset ${String(a.preset_id)} as "${String(a.name)}".`);
      },
    }),
    repair_preset: defineTool({
      inputSchema: {
        preset_id: PRESET_ARG,
      },
      handler: async (a) => {
        const s = ctx.connected();
        const slot = a.preset_id;
        const preset = (s.presets?.presets ?? []).find((p) => p.id === slot);
        if (!preset) return err(`Preset slot ${slot} is empty.`);
        if (!preset.art_url)
          return err(`Preset ${slot} has no artwork to match on, so it cannot be repaired here.`);
        // The art id survives the object-id churn that breaks presets, which
        // is what makes this a lookup rather than a guess.
        const hits = indexPools().flatMap((pool) =>
          pool.albums.filter((alb) => alb.artUrl != null && alb.artUrl === preset.art_url),
        );
        if (hits.length === 0)
          return err(
            `Nothing in the library index matches preset ${slot}'s artwork. Build the index for the server that holds it (rebuild_library_index) and try again.`,
          );
        if (hits.length > 1)
          return err(
            `Preset ${slot}'s artwork matches ${hits.length} albums, so the right one is ambiguous — repair it from the app instead.`,
          );
        const match = hits[0];
        if (!match.serverUdn)
          return err("The matched album has no server — index may be mid-build.");
        // the index's id may be from before a re-mint, which is often what broke the preset
        const fresh = await freshId(s.connection.host, match.serverUdn, match.id);
        if ("error" in fresh) return err(fresh.error);
        const { serverUdn } = match;
        const { host } = s.connection;
        await dm.savePreset(slot, () => presetSave(host, serverUdn, fresh.id, slot));
        return ok({
          preset_id: slot,
          repaired_to: match.title,
          artist: match.artist ?? null,
          server: match.serverName ?? null,
        });
      },
    }),
    save_playing_to_preset: defineTool({
      inputSchema: {
        preset_id: PRESET_ARG,
        name: z
          .string()
          .optional()
          .describe("Optional rename (the firmware derives a name otherwise)."),
        overwrite: z.boolean().optional().describe("Must be true to replace an occupied slot."),
      },
      handler: async (a) => {
        const s = ctx.connected();
        if (s.playState?.state !== "play" && s.playState?.state !== "pause") {
          return err("Nothing is playing to save.");
        }
        guardSlot(s, a.preset_id, a.overwrite === true);
        await dm.command({ type: "zoneSavePreset", slot: a.preset_id });
        if (typeof a.name === "string" && a.name.length > 0) {
          await dm.command({ type: "presetRename", slot: a.preset_id, name: a.name });
        }
        return ok(
          `Saved the current playback to preset ${String(a.preset_id)}${a.name ? ` as "${String(a.name)}"` : ""}.`,
        );
      },
    }),
    // A LIBRARY ITEM TO A PRESET WITHOUT PLAYING IT (0.16.0): "wake me at 7 with this album" had
    // to play the album aloud first. The Library's Save as preset: the item by its ids, the slot's
    // name, and the artist recorded beside it for the Presets filter.
    save_media_to_preset: defineTool({
      inputSchema: {
        preset_id: PRESET_ARG,
        server_udn: z.string().describe("From a listing (list_albums, search_library)."),
        object_id: z.string().describe("The album, track or other item's id."),
        name: z
          .string()
          .optional()
          .describe("Optional name (the firmware derives one from the item otherwise)."),
        overwrite: z.boolean().optional().describe("Must be true to replace an occupied slot."),
      },
      handler: async (a) => {
        const s = ctx.connected();
        guardSlot(s, a.preset_id, a.overwrite === true);
        // an id from before a re-mint is found again by content first
        const fresh = await freshId(s.connection.host, a.server_udn, a.object_id);
        if ("error" in fresh) return err(fresh.error);
        const pool = indexPools().find((p) => p.udn === a.server_udn);
        const node =
          pool?.albums.find((n) => n.id === fresh.id) ??
          pool?.tracks.find((n) => n.id === fresh.id);
        const { host } = s.connection;
        await dm.savePreset(a.preset_id, () =>
          presetSave(host, a.server_udn, fresh.id, a.preset_id),
        );
        if (typeof a.name === "string" && a.name.length > 0)
          await dm.command({ type: "presetRename", slot: a.preset_id, name: a.name });
        ctx.saveSettings(
          savedSlotFacts(
            s.systemInfo?.udn,
            a.preset_id,
            { artist: node?.artist ?? null },
            getSettings(),
          ),
        );
        return ok(
          `Saved ${node ? `"${a.name || node.title}"` : "it"} to preset ${String(a.preset_id)}, without playing it.`,
        );
      },
    }),
    // ---- schedules (opt-in cluster; list_schedules lives with Status & lists)
    create_schedule: defineTool({
      inputSchema: {
        time: z
          .string()
          .regex(/^([01]\d|2[0-3]):[0-5]\d$/)
          .describe("Local 24h 'HH:MM', e.g. '07:30'."),
        days: z
          .array(z.number().int().min(0).max(6))
          .min(1)
          .describe("Days it fires: 0 = Sunday … 6 = Saturday."),
        action: z
          .enum(["wake", "standby"])
          .describe("wake = power on (optionally recall a preset); standby = power down."),
        preset_id: z
          .number()
          .int()
          .min(1)
          .max(99)
          .optional()
          .describe("Wake only: preset to recall after powering on."),
        volume_percent: z
          .number()
          .int()
          .min(0)
          .max(100)
          .optional()
          .describe("Wake only: volume to set after the preset settles."),
        enabled: z.boolean().optional().describe("Default true."),
        device: z
          .string()
          .optional()
          .describe(
            "Another streamer it acts on, by name or host from list_devices (its own presets). Default: the streamer the TastyTunes window shows, whichever that is when it fires.",
          ),
      },
      handler: async (a) => {
        if (a.action === "standby" && (a.preset_id != null || a.volume_percent != null)) {
          return err("preset_id and volume_percent only apply to wake schedules.");
        }
        // a schedule names its streamer by udn (0.16.0): reached now, to learn who it is
        let streamer: Schedule["streamer"] = null;
        let at = dm.snapshot();
        if (a.device != null) {
          const t = await ctx.target(a.device);
          at = t.snapshot();
          const udn = at.systemInfo?.udn;
          if (!udn) return err(`${t.name} didn't say who it is. Try again in a moment.`);
          // named whenever it was asked for, the window's own streamer too (0.16.0: one named while
          // the window showed it was saved with none, and later fired on whatever the window showed;
          // the scheduler takes the window's udn as the window)
          streamer = { udn, name: t.name };
        }
        const sched: Schedule = {
          id: randomUUID(),
          enabled: a.enabled !== false,
          time: a.time,
          days: [...new Set(a.days)].sort(),
          action: a.action === "wake" ? "on" : "standby",
          presetId: a.preset_id ?? null,
          volumePercent: a.volume_percent ?? null,
          ...(streamer ? { streamer } : {}),
        };
        ctx.mutateSchedules((list) => [...list, sched]);
        return ok({
          created: scheduleOut(sched),
          note: [
            "Schedules fire only while TastyTunes is running and connected.",
            a.volume_percent != null && noLevel(at) && `${noLevel(at)} volume_percent won't apply.`,
          ]
            .filter(Boolean)
            .join(" "),
        });
      },
    }),
    set_schedule_enabled: defineTool({
      inputSchema: {
        id: z.string().describe("Schedule id from list_schedules."),
        enabled: z.boolean(),
      },
      handler: (a) => {
        const found = getSettings().schedules.find((x) => x.id === a.id);
        if (!found) return err(`No schedule '${String(a.id)}'. Use list_schedules.`);
        ctx.mutateSchedules((list) =>
          list.map((x) => (x.id === a.id ? { ...x, enabled: a.enabled } : x)),
        );
        return ok(`Schedule ${a.enabled ? "enabled" : "disabled"}.`);
      },
    }),
    delete_schedule: defineTool({
      inputSchema: { id: z.string().describe("Schedule id from list_schedules.") },
      handler: (a) => {
        const found = getSettings().schedules.find((x) => x.id === a.id);
        if (!found) return err(`No schedule '${String(a.id)}'. Use list_schedules.`);
        ctx.mutateSchedules((list) => list.filter((x) => x.id !== a.id));
        return ok("Schedule deleted.");
      },
    }),
  };
}
