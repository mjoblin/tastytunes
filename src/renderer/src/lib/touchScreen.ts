/** WHETHER A FINGER IS WHAT POINTS HERE (a tablet, a phone), not a mouse: the one home of the
 *  question for what is laid out for a finger. */
export const isTouchScreen = (): boolean =>
  typeof window !== "undefined" && window.matchMedia?.("(pointer: coarse)").matches === true;
