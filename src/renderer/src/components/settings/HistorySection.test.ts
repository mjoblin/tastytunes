import type { ReactElement, ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SectionProps } from "@/components/settings/SettingsKit";

const h = vi.hoisted(() => ({
  toasts: [] as unknown[],
  answer: (): Promise<unknown> => Promise.resolve(null),
}));
// the section read as the elements it returns, its hooks answering once: there is no DOM here
vi.mock("react", async (orig) => ({
  ...(await orig<typeof import("react")>()),
  useState: (init: unknown) => [init, () => {}],
  useEffect: () => {},
}));
const state = {
  listeningStats: { events: 1200, bytes: 90_000, since: 0, unreadableLines: 0, laterLines: 0 },
  recents: [],
  showToast: (t: unknown) => void h.toasts.push(t),
};
vi.mock("@/store", () => ({ useStore: (read: (s: unknown) => unknown) => read(state) }));
vi.mock("@/api", () => ({ tt: { listeningExport: () => h.answer() } }));
vi.mock("@/components/chrome/Confirm", () => ({ useConfirmPopover: () => ({}) }));

import { HistorySection } from "./HistorySection";

type Props = { children?: ReactNode; onClick?: () => void };
/** The control that reads `words`, wherever it is in what was returned. */
function control(node: ReactNode, words: string): Props | null {
  if (Array.isArray(node)) {
    for (const child of node as ReactNode[]) {
      const found = control(child, words);
      if (found) return found;
    }
    return null;
  }
  if (node == null || typeof node !== "object" || !("props" in node)) return null;
  const props = (node as ReactElement<Props>).props;
  return props.children === words ? props : control(props.children, words);
}

describe("Export, on the listening record", () => {
  const press = async (): Promise<void> => {
    const section = HistorySection({ settings: {}, save: () => {} } as unknown as SectionProps);
    control(section, "Export…")!.onClick!();
    await new Promise((done) => setTimeout(done, 0));
  };
  beforeEach(() => {
    h.toasts.length = 0;
  });

  it("says what was saved, and nothing when the person thought better of it", async () => {
    h.answer = () => Promise.resolve({ file: "history.jsonl", events: 1200 });
    await press();
    expect(h.toasts).toEqual([
      { kind: "success", text: `Exported ${(1200).toLocaleString()} events to history.jsonl` },
    ]);
    h.answer = () => Promise.resolve(null);
    await press();
    expect(h.toasts).toHaveLength(1);
  });

  it("says so when the file couldn't be written", async () => {
    h.answer = () => Promise.reject(new Error("ENOSPC: no space left on device"));
    await press();
    expect(h.toasts).toEqual([
      {
        kind: "error",
        text: "Couldn't export your listening history. Try saving it somewhere else.",
      },
    ]);
  });
});
