import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { expect, it, vi } from "vitest";

vi.stubGlobal("window", { matchMedia: () => ({ matches: false, addEventListener: () => {} }) });
// drawn once to a string, which runs no effects: the one that stands for as long as the palette is
// open (it depends on nothing) runs as it is met
const closed = vi.hoisted(() => [] as (() => void)[]);
vi.mock("react", async (orig) => ({
  ...(await orig<typeof import("react")>()),
  useEffect: (run: () => void | (() => void), deps?: unknown[]) => {
    const clean = deps?.length === 0 ? run() : undefined;
    if (clean) closed.push(clean);
  },
}));
vi.mock("@/api", () => ({ tt: {} }));

import { modalHasKeyboard } from "@/lib/keyboardOwner";
import { CommandPalette } from "./CommandPalette";

it("the command palette holds the keyboard while it is open, as a modal does", () => {
  renderToString(createElement(CommandPalette));
  expect(modalHasKeyboard()).toBe(true);
  for (const clean of closed) clean();
  expect(modalHasKeyboard()).toBe(false);
});
