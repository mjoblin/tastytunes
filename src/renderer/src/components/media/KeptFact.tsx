import { FACT_SEP } from "@/lib/mediaFacts";

/**
 * A row's second line with a last fact that is never cut: the names give way to it where the row is
 * narrow, since it is why the row can't be pressed (its library offline, or in none).
 */
export function KeptFact({
  children,
  fact,
}: {
  /** What stands before it: nothing, and the fact stands alone. */
  children?: React.ReactNode;
  fact: string | null;
}): React.JSX.Element {
  if (!fact) return <>{children}</>;
  if (!children) return <>{fact}</>;
  return (
    <span className="flex min-w-0">
      <span className="min-w-0 truncate">{children}</span>
      <span className="shrink-0 whitespace-pre">{`${FACT_SEP}${fact}`}</span>
    </span>
  );
}
