// Decide which scope a request needs. Step 05 has only read-only tools, so
// every MCP request needs mcp:read. The KV note write tools are gone; later
// steps add write tools when they are needed.
const WRITE_TOOLS = new Set<string>([]);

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
