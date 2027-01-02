/*
 * WHAT IS NAMED ALONG A CHART'S FOOT (0.20.0): as many of its years, months, minutes or tracks as
 * there is room for, in round steps, none touching. Each chart had its own rule by a count alone (a
 * label every fifth year, track numbers every fifth past twenty, a waveform's start, middle and
 * end), so a wide one was left nearly unnamed. Widths are the mono figures' own: a little over half
 * their size each.
 */

/** A 10px mono character's width. */
const CHAR = 6;
/** The room a label takes along the foot, by its characters, with a clear gap after it. */
export const roomFor = (chars: number): number => chars * CHAR + 20;
/** The clear space kept between a label in the middle and one at an end. */
const END_GAP = 12;

/** The smallest step whose labels have `room`, when one unit is `each` wide; the largest when none
 *  does. */
export const fitStep = (each: number, steps: readonly number[], room: number): number =>
  steps.find((n) => n * each >= room) ?? steps[steps.length - 1];

/** Whether a label centered at `x` clears those at the two ends of a foot `width` wide. */
const clearsEnds = (
  x: number,
  chars: number,
  width: number,
  first: number,
  last: number,
): boolean => {
  const half = (chars * CHAR) / 2;
  return x - half >= first * CHAR + END_GAP && x + half <= width - last * CHAR - END_GAP;
};

/** The whole minutes named under a track's waveform between its start and its end, in seconds:
 *  none until the width is known. `written` is how a time is written (fmtTime). */
export function minutesNamed(
  duration: number,
  width: number,
  written: (secs: number) => string,
): number[] {
  if (!(duration > 0) || !Number.isFinite(width)) return [];
  const end = written(duration).length;
  const step =
    60 * fitStep((width * 60) / duration, [1, 2, 3, 5, 10, 15, 20, 30, 60], roomFor(end));
  const out: number[] = [];
  for (let at = step; at < duration; at += step)
    if (clearsEnds((at / duration) * width, written(at).length, width, written(0).length, end))
      out.push(at);
  return out;
}

/** The months as they are named along a foot. */
export const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

/** The widest and the narrowest a month's bar is drawn, and the least space between two. */
export const MONTH_BAR = { max: 18, min: 3, gap: 2 };

/** The months named under a run of monthly bars between the first and the last, which are named in
 *  full at its ends: each by its name, a January by its year, and where months run close, years
 *  alone. `at` is the middle of its bar, in pixels; none until the width is known. */
export function monthsNamed(
  months: ReadonlyArray<{ year: number; month: number; label: string }>,
  width: number,
): Array<{ text: string; at: number }> {
  const n = months.length;
  if (n < 3 || !Number.isFinite(width)) return [];
  const bar = Math.min(
    MONTH_BAR.max,
    Math.max(MONTH_BAR.min, (width - MONTH_BAR.gap * (n - 1)) / n),
  );
  const each = (width - bar) / (n - 1);
  const step = fitStep(each, [1, 2, 3, 6, 12, 24, 60, 120], roomFor(4));
  const [first, last] = [months[0].label.length, months[n - 1].label.length];
  return months.flatMap(({ year, month }, i) => {
    const on = step < 12 ? month % step === 0 : month === 0 && year % (step / 12) === 0;
    const text = month === 0 ? String(year) : MONTHS[month];
    const at = bar / 2 + i * each;
    return on && i > 0 && i < n - 1 && clearsEnds(at, text.length, width, first, last)
      ? [{ text, at }]
      : [];
  });
}

/** Which of an album's tracks carry their number under their bar, `each` from one to the next: all
 *  of them where there is room, else the playing one, each disc's first, the album's last, and as
 *  many between as fit in even steps. `places` is each track's place on its disc, from 0, and
 *  `chars` the longest number's. */
export function numbersShown(
  places: readonly number[],
  playing: number,
  each: number,
  chars: number,
): ReadonlySet<number> {
  const room = chars * CHAR + 4;
  const step = fitStep(each, [1, 2, 5, 10, 20], room);
  const shown = new Set<number>();
  const put = (i: number): void => {
    if ([...shown].every((j) => Math.abs(i - j) * each >= room)) shown.add(i);
  };
  if (playing >= 0) put(playing);
  places.forEach((p, i) => p === 0 && put(i));
  if (places.length) put(places.length - 1);
  // every second from the first (1, 3, 5), and the round ones of a longer step (5, 10, 15)
  places.forEach((p, i) => (step === 2 ? p % 2 === 0 : (p + 1) % step === 0) && put(i));
  return shown;
}
