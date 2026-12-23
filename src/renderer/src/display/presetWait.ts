/**
 * A PRESET'S TAP AND ITS ANSWER ON A SECOND SCREEN (0.18.0): a tapped preset has its answer when its
 * row lights, or when the app marks it as having played nothing. A MARK THAT STOOD AT THE TAP IS NOT
 * THIS TAP'S ANSWER (an earlier try's, a server since turned on): counted only once the row has been
 * seen without it since the tap. Taken as it stood, the wait ended in the instant it began, and the
 * row tapped again said nothing until it lit or the mark came back.
 */

type PresetRowFacts = { lit: boolean; dead: boolean };

/** Whether the tapped preset's row answers the tap, given whether an earlier mark still stands. */
export const presetAnswered = (row: PresetRowFacts | undefined, markStands: boolean): boolean =>
  row != null && (row.lit || (row.dead && !markStands));

/** Whether a mark that stood at the tap still stands: until the row is seen without it, then never. */
export const markStillStands = (stands: boolean, row: PresetRowFacts | undefined): boolean =>
  stands && row?.dead === true;
