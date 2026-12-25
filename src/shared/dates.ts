/** The year a date string starts with ("1997-01-29", "1997"), or null. */
export function yearOf(date: string | null | undefined): number | null {
  const y = /^(\d{4})/.exec(date ?? "")?.[1];
  return y ? Number(y) : null;
}
