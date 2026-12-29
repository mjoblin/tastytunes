/**
 * The store's crash-safety: a writer killed mid-write never leaves a torn file.
 *
 * The writer is a child process looping atomicWriteFileSync over two 3 MB
 * blobs, SIGKILLed at a random moment; the live file must always parse as
 * the seed or one of the blobs. It runs this module's own code, transpiled to
 * plain JS, since a forked Node cannot import TypeScript on every version CI
 * may run. One torn file fails.
 */
import { fork } from "node:child_process";
import type * as fs from "node:fs";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import ts from "typescript";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { jsonFileStore, SAVE_WAITS_MS, saveWaiting } from "./jsonStore";
import { onSaveFailedNotice } from "./savedFiles";

/** How many renames from here on find the file held by another program. */
let held = 0;
vi.mock("node:fs", async (original) => {
  const real = await original<typeof fs>();
  const renameSync = (from: string, to: string): void => {
    if (held === 0) return real.renameSync(from, to);
    held--;
    const words = `EPERM: operation not permitted, rename '${from}' -> '${to}'`;
    throw Object.assign(new Error(words), { code: "EPERM", syscall: "rename" });
  };
  return { ...real, renameSync };
});

const ROUNDS = 20;
const WRITER = `const [, , file, moduleUrl] = process.argv;
const { atomicWriteFileSync } = await import(moduleUrl);
const blob = (tag) => JSON.stringify({ tag, pad: tag.repeat(3_000_000) });
const A = blob("a");
const B = blob("b");
process.send?.("ready");
let i = 0;
for (;;) atomicWriteFileSync(file, i++ % 2 === 0 ? A : B);
`;

let dir = "";
let writer = "";
let moduleUrl = "";

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "jsonstore-"));
  // the store and the one module it imports (data/savedFiles), each transpiled beside the other
  const transpile = (name: string): string =>
    ts.transpileModule(
      readFileSync(fileURLToPath(new URL(`./${name}.ts`, import.meta.url)), "utf-8"),
      { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } },
    ).outputText;
  writeFileSync(join(dir, "savedFiles.mjs"), transpile("savedFiles"));
  const module = join(dir, "jsonStore.mjs");
  writeFileSync(module, transpile("jsonStore").replace('"./savedFiles"', '"./savedFiles.mjs"'));
  moduleUrl = pathToFileURL(module).href;
  writer = join(dir, "writer.mjs");
  writeFileSync(writer, WRITER);
});
afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Kill a writer mid-write and say whether the live file is still whole. */
async function killMidWrite(): Promise<boolean> {
  const live = join(mkdtempSync(join(dir, "store-")), "store.json");
  writeFileSync(live, JSON.stringify({ tag: "seed" }));
  const child = fork(writer, [live, moduleUrl], { stdio: "ignore", execArgv: [] });
  await new Promise((r) => child.once("message", r));
  await sleep(15 + Math.random() * 60);
  const exited = new Promise((r) => child.once("exit", r));
  child.kill("SIGKILL");
  await exited;
  try {
    const parsed = JSON.parse(readFileSync(live, "utf-8")) as { tag?: unknown };
    return ["seed", "a", "b"].includes(parsed.tag as string);
  } catch {
    return false;
  }
}

describe("atomicWriteFileSync", () => {
  it(`leaves the live file whole through ${ROUNDS} mid-write SIGKILLs`, async () => {
    let torn = 0;
    for (let i = 0; i < ROUNDS; i++) if (!(await killMidWrite())) torn++;
    expect(torn).toBe(0);
  }, 60_000);
});

describe("a save whose file another program holds", () => {
  let path = "";
  let said: string[] = [];
  const onDisk = (): unknown => JSON.parse(readFileSync(path, "utf-8"));
  const store = () =>
    jsonFileStore<string[]>({
      pathOf: () => path,
      scope: "the list",
      load: (parsed) => (parsed as string[] | undefined) ?? [],
      said: "your list",
    });

  beforeEach(() => {
    path = join(mkdtempSync(join(dir, "held-")), "list.json");
    said = [];
    onSaveFailedNotice((text) => said.push(text));
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.useFakeTimers();
  });
  afterEach(() => {
    held = 0;
    saveWaiting();
    onSaveFailedNotice(() => undefined);
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("is written once the file is let go, without a word", () => {
    const list = store();
    list.set(["one"]);
    held = 2;
    list.set(["one", "two"]);
    expect(onDisk()).toEqual(["one"]);
    vi.advanceTimersByTime(SAVE_WAITS_MS[0] + SAVE_WAITS_MS[1]);
    expect(onDisk()).toEqual(["one", "two"]);
    expect(said).toEqual([]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("gives way to a newer one, which the older never writes over", () => {
    const list = store();
    held = 1;
    list.set(["old"]);
    list.set(["new"]);
    expect(onDisk()).toEqual(["new"]);
    vi.runAllTimers();
    expect(onDisk()).toEqual(["new"]);
  });

  it("is said to have failed after the last try, and is tried once more at quit", () => {
    const list = store();
    list.set(["one"]);
    held = SAVE_WAITS_MS.length + 1;
    list.set(["two"]);
    vi.runAllTimers();
    expect(held).toBe(0);
    expect(onDisk()).toEqual(["one"]);
    expect(said).toEqual(["Couldn't save your list. The folder can't be written to."]);
    saveWaiting();
    expect(onDisk()).toEqual(["two"]);
    expect(readdirSync(join(path, ".."))).toEqual(["list.json"]);
  });

  it("is written at quit when the quit comes before the next try", () => {
    const list = store();
    held = 1;
    list.set(["one"]);
    saveWaiting();
    expect(onDisk()).toEqual(["one"]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("is said at once, and not tried again, where the folder is what refuses", () => {
    const list = store();
    path = join(path, "..", "taken", "list.json");
    writeFileSync(join(path, ".."), "a file where the folder would be");
    list.set(["one"]);
    expect(said).toEqual(["Couldn't save your list."]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("is said once however many saves fail, and the list goes on here", () => {
    const list = store();
    path = join(path, "..", "taken", "list.json");
    writeFileSync(join(path, ".."), "a file where the folder would be");
    list.set(["one"]);
    list.set(["one", "two"]);
    expect(said).toHaveLength(1);
    expect(list.get()).toEqual(["one", "two"]);
  });

  it("is never made over a file that couldn't be read, and none is restored over it", () => {
    mkdirSync(path);
    const list = store();
    expect(list.get()).toEqual([]);
    expect(list.set(["one"])).toEqual(["one"]);
    expect(() => list.reread(() => ["two"])).toThrow("the list couldn't be read this session");
    expect(readdirSync(path)).toEqual([]);
    expect(list.readWhole()).toBe(false);
  });

  it("counts as read whole only from a file that is there, with nothing set aside", () => {
    expect(store().readWhole()).toBe(false);
    writeFileSync(path, '["one"]');
    expect(store().readWhole()).toBe(true);
    const picky = jsonFileStore<string[]>({
      pathOf: () => path,
      scope: "the list",
      load: (_parsed, setAside) => (setAside.push("a row"), []),
    });
    expect(picky.readWhole()).toBe(false);
  });

  it("restored with nothing changed writes nothing, and with a change is read as a launch reads it", () => {
    writeFileSync(path, '["one"]');
    const list = store();
    list.reread((now) => now);
    expect(readFileSync(path, "utf-8")).toBe('["one"]');
    rmSync(path);
    list.reread((now) => now);
    expect(existsSync(path)).toBe(false);
    list.reread(() => ["two"]);
    expect([onDisk(), list.get()]).toEqual([["two"], ["two"]]);
  });
});
