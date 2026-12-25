/** What a second screen's Library says in place of its cards: reading, none, no match. */
export function PageQuiet({ children }: { children: React.ReactNode }): React.JSX.Element {
  return (
    <div
      data-page-library-quiet
      className="flex flex-1 items-start justify-center px-8 pt-16 text-center text-[15px] text-dim"
    >
      {children}
    </div>
  );
}
