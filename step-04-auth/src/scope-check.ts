// Decide which single scope a request needs. Reads, lists, resources and
// prompts need mcp:read. Only create_note and delete_note need mcp:write.
// A write does NOT silently require mcp:read as well.
const WRITE_TOOLS = new Set(["create_note", "delete_note"]);

export type RequiredMcpScope = "mcp:read" | "mcp:write";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

export async function requiredScopeForRequest(request: Request): Promise<RequiredMcpScope> {
  try {
    const body: unknown = await request.clone().json();
    if (isRecord(body) && body.method === "tools/call") {
      const params = body.params;
      if (isRecord(params) && typeof params.name === "string" && WRITE_TOOLS.has(params.name)) {
        return "mcp:write";
      }
    }
  } catch {
    // A malformed or empty body is still an MCP read-style request; the MCP
    // handler will return the proper JSON-RPC error for it.
  }
  return "mcp:read";
}

export function hasScope(
  claims: { scope?: unknown },
  required: RequiredMcpScope,
): boolean {
  const scope = claims.scope;
  return typeof scope === "string" && scope.split(/\s+/).includes(required);
}
