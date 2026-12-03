/** "26 years ago today" (0.17.0-rc.5): the one home for the words a date that falls today adds
 *  to the line stating it (shared/yearsAgo decides when). */
export const yearsAgoText = (years: number): string =>
  `${years} ${years === 1 ? "year" : "years"} ago today`;
