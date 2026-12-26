/**
 * WHERE SEARCH WAS LEFT (0.20.0, display/PageSearch), kept while the page lives: the words typed,
 * how far the list was scrolled, and what stood open in it (a kind's "Show more", a station's
 * songs), so a Search come back to is as long as it was and its place is there to return to. What
 * it held comes a moment later (the plays, the finds), so it is put back as the list grows, until it
 * is there, a finger moves it, or new words are typed: what they find starts at the top.
 */
export class SearchPlace {
  query = "";
  private scroll = 0;
  /** Where a list come back to is still on its way to; 0 once it is there. */
  private back = 0;
  private readonly open = new Set<string>();

  /** New words: their finds from the top, nothing open (a space typed after them finds the same). */
  type(query: string): void {
    if (query.trim() !== this.query.trim()) this.open.clear();
    this.query = query;
    this.scroll = 0;
    this.back = 0;
  }

  /** The list is drawn again, on its way back to where it was. */
  comeBack(): void {
    this.back = this.scroll;
  }

  /** Puts the list where it was, as far as it reaches yet. */
  put(list: { scrollTop: number }): void {
    if (this.back <= 0) return;
    list.scrollTop = this.back;
    if (list.scrollTop >= this.back - 1) this.back = 0;
  }

  /** A finger on the list: it is where they have it. */
  take(): void {
    this.back = 0;
  }

  /** The list was scrolled to here, by the reader or on its way back. */
  scrolled(top: number): void {
    if (this.back <= 0) this.scroll = top;
  }

  isOpen(id: string): boolean {
    return this.open.has(id);
  }

  setOpen(id: string, open: boolean): void {
    if (open) this.open.add(id);
    else this.open.delete(id);
  }
}
