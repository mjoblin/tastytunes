import { beforeEach, describe, expect, it, vi } from "vitest";
import { ask, methods } from "./__fixtures__/handlers";

// The app's own handlers: what each does with what a window sends it.
const did: string[] = [];
const main = {};
vi.mock("electron", () => ({
  app: { getPath: () => "", getVersion: () => "0.0.0", on: () => {} },
  BrowserWindow: { fromWebContents: () => null },
  shell: { openExternal: (url: string) => Promise.resolve(void did.push(`open ${url}`)) },
}));
vi.mock("../app/guard", async () => (await import("./__fixtures__/handlers")).guard);
vi.mock("../app/appLog", () => ({ revealLog: () => did.push("log shown") }));
vi.mock("../app/diagnosticsText", () => ({ diagnosticsText: () => "" }));
vi.mock("../app/loginItem", () => ({
  loginItemState: () => ({}),
  setOpenAtLogin: (on: boolean) => did.push(`login ${on}`),
}));
vi.mock("../app/mediaKeys", () => ({}));
let keysSetAside = false;
vi.mock("../app/display", () => ({
  newDisplayAddress: () => Promise.resolve({ keysSetAside }),
  screenBook: {
    list: () => [],
    answer: (id: string, ok: boolean) => did.push(`${id} ${ok ? "allowed" : "refused"}`),
    remove: (id: string) => did.push(`${id} removed`),
  },
}));
vi.mock("../app/exportsFolder", () => ({}));
vi.mock("../app/runtime", () => ({
  deviceManager: { log: (...a: string[]) => did.push(a.join(" ")) },
  mcpBridge: {
    keysSetAside: () => did.push("agents told"),
    reportDisplayMode: (on: boolean) => did.push(`display mode ${on}`),
  },
}));
vi.mock("../app/updater", () => ({}));
vi.mock("../app/windows", () => ({
  getMainWindow: () => ({ webContents: main }),
  sendMenuCommand: (c: unknown) => did.push(JSON.stringify(c)),
  setUndoMenuLabel: (label: string | null) => did.push(`undo ${label}`),
  showMainWindow: () => did.push("main shown"),
}));
vi.mock("../data/persist", () => ({ getSettings: () => ({}) }));

const { registerAppIpc } = await import("./app");
registerAppIpc();
beforeEach(() => {
  did.length = 0;
  keysSetAside = false;
});

describe("a link out", () => {
  it("opens on the web alone", async () => {
    await ask("openExternal", ["https://example.test/a"]);
    await ask("openExternal", ["HTTP://example.test/b"]);
    for (const url of ["file:///etc/passwd", "javascript:alert(1)", "tastytunes://x", " https://a"])
      await ask("openExternal", [url]);
    expect(did).toEqual(["open https://example.test/a", "open HTTP://example.test/b"]);
  });
});

describe("a screen allowed to control playback", () => {
  it("is allowed, refused or removed by an id and a plain yes or no", async () => {
    await ask("displayScreenAllow", ["a", true]);
    await ask("displayScreenAllow", ["b", false]);
    await ask("displayScreenRemove", ["c"]);
    expect(did).toEqual(["a allowed", "b refused", "c removed"]);
  });

  it("is never allowed by anything else", async () => {
    for (const args of [["a"], ["a", "yes"], ["a", 1], [5, true], [null, true]])
      await ask("displayScreenAllow", args);
    await ask("displayScreenRemove", [undefined]);
    expect(did).toEqual([]);
  });
});

describe("the Edit menu's Undo", () => {
  it("is named by the main window alone", async () => {
    const method = methods().find((m) => /^undoLabel/.test(m)) as "undoLabelSet";
    await ask(method, ["Undo Remove"], main);
    await ask(method, ["Undo Favorite"], {});
    expect(did).toEqual(["undo Undo Remove"]);
  });
});

describe("a new second screen address", () => {
  it("tells the agents' server only when the saved keys were set aside", async () => {
    await ask("displayNewAddress");
    expect(did).toEqual([]);
    keysSetAside = true;
    await ask("displayNewAddress");
    expect(did).toEqual(["agents told"]);
  });
});

describe("a flag", () => {
  it("is on for true alone", async () => {
    await ask("setLoginItem", [true]);
    await ask("setLoginItem", ["yes"]);
    await ask("displayModeReport", [true]);
    await ask("displayModeReport", [1]);
    expect(did).toEqual(["login true", "login false", "display mode true", "display mode false"]);
  });
});

describe("the main window", () => {
  it("is shown, on a screen when one is named", async () => {
    await ask("showMain");
    await ask("showMain", ["library"]);
    expect(did).toEqual(["main shown", JSON.stringify({ id: "screen", screen: "library" })]);
  });
});

describe("a view that failed to draw", () => {
  it("is logged in a line of bounded length", async () => {
    await ask("reportRenderError", ["s".repeat(100), "m".repeat(1000)]);
    expect(did[0]).toBe(`error renderer ${"s".repeat(40)} failed to render: ${"m".repeat(300)}`);
  });
});
