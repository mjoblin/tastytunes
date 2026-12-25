import { listed } from "@shared/listed";

/** Tracks by their places as words: "track 7", "tracks 1 to 4 and 7"; a set's by disc, each disc's
 *  numbers its own (as the credit grid and the track rows number them): "tracks 1 to 4 on disc 2". */
export function tracksWords(on: readonly number[], discs?: readonly number[]): string {
  if (!discs || discs.length < 2) return runWords(on);
  const parts: string[] = [];
  let start = 0;
  discs.forEach((count, d) => {
    const mine = on.filter((i) => i >= start && i < start + count).map((i) => i - start);
    if (mine.length) parts.push(`${runWords(mine)} on disc ${d + 1}`);
    start += count;
  });
  return listed(parts);
}

function runWords(on: readonly number[]): string {
  const runs: string[] = [];
  for (let i = 0; i < on.length; i++) {
    let j = i;
    while (j + 1 < on.length && on[j + 1] === on[j] + 1) j++;
    runs.push(
      j > i + 1
        ? `${on[i] + 1} to ${on[j] + 1}`
        : j === i + 1
          ? `${on[i] + 1}, ${on[j] + 1}`
          : `${on[i] + 1}`,
    );
    i = j;
  }
  return `${on.length === 1 ? "track" : "tracks"} ${listed(runs)}`;
}
