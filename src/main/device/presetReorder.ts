import type { Presets } from "@shared/smoip";
import { slotsAfterMove, type SlotPreset } from "./presetSlots";

type Step = readonly [from: number, to: number];

/** What a reorder asks of the streamer: its list, and one preset sent to another slot. */
export interface PresetBank {
  list(): Promise<Presets | null>;
  move(from: number, to: number): Promise<void>;
}

/** One preset to another's place, those between closing up (slotsAfterMove), by way of `spare`: each
 *  step goes into the slot the last one emptied. None when either slot holds nothing. */
export function reorderSteps(
  presets: readonly SlotPreset[],
  from: number,
  to: number,
  spare: number,
): Step[] {
  const cameFrom = new Map([...slotsAfterMove(presets, from, to)].map(([was, is]) => [is, was]));
  if (cameFrom.size === 0) return [];
  const steps: Step[] = [[from, spare]];
  let empty = from;
  while (empty !== to) {
    const next = cameFrom.get(empty)!;
    steps.push([next, empty]);
    empty = next;
  }
  return [...steps, [spare, to]];
}

const slotsOf = (presets: readonly SlotPreset[]): number[] =>
  presets.flatMap((p) => (p.id != null ? [p.id] : []));

/**
 * ONE PRESET MOVED TO ANOTHER'S PLACE, NONE ERASED. The streamer's own move puts a preset in a slot
 * and whatever was there is gone, so a reorder is a run of moves, each into an empty slot: the preset
 * out to a spare one, those between along by one, and the preset into the place left. `shown` is the
 * list with the app's edits the streamer may not list yet: a slot it fills is never the spare. With
 * every slot filled nothing is sent. A step that fails is followed by the steps made, taken back.
 */
export async function reorderPresets(
  bank: PresetBank,
  from: number,
  to: number,
  shown: readonly SlotPreset[],
): Promise<void> {
  const listed = await bank.list();
  if (!listed) throw new Error("The presets couldn't be read");
  const filled = new Set([...slotsOf(listed.presets ?? []), ...slotsOf(shown)]);
  let spare = listed.max_presets ?? 99;
  while (filled.has(spare)) spare--;
  if (spare < 1) throw new Error("Every preset slot is filled");
  const steps = reorderSteps(listed.presets ?? [], from, to, spare);
  if (steps.length === 0) throw new Error("The presets have changed");
  const made: Step[] = [];
  for (const step of steps) {
    try {
      await bank.move(...step);
    } catch (err) {
      await takeBack(bank, made, step).catch(() => {});
      throw err;
    }
    made.push(step);
  }
}

/** The steps made, undone last first, by the list as it now is: the step that failed may have landed
 *  with its answer lost. Each into an empty slot too. */
async function takeBack(bank: PresetBank, made: readonly Step[], failed: Step): Promise<void> {
  const filled = new Set(slotsOf((await bank.list())?.presets ?? []));
  for (const [was, is] of [...made, failed].toReversed()) {
    if (!filled.has(is) || filled.has(was)) continue;
    await bank.move(is, was);
    filled.delete(is);
    filled.add(was);
  }
}
