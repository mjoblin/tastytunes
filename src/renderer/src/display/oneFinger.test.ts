import { describe, expect, it } from "vitest";
import { oneFinger, type FingerDown } from "./oneFinger";

// The volume's one finger, with a control that keeps captures as a browser does.
function control() {
  const captures = new Set<number>();
  const lifts: number[] = [];
  let n = 0;
  const finger = oneFinger(() => lifts.push(++n));
  const down = (pointerId: number, isPrimary = false, tracked = true): FingerDown => ({
    pointerId,
    isPrimary,
    currentTarget: {
      setPointerCapture: (id) => {
        if (!tracked) throw new Error("not tracked");
        captures.add(id);
      },
      hasPointerCapture: (id) => captures.has(id),
    },
  });
  return { finger, down, captures, lifts };
}

describe("one finger on the volume", () => {
  it("takes the first down and ignores a second beside it, until the first lifts", () => {
    const { finger, down, lifts } = control();
    expect(finger.take(down(1, true))).toBe(true);
    expect(finger.take(down(2))).toBe(false);
    expect(finger.is(1)).toBe(true);
    finger.lift(2);
    expect(lifts).toHaveLength(0);
    finger.lift(1);
    // its capture's loss after its lift is the same end, said once
    finger.lift(1);
    expect(lifts).toHaveLength(1);
    expect(finger.take(down(2))).toBe(true);
  });

  it("lets a finger whose lift never came go when the next one is the first of its touches", () => {
    const { finger, down, lifts } = control();
    finger.take(down(1, true));
    expect(finger.take(down(7, true))).toBe(true);
    expect(finger.is(7)).toBe(true);
    expect(lifts).toHaveLength(1);
  });

  it("lets it go when the control no longer holds its capture, or the same pointer is down again", () => {
    const { finger, down, captures, lifts } = control();
    finger.take(down(1, true));
    captures.delete(1);
    expect(finger.take(down(2))).toBe(true);
    expect(finger.take(down(2))).toBe(true);
    expect(lifts).toHaveLength(2);
  });

  it("keeps to the first where the browser would not capture it", () => {
    const { finger, down } = control();
    expect(finger.take(down(1, false, false))).toBe(true);
    expect(finger.take(down(2, false, false))).toBe(false);
  });

  it("lets go once as the control does, and of nothing with no finger on it", () => {
    const { finger, down, lifts } = control();
    finger.drop();
    expect(lifts).toHaveLength(0);
    finger.take(down(1, true));
    finger.drop();
    finger.lift(1);
    expect(lifts).toHaveLength(1);
  });
});
