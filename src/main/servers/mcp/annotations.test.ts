import { describe, expect, it } from "vitest";
import { MCP_CLUSTERS } from "@shared/mcpCatalog";
import { annotationsOf } from "./annotations";

// WHAT AN AGENT'S APP IS TOLD OF EACH TOOL: many run a read without asking the person, so a tool that
// changes anything must never be marked as one.
const all = MCP_CLUSTERS.flatMap((c) =>
  c.tools.map((t) => ({ name: t.name, is: annotationsOf(c, t) })),
);
const READS = /^(get|list|search|history)_|^library_facets$/;

describe("a tool's annotations", () => {
  it("mark every read as a read", () => {
    const reads = all.filter((t) => READS.test(t.name));
    expect(reads.length).toBeGreaterThan(25);
    expect(reads.filter((t) => !t.is.readOnlyHint).map((t) => t.name)).toEqual([]);
  });

  it("mark nothing that plays, changes or writes as a read", () => {
    const acts = all.filter((t) => !READS.test(t.name));
    expect(acts.length).toBeGreaterThan(40);
    expect(acts.filter((t) => t.is.readOnlyHint).map((t) => t.name)).toEqual([]);
  });

  it("say of every change whether it destroys and whether twice is once, never left out", () => {
    for (const { name, is } of all) {
      expect([name, typeof is.openWorldHint]).toEqual([name, "boolean"]);
      const said = [typeof is.destructiveHint, typeof is.idempotentHint];
      expect([name, ...said]).toEqual(
        is.readOnlyHint ? [name, "undefined", "undefined"] : [name, "boolean", "boolean"],
      );
    }
  });

  it("mark what deletes or clears as destroying", () => {
    const destroys = all.filter((t) => t.is.destructiveHint).map((t) => t.name);
    for (const name of ["delete_playlist", "clear_queue", "delete_schedule", "remove_queue_item"])
      expect(destroys).toContain(name);
    expect(destroys).not.toContain("play");
  });

  it("follow the tool's own hints, and its cluster's", () => {
    const tool = { name: "x", description: "" };
    const cluster = { id: "c", label: "", description: "", tools: [] } as never;
    const reads = { ...(cluster as object), readOnly: true } as never;
    const of = (c: never, hints: object) => annotationsOf(c, { ...tool, hints } as never);
    expect(of(cluster, {}).readOnlyHint).toBe(false);
    expect(of(reads, {}).readOnlyHint).toBe(true);
    expect(of(cluster, { readOnly: true }).readOnlyHint).toBe(true);
    expect(of(cluster, { destructive: true, idempotent: true, openWorld: true })).toEqual({
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: true,
      openWorldHint: true,
    });
  });
});
