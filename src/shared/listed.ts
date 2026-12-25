/**
 * NAMES AS A LIST IN WORDS, ONE HOME (0.19.0): "A", "A and B", "A, B and C", with no serial comma
 * in a short list (the writing guide); past `max` of them, "A, B and 3 more"; `and` for a list
 * joined another way (an artist credit's "&"). The names as given: a caller whose list can say one
 * twice hands in the distinct ones.
 */
export function listed(
  names: readonly string[],
  { max = Infinity, and = "and" }: { max?: number; and?: string } = {},
): string {
  if (names.length <= 1) return names[0] ?? "";
  const shown = names.length > max ? names.slice(0, max) : names.slice(0, -1);
  const last =
    names.length > max ? `${(names.length - max).toLocaleString()} more` : names[names.length - 1];
  return `${shown.join(", ")} ${and} ${last}`;
}
