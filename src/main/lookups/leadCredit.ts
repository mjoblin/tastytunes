// A CREDIT'S LEAD ARTIST, for the lookups that find a record by a credit naming several artists
// (radio song covers since 0.17.0, an album's notes and cover and a track's credits since 0.18.0). A station or AirPlay
// joins the names its own way ("NURKO & Dia Frampton") while MusicBrainz writes its own ("NURKO
// feat. Dia Frampton"), so a search by the whole credit can miss a record MusicBrainz has. The
// lead name finds it, and a record counts only when it credits that artist.

import { creditNames } from "@shared/credits";

/** A MusicBrainz artist credit, one name of it: as written on the record, and the artist's own. */
export interface MbCredit {
  name?: string;
  joinphrase?: string;
  artist?: { name?: string };
}

/** Letters and digits only, lower-cased, marks dropped: "Hey, Soul Sister" and "Hey Soul
 *  Sister" agree, and so do "Beyoncé" and "Beyonce". */
export const looseKey = (s: string): string =>
  s
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "");

/** The artists a credit names, in its order: "ISOxo, PYRO, ss3bby & Dj Rennessy" → four,
 *  "Sam Fender feat. Olivia Dean" → two. A lookup may split at a word that can be part of a name
 *  ("with", "x", "+"), all but "and" (a station writes a band's "&" so), since what it finds is held
 *  to the credit MusicBrainz has (creditsLead); whether a joined name is one band is MusicBrainz's to
 *  say too (artistInfo creditArtist asks the whole credit first). */
export const creditParts = (artist: string): string[] =>
  creditNames(artist, (_left, _right, word) => word !== "and");

/** The first artist a credit names: "Sam Fender feat. Olivia Dean" → "Sam Fender", "Lady
 *  Gaga & Bruno Mars" → "Lady Gaga", "ROSE, Bruno Mars" → "ROSE". A band whose name holds an
 *  ampersand or a comma still matches (see creditsLead). */
export const leadArtist = (artist: string): string => creditParts(artist)[0] || artist.trim();

/** A credit's lead artist when it names several ("NURKO & Dia Frampton" → "NURKO"), else null. */
export function joinedLead(artist: string): string | null {
  const lead = leadArtist(artist);
  return looseKey(lead) !== "" && looseKey(lead) !== looseKey(artist) ? lead : null;
}

/** Whether a record's credit names the lead artist (a looseKey): one of its artists by name, or
 *  the credit as written starting with it ("Mumford & Sons" for "Mumford"). */
export function creditsLead(credit: MbCredit[] | undefined, lead: string): boolean {
  if (!lead || !credit?.length) return false;
  const phrase = looseKey(
    credit.map((a) => `${a.name ?? a.artist?.name ?? ""}${a.joinphrase ?? ""}`).join(""),
  );
  return (
    credit.some(
      (a) => looseKey(a.name ?? "") === lead || looseKey(a.artist?.name ?? "") === lead,
    ) || phrase.startsWith(lead)
  );
}
