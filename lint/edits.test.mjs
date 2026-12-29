// A command nobody has placed (lint/edits.mjs) is one nobody asked what Undo does after it.
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { API, COMMANDS } from "./edits.mjs";

const ipc = readFileSync("src/shared/ipc.ts", "utf8");
const names = (from, to, each) => {
  const start = ipc.indexOf(from);
  return [...ipc.slice(start, ipc.indexOf(to, start)).matchAll(each)].map((m) => m[1]);
};
const placed = (lists) => Object.values(lists).flat();
const sorted = (list) => [...list].sort();

it("every call a window can make has its place, once", () => {
  const calls = names("export const IPC = {", "} as const", /^ {2}(\w+): "tt:/gm);
  expect(calls.length).toBeGreaterThan(100);
  expect(sorted(placed(API))).toEqual(sorted(calls));
});

it("every command to the streamer has its place, once", () => {
  const commands = names("export type StreamerCommand", ";\n\n", /type: "(\w+)"/g);
  expect(commands.length).toBeGreaterThan(20);
  expect(sorted(placed(COMMANDS))).toEqual(sorted(commands));
});
