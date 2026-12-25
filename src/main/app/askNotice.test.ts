import { beforeEach, describe, expect, it, vi } from "vitest";

const shown = vi.hoisted(() => ({
  notices: [] as { title: string; body: string; click?: () => void }[],
  inView: false,
  opened: 0,
}));
vi.mock("electron", () => ({
  Notification: class {
    static isSupported = (): boolean => true;
    private click?: () => void;
    constructor(private readonly o: { title: string; body: string }) {}
    on(name: string, fn: () => void): void {
      if (name === "click") this.click = fn;
    }
    show(): void {
      shown.notices.push({ title: this.o.title, body: this.o.body, click: this.click });
    }
  },
}));
vi.mock("./windows", () => ({
  mainWindowInView: () => shown.inView,
  showMainWindow: () => shown.opened++,
}));
const { announceAsk } = await import("./askNotice");

beforeEach(() => {
  shown.notices = [];
  shown.inView = false;
  shown.opened = 0;
});

describe("a second screen's ask", () => {
  it("is said by the system while the window can't be seen, and a click opens it", () => {
    expect(announceAsk("iPad · Safari")).toBe(true);
    expect(shown.notices).toHaveLength(1);
    expect(shown.notices[0]?.body).toBe("iPad · Safari is asking. Click to answer.");
    shown.notices[0]?.click?.();
    expect(shown.opened).toBe(1);
  });

  it("stays with the window's own question while the window can be seen", () => {
    shown.inView = true;
    expect(announceAsk("iPad · Safari")).toBe(false);
    expect(shown.notices).toHaveLength(0);
  });
});
