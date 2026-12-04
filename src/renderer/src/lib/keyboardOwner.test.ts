import { describe, expect, it } from "vitest";
import {
  closableModals,
  closeTopModal,
  holdKeyboard,
  modalHasKeyboard,
  onHoldersChange,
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
