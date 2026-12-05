import { useStore } from "@/store";
import { cx } from "@/lib/format";

/**
 * A PERSON'S NAME THAT LEADS TO THEM (0.18.0, Liner Notes: the lineup's members, the credits, the
 * artists of what a track samples or is sampled in): with their MusicBrainz id, a button that holds
 * the screen on their Artist tab, every lookup there asked by the id, so a namesake never stands in.
 * Without one, the name as words (a name alone could find someone else).
 */
export function PersonLink({
  name,
  id,
  className,
  children,
}: {
  name: string;
  id: string | null | undefined;
  className?: string;
  children?: React.ReactNode;
}): React.JSX.Element {
  const setLinerHold = useStore((s) => s.setLinerHold);
  if (!id) return <span className={className}>{children ?? name}</span>;
  return (
    <button
      type="button"
      data-liner-person={id}
      aria-label={`Liner Notes for ${name}`}
      onClick={(e) => {
        e.stopPropagation();
        setLinerHold({ artist: name, mbid: id });
      }}
      className={cx(
        "text-left hover:underline decoration-accent/50 underline-offset-2 [-webkit-tap-highlight-color:transparent]",
        className,
      )}
    >
      {children ?? name}
    </button>
  );
}
