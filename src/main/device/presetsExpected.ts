import type { PresetItem, Presets } from "@shared/smoip";
import { slotsAfterMove } from "./presetSlots";

/** How long an edit stands with the streamer's list still as before it: its own word on a write comes
 *  some four seconds after, and past this it is believed over the edit. */
export const EDIT_STANDS_MS = 10_000;

/** A slot's name, or null for an empty slot (an unnamed preset is an empty name). */
type SlotName = string | null;

interface Edit {
  until: number;
  /** Each slot it changes: what was there, and what is there after (undefined: something). */
  at: ReadonlyMap<number, { was: SlotName; is: SlotName | undefined }>;
  apply(presets: PresetItem[]): PresetItem[];
}

const inSlots = (presets: readonly PresetItem[]): Map<number, string> =>
  new Map(presets.flatMap((p) => (p.id != null ? [[p.id, p.name ?? ""] as const] : [])));

/**
 * THE APP'S OWN PRESET EDITS, STANDING UNTIL THE STREAMER'S LIST SHOWS THEM (0.20.0). The streamer
 * answers a save, a move, a rename or a delete at once and lists it some four seconds later. Read
 * literally meanwhile, its list called a slot just filled free, so a second save went over the first
 * unasked, and a preset just moved still answered to its old slot, where another now was. So every
 * list from the streamer comes through here: an edit it doesn't show yet is made on it, one it
 * shows is done with, and one it contradicts (another app's change since) gives way to it.
 */
export class PresetsExpected {
  private edits: Edit[] = [];

  /** Whether an edit still waits for the streamer's list. */
  get waiting(): boolean {
    return this.edits.length > 0;
  }

  /** The streamer's list as it stands with the app's edits. */
  over(data: Presets, now = Date.now()): Presets {
    let presets = data.presets ?? [];
    const taken: number[] = [];
    this.edits = this.edits.filter((edit) => {
      const names = inSlots(presets);
      const at = (slot: number): SlotName => names.get(slot) ?? null;
      const each = [...edit.at];
      if (now > edit.until) return false;
      if (each.every(([slot, { is }]) => (is === undefined ? names.has(slot) : at(slot) === is)))
        return false;
      if (!each.every(([slot, { was }]) => at(slot) === was)) return false;
      presets = edit.apply(presets);
      taken.push(...each.flatMap(([slot, { is }]) => (is === undefined ? [slot] : [])));
      return true;
    });
    return { ...data, presets, ...(taken.length > 0 ? { taken } : {}) };
  }

  /** One preset to another's slot, those between closing up. */
  moved(list: readonly PresetItem[], from: number, to: number): () => void {
    const seats = slotsAfterMove(list, from, to);
    const names = inSlots(list);
    const at = new Map([...names].map(([slot, name]) => [slot, { was: name, is: name }]));
    for (const [slot, seat] of seats) at.set(seat, { was: names.get(seat)!, is: names.get(slot)! });
    for (const [slot, { was, is }] of at) if (was === is && !seats.has(slot)) at.delete(slot);
    if (at.size === 0) return () => {};
    return this.add(at, (presets) =>
      presets
        .map((p) => (p.id != null && seats.has(p.id) ? { ...p, id: seats.get(p.id)! } : p))
        .toSorted((a, b) => (a.id ?? Infinity) - (b.id ?? Infinity)),
    );
  }

  renamed(list: readonly PresetItem[], slot: number, name: string): () => void {
    const was = inSlots(list).get(slot);
    if (was == null) return () => {};
    return this.add(new Map([[slot, { was, is: name }]]), (presets) =>
      presets.map((p) => (p.id === slot ? { ...p, name } : p)),
    );
  }

  deleted(list: readonly PresetItem[], slot: number): () => void {
    const was = inSlots(list).get(slot);
    if (was == null) return () => {};
    return this.add(new Map([[slot, { was, is: null }]]), (presets) =>
      presets.filter((p) => p.id !== slot),
    );
  }

  /** A save to an empty slot: taken, though the streamer can't say yet by what. */
  saved(list: readonly PresetItem[], slot: number): () => void {
    if (inSlots(list).has(slot)) return () => {};
    return this.add(new Map([[slot, { was: null, is: undefined }]]), (presets) => presets);
  }

  /** Another streamer's list: nothing here is about it. */
  clear(): void {
    this.edits = [];
  }

  /** Notes an edit, and answers how to take it back (the streamer refused it). */
  private add(at: Edit["at"], apply: Edit["apply"]): () => void {
    const edit: Edit = { until: Date.now() + EDIT_STANDS_MS, at, apply };
    this.edits.push(edit);
    return () => {
      this.edits = this.edits.filter((e) => e !== edit);
    };
  }
}
