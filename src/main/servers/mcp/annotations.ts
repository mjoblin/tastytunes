import type { McpClusterInfo, McpToolInfo } from "@shared/mcpCatalog";

/** A tool's MCP annotations from the catalog (its own hints, its cluster's read-only flag): every
 *  hint said outright, since a client assumes a tool may destroy and reach the world unless told. */
export function annotationsOf(
  cluster: McpClusterInfo,
  tool: McpToolInfo,
): {
  readOnlyHint: boolean;
  destructiveHint?: boolean;
  idempotentHint?: boolean;
  openWorldHint: boolean;
} {
  const readOnly = cluster.readOnly === true || tool.hints?.readOnly === true;
  return {
    readOnlyHint: readOnly,
    ...(readOnly
      ? {}
      : {
          destructiveHint: tool.hints?.destructive === true,
          idempotentHint: tool.hints?.idempotent === true,
        }),
    openWorldHint: tool.hints?.openWorld === true,
  };
}
