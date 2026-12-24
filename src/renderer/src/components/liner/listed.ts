/** "A", "A and B", "A, B and C": distinct names in order. */
export function listed(all: readonly string[]): string {
  const list = [...new Set(all)];
  return list.length <= 1
    ? (list[0] ?? "")
    : `${list.slice(0, -1).join(", ")} and ${list[list.length - 1]}`;
}
