// WHAT THE LOOKUPS TELL THE LOG (0.18.0): why a cover or a track's or album's notes came without
// what was asked for, so "nothing to show" can be told apart from "MusicBrainz didn't answer".
// ipc/lookups sets where each kind goes (the app's log, under "covers" and "notes").
import type { Fetched } from "./mb";

/** Why a MusicBrainz request gave no answer, as the log says it. */
export const troubleOf = (got: Fetched): string =>
  got.kind === "error" && got.status === 503
    ? "MusicBrainz busy (503)"
    : got.kind === "error" && got.status != null
      ? `MusicBrainz answered ${got.status}`
      : "MusicBrainz didn't answer";

let notes: (text: string) => void = () => {};
/** Where the notes' lookups tell an answer that went unanswered, in whole or in part. */
export function setNotesReport(fn: (text: string) => void): void {
  notes = fn;
}
export function notesReport(text: string): void {
  notes(text);
}
