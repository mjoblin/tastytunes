import type { BandMember } from "./model";

/*
 * A BAND MEMBER'S INSTRUMENTS AS THE CHART'S COLORS (0.18.0): which of five (or none of them) an
 * instrument named in words is, and which is a member's main one. Shared by the chart's layout
 * (components/liner/bandLayout) and the lineup's filling (lookups/bandLineup), which names only
 * instruments that leave a member's main one as their source has it.
 */

export type RoleKey = "voc" | "drm" | "bass" | "gtr" | "key" | "other";
/** The instruments, in the order that picks a member's main one, and how each reads. A bass
 *  guitar (MusicBrainz's name for most bassists' instrument) is a bass alone, never a guitar too:
 *  it had drawn a guitar stripe on their bar. A bass drum is a drum, and a bass clarinet, a bass
 *  voice and the like no bass at all. */
export const ROLES: ReadonlyArray<readonly [RoleKey, RegExp, string]> = [
  ["voc", /^((lead )?vocals?|rap)$/i, "Vocals"],
  ["drm", /drum|percussion/i, "Drums"],
  [
    "bass",
    /bass(?! (drum|clarinet|flute|oboe|recorder|saxophone|trombone|trumpet|vocal))/i,
    "Bass",
  ],
  ["gtr", /(?<!bass )guitar|banjo|mandolin/i, "Guitar"],
  ["key", /keyboard|piano|synth|organ|mellotron/i, "Keyboards"],
];
/** The instruments in that order, anything else last. */
export const ORDER: readonly RoleKey[] = ["voc", "drm", "bass", "gtr", "key", "other"];
/** Instruments as role keys, the main one first; background vocals aren't one (where nothing
 *  else is named they are "other"). */
export function rolesOf(m: Pick<BandMember, "roles">): RoleKey[] {
  const keys = ROLES.filter(([, re]) => m.roles.some((r) => re.test(r))).map(([k]) => k);
  const other = m.roles.some(
    (r) => !/background vocals/i.test(r) && !ROLES.some(([, re]) => re.test(r)),
  );
  return other ? [...keys, "other"] : keys.length ? keys : ["other"];
}
