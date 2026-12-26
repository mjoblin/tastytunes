import { useEffect, useState } from "react";
import { nameKey } from "@shared/keys";
import { TRACK_SETTLE_MS } from "@/components/notes/useNotes";
import { albumPageKey } from "./linerPage";
import type { LinerSubject } from "./useLinerSubject";

/**
 * ONE SETTLE FOR THE SCREEN (0.18.0, Fable's second read 4): whether the subject's album has stood
 * long enough to ask the world about it. Skipping through albums with the screen open must not
 * stack a match, notes and listings for each behind MusicBrainz's one a second (the track's notes
 * already wait out a skip, TRACK_SETTLE_MS; this is the same wait for the rest). The first album
 * the screen shows, and an album or artist held from a page, ask at once; a change of album while
 * the screen is shown waits. The album alone is what changes it: a track change within the album
 * (its tracks naming different artists among them, or its other disc), or a held album beginning to
 * play, changes nothing.
 */
export function useSubjectSettled(subject: LinerSubject | null): boolean {
  const id = subject
    ? subject.held === "artist"
      ? `artist:${nameKey(subject.artist)}`
      : `album:${albumPageKey(subject.album)}`
    : null;
  const held = subject?.held != null;
  const [settled, setSettled] = useState(id);
  useEffect(() => {
    if (id === settled) return;
    if (held) {
      setSettled(id);
      return;
    }
    const timer = window.setTimeout(() => setSettled(id), TRACK_SETTLE_MS);
    return () => window.clearTimeout(timer);
  }, [id, settled, held]);
  return id === settled;
}
