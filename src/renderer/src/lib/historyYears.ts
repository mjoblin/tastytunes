/**
 * WHICH YEARS HISTORY'S TIMELINE READS AS IT OPENS (0.20.0). The record is a file a year, and the
 * newest is enough for most of one; the years before wait for "Show <year>". A year's first month
 * takes the one before with it: on January 1 the Timeline held that day alone, and its Period and
 * Source filters, offered from what is read, were gone. Anything that narrows means the whole
 * record (`all`).
 */
export function yearsToRead(years: readonly number[], now: number, all: boolean): number[] {
  if (all) return [...years];
  const newest = years[years.length - 1];
  const since = new Date(now - 30 * 86_400_000).getFullYear();
  return years.filter((y) => y === newest || y >= since);
}
