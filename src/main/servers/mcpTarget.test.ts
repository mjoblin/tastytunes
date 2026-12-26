import { describe, expect, it, vi } from "vitest";

// The agents' server over stand-in streamers: which one a tool's `device` reaches.
/** The streamers on the network by address, each by the udn it says (undefined: nothing answers). */
const network = vi.hoisted((): { at: Record<string, string | null>; asked: string[] } => ({
  at: {},
  asked: [],
}));
vi.mock("../device/remoteStreamer", () => ({
  remoteStreamers: {
    log: () => {},
    get: (host: string) => ({
      host,
      name: host,
      ready: () => Promise.resolve(network.at[host] !== undefined),
      cache: { systemInfo: { udn: network.at[host] } },
      command: (c: { type: string }) =>
        Promise.resolve(void network.asked.push(`${c.type} to ${host}`)),
    }),
    forget: () => {},
    drop: () => null,
    closeAll: () => {},
  },
}));

const { McpBridge } = await import("./mcpServer");
const { updateSettings } = await import("../data/persist");

describe("the streamer a tool's device names", () => {
  const known = (udn: string, host: string) => ({
    udn,
    host,
    friendlyName: udn,
    model: "",
    lastSeenAt: 0,
  });
  /** A bridge over a window on the lounge, the kitchen last seen at .9, and a sweep that finds it
   *  at `found`. */
  const agents = (found: string | null, windowAt = "10.0.0.5") => {
    updateSettings({ knownDevices: [known("kitchen", "10.0.0.9"), known("lounge", "10.0.0.5")] });
    network.asked = [];
    const discover = vi.fn(() => {
      if (found) updateSettings({ knownDevices: [known("kitchen", found)] });
      return Promise.resolve();
    });
    const b = new McpBridge({
      snapshot: () => ({
        connection: { phase: "connected", host: windowAt },
        devices: [],
        systemInfo: { udn: "lounge", name: "Lounge" },
        sleep: null,
      }),
      command: (c: { type: string }) =>
        Promise.resolve(void network.asked.push(`${c.type} to the window's`)),
      discover,
      log: () => {},
    } as never);
    const pause = async (device: string) =>
      (await b["target"](device)).command({ type: "pause" } as never);
    return { pause, discover };
  };

  it("is found again when its address changed, the one at its old address left alone", async () => {
    network.at = { "10.0.0.9": "bedroom", "10.0.0.12": "kitchen" };
    const { pause } = agents("10.0.0.12");
    await pause("Kitchen");
    expect(network.asked).toEqual(["pause to 10.0.0.12"]);
  });

  it("is never another streamer, the window's included, when it can't be found", async () => {
    network.at = { "10.0.0.9": "bedroom" };
    await expect(agents(null).pause("Kitchen")).rejects.toThrow("Couldn't reach Kitchen");
    // the window's streamer has the kitchen's old address
    network.at = { "10.0.0.9": "lounge" };
    await expect(agents(null, "10.0.0.9").pause("Kitchen")).rejects.toThrow(
      "Couldn't reach Kitchen",
    );
    expect(network.asked).toEqual([]);
  });

  it("is the window's by its name, wherever that one was last seen", async () => {
    network.at = {};
    await agents(null, "10.0.0.20").pause("Lounge");
    expect(network.asked).toEqual(["pause to the window's"]);
  });

  it("is whichever answers at an address given, and one that doesn't say its udn, with no sweep", async () => {
    network.at = { "10.0.0.9": "bedroom" };
    const byAddress = agents("10.0.0.12");
    await byAddress.pause("10.0.0.9");
    network.at = { "10.0.0.9": null };
    await byAddress.pause("Kitchen");
    expect(network.asked).toEqual(["pause to 10.0.0.9", "pause to 10.0.0.9"]);
    expect(byAddress.discover).not.toHaveBeenCalled();
  });
});
