import { connect } from "cloudflare:sockets";

// A tiny HTTP/1.1 client over a Workers TCP socket. We need this instead of
// fetch() because fetch() re-resolves the hostname after any DNS check, which
// leaves a DNS-rebinding gap. Here we inspect the connected peer before we
// send a single request byte, then pin TLS to the original hostname.

const MAX_RESPONSE_BYTES = 64 * 1024; // Better Auth's largest metadata resource limit.
const TIMEOUT_MS = 5_000;

const HOP_BY_HOP_HEADERS = [
  "host",
  "connection",
  "content-length",
  "transfer-encoding",
  "accept-encoding",
  "cookie",
  "authorization",
  "proxy-authorization",
  "proxy-connection",
  "keep-alive",
  "upgrade",
];

export type TlsFetchInit = {
  method?: string;
  headers?: HeadersInit;
  signal?: AbortSignal;
};

export type SocketInfoLike = { remoteAddress?: string };

export interface SocketLike {
  opened: Promise<SocketInfoLike>;
  startTls(options?: { expectedServerHostname?: string }): SocketLike;
  writable: WritableStream<Uint8Array>;
  readable: ReadableStream<Uint8Array>;
  close(): Promise<void>;
}

export type Connector = (
  address: { hostname: string; port: number },
  options: { secureTransport: "starttls"; allowHalfOpen: boolean },
) => SocketLike;

const defaultConnector: Connector = (address, options) =>
  connect(address, options) as unknown as SocketLike;

function isPublicV4(ip: string): boolean {
  const parts = ip.split(".").map((part) => Number(part));
  if (parts.length !== 4 || parts.some((p) => !Number.isInteger(p) || p < 0 || p > 255)) {
    return false;
  }
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return false;
  if (a === 169 && b === 254) return false;
  if (a === 172 && b >= 16 && b <= 31) return false;
  if (a === 192 && b === 168) return false;
  if (a === 100 && b >= 64 && b <= 127) return false;
  if (a === 198 && (b === 18 || b === 19)) return false;
  if (a === 192 && b === 0) return false; // IETF protocol assignments
  if (a === 192 && b === 2) return false; // TEST-NET-1
  if (a === 198 && b === 51) return false; // TEST-NET-2
  if (a === 203 && b === 113) return false; // TEST-NET-3
  if (a >= 224) return false; // multicast and reserved space
  return true;
}

function isPublicIp(address: string): boolean {
  const ip = address.trim().replace(/^\[|\]$/g, "");
  if (!ip.includes(":")) return isPublicV4(ip);

  const lower = ip.toLowerCase();
  if (lower === "::" || lower === "::1") return false;
  if (lower.startsWith("fc") || lower.startsWith("fd")) return false; // unique local
  if (/^fe[89ab]/.test(lower)) return false; // link local
  if (lower.startsWith("::ffff:")) return isPublicV4(lower.slice(7));

  // Global unicast IPv6 starts with 2000::/3.
  const firstNibble = Number.parseInt(lower[0] ?? "", 16);
  return Number.isInteger(firstNibble) && firstNibble >= 2 && firstNibble <= 3;
}

function safeHeaders(initHeaders?: HeadersInit): Headers {
  const headers = new Headers(initHeaders);
  for (const name of HOP_BY_HOP_HEADERS) headers.delete(name);
  if (!headers.has("accept")) headers.set("accept", "application/json, application/*+json");
  headers.set("connection", "close");
  return headers;
}

function findBytes(bytes: Uint8Array, needle: number[], from: number): number {
  outer: for (let i = from; i <= bytes.length - needle.length; i++) {
    for (let j = 0; j < needle.length; j++) {
      if (bytes[i + j] !== needle[j]) continue outer;
    }
    return i;
  }
  return -1;
}

function concat(parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((sum, part) => sum + part.byteLength, 0);
  const result = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    result.set(part, offset);
    offset += part.byteLength;
  }
  return result;
}

function decodeChunked(input: Uint8Array): Uint8Array {
  const parts: Uint8Array[] = [];
  const decoder = new TextDecoder();
  let position = 0;

  while (true) {
    const end = findBytes(input, [13, 10], position);
    if (end < 0) throw new Error("Invalid chunked response: missing chunk size.");
    const sizeText = decoder.decode(input.subarray(position, end)).split(";")[0]?.trim() ?? "";
    const size = Number.parseInt(sizeText, 16);
    if (!Number.isInteger(size) || size < 0) {
      throw new Error("Invalid chunked response: bad chunk size.");
    }
    position = end + 2;
    if (size === 0) break;
    if (position + size > input.length) {
      throw new Error("Invalid chunked response: chunk is shorter than declared.");
    }
    parts.push(input.subarray(position, position + size));
    position += size;
    if (
      input[position] !== 13 ||
      input[position + 1] !== 10
    ) {
      throw new Error("Invalid chunked response: missing chunk terminator.");
    }
    position += 2;
  }

  return concat(parts);
}

