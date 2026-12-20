/** How often, in words: "once", "twice", then a count. */
export const times = (n: number): string => (n === 1 ? "once" : n === 2 ? "twice" : `${n} times`);

/** The Track tab's plays, as Your listening says them: how often and how many to the end, then
 *  when it was last played, its own sentence ("the last today" read as nothing). A single play is
 *  one sentence with its day. `ago` is fmtAgo's word ("today", "3 days ago"). */
export function playsWords(plays: number, listens: number, ago: string): string {
  if (plays === 1) return `Played once, ${ago}.`;
  const ended =
    listens > 0 && listens < plays
      ? `, ${listens} of them to the end`
      : listens === plays
        ? ", each to the end"
        : "";
  return `Played ${times(plays)}${ended}. Last played ${ago}.`;
}
