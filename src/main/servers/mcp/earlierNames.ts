/**
 * THE NAMES ARGUMENTS HAD BEFORE (0.19.0). One thing has one name in every tool: a preset is
 * preset_id (it was id, slot or preset_id by the tool), a volume is volume_percent (percent in
 * set_volume), a streamer is device (streamer in the history tools). An agent reads the tools' own
 * lists and sees only today's names, but a call can be saved somewhere and sent for years (a Home
 * Assistant automation's recall_preset with id 3, a script's set_volume), so a call by an earlier
 * name is read as today's before its arguments are checked. What 1.0 keeps (ops docs/promises.md):
 * a name here is never taken away, nor given to another argument of the same tool.
 */
const HISTORY = { streamer: "device" };
const SAVE = { slot: "preset_id" };
export const EARLIER_NAMES: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  recall_preset: { id: "preset_id" },
  save_queue_as_preset: SAVE,
  save_playing_to_preset: SAVE,
  save_media_to_preset: SAVE,
  repair_preset: SAVE,
  set_volume: { percent: "volume_percent" },
  list_history: HISTORY,
  history_top: HISTORY,
  history_summary: HISTORY,
  history_elsewhere: HISTORY,
  history_shelves: HISTORY,
  history_on_this_day: HISTORY,
  history_first_listen: HISTORY,
  history_stats: HISTORY,
};

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** A request (or a list of them) with a tool call's earlier argument names as today's; anything
 *  else as it came. An earlier name beside today's is left, for the tool to refuse by name. */
export function withTodaysNames(body: unknown): unknown {
  if (Array.isArray(body)) return body.map(withTodaysNames);
  if (!isRecord(body) || body.method !== "tools/call" || !isRecord(body.params)) return body;
  const { name, arguments: args } = body.params;
  if (typeof name !== "string" || !Object.hasOwn(EARLIER_NAMES, name) || !isRecord(args))
    return body;
  const were = EARLIER_NAMES[name];
  const today = Object.fromEntries(
    Object.entries(args).map(([k, v]) => {
      const now = Object.hasOwn(were, k) ? were[k] : k;
      return [now in args ? k : now, v];
    }),
  );
  return { ...body, params: { ...body.params, arguments: today } };
}
