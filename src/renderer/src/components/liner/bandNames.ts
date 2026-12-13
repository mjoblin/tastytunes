/*
 * A BAND CHART BAR'S NAME (0.18.0, Liner Notes): a bar too short for its player's whole name shows
 * as much as it holds rather than cutting it, the surname, then the initials, then nothing; the
 * bar's tip says the name whole either way. Measured against the bar's real width (BandChart).
 */

/** As much of a name as `room` holds: whole, the surname (with an initial where two people in
 *  the chart share it), the initials, or nothing. */
export function fitName(
  name: string,
  room: number,
  measure: (text: string) => number,
  shared: ReadonlySet<string>,
): string {
  const sur = surnameOf(name);
  const short = sur && (shared.has(sur.toLowerCase()) ? `${name.trim()[0]}. ${sur}` : sur);
  for (const t of [name, short, initialsOf(name)]) if (t && measure(t) <= room) return t;
  return "";
}

/** The surname: after the first name, a particle kept with it (Van Halen, de la Rocha) and a
 *  suffix after it (Jr., a numeral: a persona's Papa Emeritus 0 is "Emeritus 0"); null for one
 *  name alone. */
export function surnameOf(name: string): string | null {
  const words = name.trim().split(/\s+/);
  if (words.length < 2) return null;
  let i = words.length - 1;
  if (i > 1 && /^(jr\.?|sr\.?|ii|iii|iv|v|vi|vii|viii|ix|x|\d+)$/i.test(words[i])) i--;
  while (i > 1 && /^(van|von|de|der|den|da|del|della|di|du|la|le|st\.?)$/i.test(words[i - 1])) i--;
  return words.slice(i).join(" ");
}

/** A name's initials, at most three, a lower-case particle's left out: "Aaron Burckhard" is
 *  "AB", "Zack de la Rocha" "ZR". */
export function initialsOf(name: string): string {
  const firsts = name
    .split(/[\s-]+/)
    .map((w) => w.replace(/[^\p{L}]/gu, "")[0] ?? "")
    .filter(Boolean);
  const caps = firsts.filter((c) => c !== c.toLowerCase());
  return (caps.length ? caps : firsts).join("").slice(0, 3).toUpperCase();
}

/** The surnames (lower case) more than one name in the lineup shares (the names its bars are
 *  drawn under). */
export function sharedSurnames(members: ReadonlyArray<{ name: string }>): Set<string> {
  const by = new Map<string, Set<string>>();
  for (const m of members) {
    const sur = surnameOf(m.name)?.toLowerCase();
    if (sur) by.set(sur, (by.get(sur) ?? new Set()).add(m.name));
  }
  return new Set([...by].filter(([, names]) => names.size > 1).map(([sur]) => sur));
}
