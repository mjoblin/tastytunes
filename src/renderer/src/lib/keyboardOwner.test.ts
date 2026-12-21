import { afterEach, describe, expect, it, vi } from "vitest";
import {
  closableModals,
  closeTopModal,
  holdKeyboard,
  modalHasKeyboard,
  onHoldersChange,
  spacePresses,
} from "./keyboardOwner";

describe("who has the keyboard, and what is open on top", () => {
  it("counts the modals Back may close, closes the newest first, and leaves a menu alone", () => {
    const closed: string[] = [];
    let changes = 0;
    const stop = onHoldersChange(() => changes++);
    const menu = holdKeyboard();
    const booklet = holdKeyboard(() => closed.push("booklet"));
    const card = holdKeyboard(() => closed.push("card"));
    expect(modalHasKeyboard()).toBe(true);
    expect(closableModals()).toBe(2);
    expect(closeTopModal()).toBe(true);
    expect(closed).toEqual(["card"]);
    // closed but not yet gone: a second Back closes the one under it
    expect(closableModals()).toBe(1);
    expect(closeTopModal()).toBe(true);
    expect(closed).toEqual(["card", "booklet"]);
    card();
    booklet();
    expect(closableModals()).toBe(0);
    // a menu is no modal Back may close
    expect(closeTopModal()).toBe(false);
    menu();
    // a give-back twice counts once
    menu();
    expect(modalHasKeyboard()).toBe(false);
    expect(changes).toBe(8);
    stop();
  });
});

describe("a key a focused control presses itself with", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("is Space on a focused control, and no other key", () => {
    // a stand-in for the page's elements: whether it is a control the rule's selector names
    class FakeElement {
      constructor(private readonly tag: string) {}
      matches(selector: string): boolean {
        return selector.split(", ").some((s) => s === this.tag);
      }
    }
    vi.stubGlobal("Element", FakeElement);
    const key = (k: string, target: unknown): boolean =>
      spacePresses({ key: k, target } as unknown as KeyboardEvent);
    expect(key(" ", new FakeElement("button"))).toBe(true);
    expect(key(" ", new FakeElement("summary"))).toBe(true);
    // the page itself, or nothing, has no press of its own: Space plays and pauses
    expect(key(" ", new FakeElement("div"))).toBe(false);
    expect(key(" ", null)).toBe(false);
    expect(key("ArrowRight", new FakeElement("button"))).toBe(false);
  });
});
