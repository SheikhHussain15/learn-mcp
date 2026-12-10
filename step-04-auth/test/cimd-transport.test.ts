import { expect, test } from "vitest";
import { createCimdFetcher } from "../src/cimd-transport";
import type { Connector, SocketLike } from "../src/tls-http";

const encoder = new TextEncoder();
const decoder = new TextDecoder();

function responseBytes(
  status: number,
  headers: string[],
  body = "",
): Uint8Array {
  return encoder.encode(
    [`HTTP/1.1 ${status} Test`, ...headers, `Content-Length: ${body.length}`, "", body].join(
      "\r\n",
    ),
  );
}

function stub(response: Uint8Array, remoteAddress?: string) {
  const chunks: Uint8Array[] = [];
  let expectedHostname: string | undefined;
  let connectCalls = 0;
  let closed = false;

  const socket: SocketLike = {
    opened: Promise.resolve({ remoteAddress }),
    startTls(options) {
      expectedHostname = options?.expectedServerHostname;
      return socket;
    },
    writable: new WritableStream<Uint8Array>({ write(chunk) { chunks.push(chunk); } }),
    readable: new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(response);
        controller.close();
      },
    }),
    close: async () => { closed = true; },
  };

  const connector: Connector = () => {
    connectCalls += 1;
    return socket;
  };

  return {
    connector,
    connectCalls: () => connectCalls,
    request: () => decoder.decode(concat(chunks)),
    expectedHostname: () => expectedHostname,
    closed: () => closed,
  };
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

test("metadata URLs must be HTTPS with a public hostname", async () => {
  const s = stub(responseBytes(200, ["Content-Type: application/json"], "{}"), "1.1.1.1");
  const fetcher = createCimdFetcher(s.connector);

  for (const url of [
    "http://client.example.com/client.json",
    "https://user:pass@client.example.com/client.json",
    "https://client.example.com/client.json#fragment",
    "https://localhost/client.json",
    "https://foo.internal/client.json",
    "https://127.1/client.json",
    "https://10.0.0.1/client.json",
  ]) {
    await expect(fetcher(url)).rejects.toThrow();
  }
  expect(s.connectCalls()).toBe(0);
});

test("a missing or private peer address fails before any HTTP is sent", async () => {
  for (const remoteAddress of [undefined, "10.0.0.1", "127.0.0.1", "192.168.1.5"]) {
    const s = stub(responseBytes(200, ["Content-Type: application/json"], "{}"), remoteAddress);
    const fetcher = createCimdFetcher(s.connector);
    await expect(fetcher("https://client.example.com/client.json")).rejects.toThrow();
    expect(s.request()).toBe("");
  }
});

test("TLS is pinned to the original hostname and supplied method/headers are honoured", async () => {
  const s = stub(responseBytes(200, ["Content-Type: application/json"], "{}"), "1.1.1.1");
  const fetcher = createCimdFetcher(s.connector);
  await fetcher("https://client.example.com/client.json", {
    method: "HEAD",
    headers: { "If-None-Match": '"abc"' },
  });

  expect(s.expectedHostname()).toBe("client.example.com");
  expect(s.request()).toContain("HEAD /client.json HTTP/1.1");
  expect(s.request().toLowerCase()).toContain("if-none-match: \"abc\"");
  expect(s.closed()).toBe(true);
});

test("an aborted signal stops the fetch", async () => {
  const s = stub(responseBytes(200, ["Content-Type: application/json"], "{}"), "1.1.1.1");
  const controller = new AbortController();
  controller.abort();
  const fetcher = createCimdFetcher(s.connector);
  await expect(
    fetcher("https://client.example.com/client.json", { signal: controller.signal }),
  ).rejects.toThrow();
});

test("all redirects are rejected but 304 Not Modified is allowed", async () => {
  const fetcher = (status: number) =>
    createCimdFetcher(
      stub(responseBytes(status, ["ETag: abc"], ""), "1.1.1.1").connector,
    );

  for (const status of [300, 301, 302, 303, 305, 306, 307, 308]) {
    await expect(fetcher(status)("https://client.example.com/client.json")).rejects.toThrow();
  }

  const notModified = await fetcher(304)("https://client.example.com/client.json");
  expect(notModified.status).toBe(304);
  expect(notModified.headers.get("etag")).toBe("abc");
});

test("oversized responses are rejected", async () => {
  const huge = "x".repeat(70 * 1024);
  const s = stub(responseBytes(200, ["Content-Type: application/json"], huge), "1.1.1.1");
  await expect(
    createCimdFetcher(s.connector)("https://client.example.com/client.json"),
  ).rejects.toThrow();
});

test("chunked responses are parsed safely", async () => {
  const chunked = encoder.encode(
    ["HTTP/1.1 200 OK", "Content-Type: application/json", "Transfer-Encoding: chunked", "", "5\r\nhello\r\n6\r\n world\r\n0\r\n\r\n"].join(
      "\r\n",
    ),
  );
  const response = await createCimdFetcher(
    stub(chunked, "1.1.1.1").connector,
  )("https://client.example.com/client.json");
  expect(await response.text()).toBe("hello world");
});
