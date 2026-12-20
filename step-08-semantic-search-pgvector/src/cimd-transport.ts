import type { cimd } from "@better-auth/cimd";
import { fetchOverTls, type Connector } from "./tls-http";

type MetadataFetch = NonNullable<
  Parameters<typeof cimd>[0]
>["fetchClientMetadataResource"];

function toUrl(input: RequestInfo | URL): URL {
  if (input instanceof URL) return new URL(input.toString());
  if (typeof input === "string") return new URL(input);
  return new URL(input.url);
}

function validateMetadataUrl(url: URL): void {
  if (url.protocol !== "https:") {
    throw new Error("Client metadata URLs must use HTTPS.");
  }
  if (url.username || url.password || url.hash) {
    throw new Error("Client metadata URLs must not contain credentials or a fragment.");
  }

  const host = url.hostname.toLowerCase();
  if (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal")
  ) {
    throw new Error("Client metadata URLs must use a public host.");
  }
  // Catch shortened IPv4 forms too (for example 127.1), which some resolvers
  // still turn into loopback addresses.
  if (/^[0-9.]+$/.test(host) || host.includes(":")) {
    throw new Error("Client metadata URLs must use a hostname, not an IP literal.");
  }
}

// Better Auth calls this for the Client ID Metadata Document and for
// discovery-owned resources such as jwks_uri. The transport in tls-http.ts
// pins the connection; here we enforce the application-level URL and redirect
// rules. There is deliberately no normal fetch() fallback.
export function createCimdFetcher(connector?: Connector): MetadataFetch {
  return async (input, init) => {
    const url = toUrl(input);
    validateMetadataUrl(url);

    const response = await fetchOverTls(
      url,
      {
        method: init?.method,
        headers: init?.headers,
        signal: init?.signal ?? undefined,
      },
      connector,
    );

    // 304 is a valid conditional-cache response. Every other redirect is
    // refused: it could move the fetch to a host we never validated.
    if (response.status >= 300 && response.status < 400 && response.status !== 304) {
      throw new Error(`Client metadata fetch returned HTTP ${response.status}.`);
    }
    return response;
  };
}

export const fetchClientMetadataResource = createCimdFetcher();
