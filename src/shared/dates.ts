/** The year a date string starts with ("1997-01-29", "1997"), or null. */
export function yearOf(date: string | null | undefined): number | null {
  const y = /^(\d{4})/.exec(date ?? "")?.[1];
  return y ? Number(y) : null;
}

/** A day as the music services name it ("2027-01-15"), on this computer's calendar. */
export function dayOf(at: number): string {
  const d = new Date(at);
  const two = (n: number): string => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
}

/** Whether a date hasn't come yet, as exact as it is given: a month or a year alone is still to
 *  come only once this one is over ("2027" is not, all through 2027). */
export const stillToCome = (date: string, now = Date.now()): boolean =>
  date > dayOf(now).slice(0, date.length);
