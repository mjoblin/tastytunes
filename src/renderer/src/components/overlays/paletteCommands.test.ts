import { expect, it, vi } from "vitest";

vi.stubGlobal("window", { matchMedia: () => ({ matches: false, addEventListener: () => {} }) });
vi.mock("@/api", () => ({ tt: {} }));

import { useStore } from "@/store";
import { GROUP_ORDER, buildCommands } from "./paletteCommands";

it("the palette opens on Playback, every group of its commands having a place in the order", () => {
  const s = useStore.getState();
  // one of everything that adds a group
  const commands = buildCommands({
    ...s,
    connected: true,
    inStandby: false,
    currentHost: "10.0.0.5",
    currentUdn: null,
    presets: { presets: [{ id: 1, name: "Evening" }] } as never,
    sources: { sources: [{ id: "CD", name: "CD", ui_selectable: true, nameable: true }] } as never,
    playlists: [{ id: "p", name: "Quiet", createdAt: 0, updatedAt: 0, items: [] }],
    devices: [{ host: "10.0.0.9", friendlyName: "Den", model: "", udn: "u", descriptionUrl: "" }],
    mediaIndex: [{ udn: "m", serverName: "Shelf", state: "ready" }] as never,
    displaySpec: { brightness: { enum: ["off", "dim", "bright"] } },
    audioSpec: { user_eq: {} },
    settings: { ...s.settings, eqPresets: [{ name: "Warm", gains: [] }] },
  });
  const groups = [...new Set(commands.map((c) => c.group))];
  expect(groups.filter((g) => !GROUP_ORDER.includes(g))).toEqual([]);
  // and each place is used, so this has met every group there is
  expect(GROUP_ORDER.filter((g) => !groups.includes(g))).toEqual([]);
  expect(GROUP_ORDER[0]).toBe("Playback");
});
