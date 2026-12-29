import { describe, expect, it, vi } from "vitest";
import { denyPermissionsByDefault, dropWebCache, keepNoCookies, permitted } from "./permissions";

type Headers = Record<string, string | string[]>;
type Handler = (
  details: object,
  done: (r: { responseHeaders?: Headers; requestHeaders?: Headers }) => void,
) => void;
/** What the app set on the windows' session, and what it cleared. */
const on: Record<string, (...a: never[]) => unknown> = {};
const cleared: string[] = [];
vi.mock("electron", () => {
  const set = (name: string) => (fn: (...a: never[]) => unknown) => void (on[name] = fn);
  const defaultSession = {
    webRequest: { onHeadersReceived: set("received"), onBeforeSendHeaders: set("sending") },
    setPermissionRequestHandler: set("request"),
    setPermissionCheckHandler: set("check"),
    clearStorageData: (o: { storages: string[] }) =>
      Promise.resolve(void cleared.push(...o.storages)),
    clearCache: () => Promise.reject(new Error("held")),
    setSpellCheckerEnabled: (is: boolean) => void cleared.push(`spelling ${is}`),
  };
  return { session: { defaultSession } };
});
const through = (which: string, details: object) => {
  let out: { responseHeaders?: Headers; requestHeaders?: Headers } = {};
  (on[which] as unknown as Handler)(details, (r) => (out = r));
  return out;
};

describe("permitted: a page gets only what the app uses", () => {
  it("allows the copy buttons' clipboard writes and display mode's fullscreen", () => {
    expect(permitted("clipboard-sanitized-write")).toBe(true);
    expect(permitted("fullscreen")).toBe(true);
  });

  it("denies everything else", () => {
    for (const p of [
      "media",
      "geolocation",
      "notifications",
      "midi",
      "clipboard-read",
      "openExternal",
    ])
      expect(permitted(p)).toBe(false);
  });
});

describe("a window's session", () => {
  it("keeps no cookie: none is taken from an answer, none is sent, and old ones are cleared", () => {
    keepNoCookies();
    expect(
      through("received", {
        responseHeaders: { "Set-Cookie": ["a=1"], "content-type": ["image/png"] },
      }),
    ).toEqual({ responseHeaders: { "content-type": ["image/png"] } });
    expect(
      through("sending", { requestHeaders: { COOKIE: "a=1", cookie: "b=2", Accept: "*/*" } }),
    ).toEqual({ requestHeaders: { Accept: "*/*" } });
    expect(through("received", {})).toEqual({});
    expect(cleared).toEqual(["cookies", "spelling false"]);
  });

  it("answers both ways a page asks for a permission by the same rule", () => {
    denyPermissionsByDefault();
    const asked = (p: string): boolean[] => {
      let got = false;
      on["request"]?.(null as never, p as never, ((yes: boolean) => (got = yes)) as never);
      return [got, on["check"]?.(null as never, p as never) as boolean];
    };
    expect(asked("fullscreen")).toEqual([true, true]);
    expect(asked("media")).toEqual([false, false]);
  });

  it("goes on when its old pictures can't be cleared", () => {
    expect(() => dropWebCache()).not.toThrow();
  });
});