function parseResponse(bytes: Uint8Array, method: string): Response {
  if (bytes.byteLength > MAX_RESPONSE_BYTES) {
    throw new Error("Metadata response is too large.");
  }

  const headerEnd = findBytes(bytes, [13, 10, 13, 10], 0);
  if (headerEnd < 0) throw new Error("Invalid HTTP response: no header terminator.");

  const decoder = new TextDecoder();
  const lines = decoder.decode(bytes.subarray(0, headerEnd)).split("\r\n");
  const statusLine = lines.shift() ?? "";
  const statusMatch = /^HTTP\/1\.[01] (\d{3})/.exec(statusLine);
  if (!statusMatch) throw new Error("Invalid HTTP response: bad status line.");
  const status = Number(statusMatch[1]);
  if (status < 200 || status > 599) throw new Error("Invalid HTTP response status.");

  const headers = new Headers();
  for (const line of lines) {
    const colon = line.indexOf(":");
    if (colon <= 0) continue;
    headers.append(line.slice(0, colon).trim(), line.slice(colon + 1).trim());
  }

  let body = bytes.subarray(headerEnd + 4);
  if (headers.get("transfer-encoding")?.toLowerCase().includes("chunked")) {
    body = decodeChunked(body);
    if (body.byteLength > MAX_RESPONSE_BYTES) {
      throw new Error("Metadata response is too large after chunk decoding.");
    }
  } else if (headers.has("content-length")) {
    const declared = Number(headers.get("content-length"));
    if (!Number.isInteger(declared) || declared < 0 || declared > MAX_RESPONSE_BYTES) {
      throw new Error("Invalid Content-Length in metadata response.");
    }
    body = body.subarray(0, Math.min(declared, body.byteLength));
  }

  const emptyBody = method === "HEAD" || status === 204 || status === 304;
  return new Response(emptyBody ? null : body, { status, headers });
}

export async function fetchOverTls(
  url: URL,
  init: TlsFetchInit = {},
  connector: Connector = defaultConnector,
): Promise<Response> {
  if (init.signal?.aborted) throw new Error("Metadata fetch was aborted.");

  const controller = new AbortController();
  const forwardAbort = () => controller.abort();
  init.signal?.addEventListener("abort", forwardAbort, { once: true });
  const timeout = setTimeout(() => controller.abort(), TIMEOUT_MS);

  const socket = connector(
    { hostname: url.hostname, port: 443 },
    { secureTransport: "starttls", allowHalfOpen: false },
  );
  controller.signal.addEventListener("abort", () => void socket.close(), { once: true });

  try {
    // Inspect the peer BEFORE sending any application data.
    const opened = await socket.opened;
    const remoteAddress = opened.remoteAddress;
    if (!remoteAddress || !isPublicIp(remoteAddress)) {
      throw new Error("Metadata host resolved to a non-public address.");
    }
    if (controller.signal.aborted) throw new Error("Metadata fetch was aborted.");

    const secure = socket.startTls({ expectedServerHostname: url.hostname });
    const method = (init.method ?? "GET").toUpperCase();
    if (method !== "GET" && method !== "HEAD") {
      throw new Error(`Unsupported metadata method: ${method}`);
    }

    const target = `${url.pathname || "/"}${url.search}`;
    const headers = safeHeaders(init.headers);
    const requestLines = [
      `${method} ${target} HTTP/1.1`,
      `Host: ${url.host}`,
      ...[...headers.entries()].map(([name, value]) => `${name}: ${value}`),
      "",
      "",
    ];
    const writer = secure.writable.getWriter();
    await writer.write(new TextEncoder().encode(requestLines.join("\r\n")));
    await writer.close();

    const reader = secure.readable.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        total += value.byteLength;
        if (total > MAX_RESPONSE_BYTES) {
          throw new Error("Metadata response is too large.");
        }
        chunks.push(value);
      }
    }

    return parseResponse(concat(chunks), method);
  } finally {
    clearTimeout(timeout);
    init.signal?.removeEventListener("abort", forwardAbort);
    await socket.close().catch(() => undefined);
  }
}
