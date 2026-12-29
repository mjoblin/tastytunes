import type { Schedule } from "@shared/model";
import { useStore } from "@/store";
import { undoable } from "@/lib/undoStep";

// A SCHEDULE ADDED OR DELETED, each at once with its undo (0.20.0, lint undo-step). What one says (its
// time, its days, whether it is on) is a setting of its own, changed where it is read.

const kept = (): Schedule[] => useStore.getState().settings.schedules;
const save = (schedules: Schedule[]): void => void useStore.getState().saveSettings({ schedules });
const named = (s: Schedule): string => `${s.time} ${s.action === "on" ? "Wake" : "Standby"}`;

export function addSchedule(): void {
  const made: Schedule = {
    id: Math.random().toString(36).slice(2, 10),
    // Off until armed — adding a card must never schedule anything by itself.
    enabled: false,
    time: "07:30",
    days: [1, 2, 3, 4, 5],
    action: "on",
    presetId: null,
    volumePercent: null,
  };
  save([...kept(), made]);
  undoable("Add Schedule", () => {
    const now = kept().find((s) => s.id === made.id);
    if (!now) return;
    // taking it away once it says something would take that too, as a playlist's does
    if (
      Object.entries(now).some(
        ([k, v]) => v != null && String(v) !== String(made[k as keyof Schedule]),
      )
    )
      return {
        refused: `Kept the ${named(now).toLowerCase()} schedule, which changed after it was added.`,
      };
    save(kept().filter((s) => s.id !== made.id));
  });
}

/** What one says changed, as a setting is: no step of undo, the field is there to change back. */
export const changeSchedule = (id: string, patch: Partial<Schedule>): void =>
  save(kept().map((s) => (s.id === id ? { ...s, ...patch } : s)));

export function deleteSchedule(id: string): void {
  const list = kept();
  const at = list.findIndex((s) => s.id === id);
  const gone = list[at];
  if (!gone) return;
  save(list.filter((s) => s.id !== id));
  undoable(
    `Delete the ${named(gone)} Schedule`,
    // back where it was, in the list as it is now: one added or changed since stays
    () => {
      if (!kept().some((s) => s.id === id)) save(kept().toSpliced(at, 0, gone));
    },
    { said: `Deleted the ${named(gone).toLowerCase()} schedule` },
  );
}
