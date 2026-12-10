/// <reference types="@cloudflare/vitest-pool-workers/types" />

import { env, SELF } from "cloudflare:test";
import { beforeAll, expect, test } from "vitest";
import { getAuth } from "../src/auth";
import { issueAccessToken } from "./oauth-helper";

let accessToken = "";
let sessionStyleJwt = "";

beforeAll(async () => {
  accessToken = await issueAccessToken(["mcp:read", "mcp:write"]);
  const auth = getAuth(env);
  const api = auth.api as unknown as {
    signJWT: (input: {
      body: { payload: Record<string, unknown> };
    }) => Promise<{ token?: string }>;
  };
  const signed = await api.signJWT({
    body: { payload: { sub: "session-user", aud: env.BETTER_AUTH_URL } },
  });
  if (!signed.token) throw new Error("signJWT did not return a token.");
  sessionStyleJwt = signed.token;
});

async function postMcp(body: Record<string, unknown>, token?: string): Promise<Response> {
  const headers: Record<string, string> = {
    "content-type": "application/json",
    accept: "application/json, text/event-stream",
    "MCP-Protocol-Version": "2025-11-25",
  };
  if (token) headers.authorization = `Bearer ${token}`;
  return SELF.fetch("https://example.com/mcp", {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });
}

test("unauthenticated /mcp returns 401 with discovery information", async () => {
  const response = await postMcp({
    jsonrpc: "2.0",
    id: 1,
    method: "tools/list",
    params: {},
  });
  expect(response.status).toBe(401);
  const challenge = response.headers.get("www-authenticate") ?? "";
  expect(challenge.toLowerCase()).toContain("bearer");
  expect(challenge).toContain("resource_metadata");
});

test("invalid and malformed tokens are rejected", async () => {
  for (const token of ["not-a-jwt", "a.b.c"]) {
    const response = await postMcp(
      { jsonrpc: "2.0", id: 2, method: "tools/list", params: {} },
      token,
    );
    expect(response.status).toBe(401);
  }
});

test("a session-style JWT with the wrong audience is rejected", async () => {
  const response = await postMcp(
    { jsonrpc: "2.0", id: 3, method: "tools/list", params: {} },
    sessionStyleJwt,
  );
  expect(response.status).toBe(401);
});

test("a valid OAuth access token reaches the MCP handler", async () => {
  const response = await postMcp(
    { jsonrpc: "2.0", id: 4, method: "tools/list", params: {} },
    accessToken,
  );
  expect(response.status).toBe(200);
});

test("OAuth discovery documents are valid JSON", async () => {
  const protectedResource = await SELF.fetch(
    "https://example.com/.well-known/oauth-protected-resource",
  );
  expect(protectedResource.status).toBe(200);
  const resourceMetadata = (await protectedResource.json()) as Record<string, unknown>;
  expect(typeof resourceMetadata.resource).toBe("string");
  expect(Array.isArray(resourceMetadata.authorization_servers)).toBe(true);

  const authorizationServer = await SELF.fetch(
    "https://example.com/.well-known/oauth-authorization-server",
  );
  expect(authorizationServer.status).toBe(200);
  const pathInserted = await SELF.fetch(
    "https://example.com/.well-known/oauth-authorization-server/api/auth",
  );
  expect(pathInserted.status).toBe(200);
  const metadata = (await authorizationServer.json()) as Record<string, unknown>;
  expect(typeof metadata.issuer).toBe("string");
  expect(typeof metadata.authorization_endpoint).toBe("string");
  expect(typeof metadata.token_endpoint).toBe("string");
  expect(typeof metadata.jwks_uri).toBe("string");
  // CIMD is intentionally not advertised: Workers cannot TCP-connect to
  // Cloudflare-fronted client metadata hosts such as claude.ai. DCR is the
  // active fallback, so registration_endpoint must be present.
  expect(metadata.client_id_metadata_document_supported).not.toBe(true);
  expect(typeof metadata.registration_endpoint).toBe("string");
});
