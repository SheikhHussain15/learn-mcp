/// <reference types="@cloudflare/vitest-pool-workers/types" />

import { SELF } from "cloudflare:test";
import { beforeAll, beforeEach, expect, test } from "vitest";
import { issueAccessToken } from "./oauth-helper";

interface ToolResult {
  content?: Array<{ type: string; text?: string }>;
  structuredContent?: Record<string, unknown>;
  isError?: boolean;
}

interface McpResponse {
  jsonrpc: string;
  id: number | string | null;
  result?: any;
  error?: { message: string; code?: number };
}

interface NoteRecord {
  id: string;
  title: string;
  content: string;
  createdAt: string;
  updatedAt: string;
}

let nextId = 1;
let accessToken = "";

beforeAll(async () => {
  accessToken = await issueAccessToken(["mcp:read", "mcp:write"]);
});

function parseMcpResponse(body: string): McpResponse {
  const trimmed = body.trim();

  // MCP Streamable HTTP can answer as plain JSON or as an SSE "data:" line.
  if (trimmed.startsWith("{")) {
    return JSON.parse(trimmed) as McpResponse;
  }

  const dataLine = trimmed
    .split(/\r?\n/)
    .find((line) => line.startsWith("data:"));

  if (!dataLine) {
    throw new Error(`Could not find MCP JSON in response:\n${body}`);
  }

  return JSON.parse(dataLine.slice("data:".length).trim()) as McpResponse;
}

async function rpc(method: string, params: Record<string, unknown> = {}) {
  const body = {
    jsonrpc: "2.0",
    id: nextId++,
    method,
    params,
  };

  const response = await SELF.fetch("https://example.com/mcp", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      "MCP-Protocol-Version": "2025-11-25",
      authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify(body),
  });

  const text = await response.text();
  expect(response.status, `HTTP ${response.status}: ${text}`).toBe(200);

  return parseMcpResponse(text);
}

async function callTool(name: string, args: Record<string, unknown> = {}) {
  const rpcResult = await rpc("tools/call", { name, arguments: args });
  expect(rpcResult.error?.message).toBeUndefined();
  expect(rpcResult.result).toBeDefined();
  return rpcResult.result as ToolResult;
}

beforeEach(() => {
  nextId = 1;
});

test("list_notes starts empty", async () => {
  const result = await callTool("list_notes", {});

  expect(result.isError).toBeFalsy();
  expect(result.structuredContent?.notes).toEqual([]);
  expect(result.content?.[0]?.text).toContain("No notes saved yet");
});

test("create_note saves a note and list_notes returns it", async () => {
  const created = await callTool("create_note", {
    title: "First note",
    content: "Remember the milk",
  });

  expect(created.isError).toBeFalsy();
  const note = created.structuredContent?.note as NoteRecord;
  expect(note.id).toBeTruthy();
  expect(note.title).toBe("First note");
  expect(note.content).toBe("Remember the milk");

  const listed = await callTool("list_notes", {});
  const notes = listed.structuredContent?.notes as NoteRecord[];

  expect(notes).toHaveLength(1);
  expect(notes[0].id).toBe(note.id);
  expect(notes[0].title).toBe("First note");
});

test("get_note returns the saved note", async () => {
  const created = await callTool("create_note", {
    title: "Read me",
    content: "This is the note body",
  });

  const id = (created.structuredContent?.note as NoteRecord).id;
  const fetched = await callTool("get_note", { id });

  expect(fetched.isError).toBeFalsy();
  expect(fetched.structuredContent?.note).toMatchObject({
    id,
    title: "Read me",
    content: "This is the note body",
  });
  expect(fetched.content?.[0]?.text).toContain("This is the note body");
});

test("delete_note removes the note", async () => {
  const created = await callTool("create_note", {
    title: "Temporary",
    content: "Delete this note",
  });

  const id = (created.structuredContent?.note as NoteRecord).id;
  const deleted = await callTool("delete_note", { id });

  expect(deleted.isError).toBeFalsy();
  expect(deleted.structuredContent).toMatchObject({ deleted: true, id });

  const listed = await callTool("list_notes", {});
  const notes = listed.structuredContent?.notes as NoteRecord[];
  expect(notes.some((note) => note.id === id)).toBe(false);
});

test("get_note returns a clear error for a missing id", async () => {
  const result = await callTool("get_note", { id: "does-not-exist" });

  expect(result.isError).toBe(true);
  expect(result.content?.[0]?.text).toContain("does-not-exist");
  expect(result.content?.[0]?.text).toContain("not found");
});

test("delete_note returns a clear error for a missing id", async () => {
  const result = await callTool("delete_note", { id: "missing-note" });

  expect(result.isError).toBe(true);
  expect(result.content?.[0]?.text).toContain("missing-note");
  expect(result.content?.[0]?.text).toContain("not found");
});

test("create_note rejects an empty title", async () => {
  const result = await callTool("create_note", {
    title: "",
    content: "This should fail validation",
  });

  expect(result.isError).toBe(true);
  const message = result.content?.[0]?.text ?? "";
  expect(message.toLowerCase()).toMatch(/title|invalid|too small|required/);
});

test("create_note rejects content that is too long", async () => {
  const result = await callTool("create_note", {
    title: "Too long",
    content: "a".repeat(5001),
  });

  expect(result.isError).toBe(true);
  const message = result.content?.[0]?.text ?? "";
  expect(message.toLowerCase()).toMatch(/content|too big|too long|maximum|5000/);
});

test("resources/templates/list exposes the note://{id} template", async () => {
  const result = await rpc("resources/templates/list", {});

  expect(result.error?.message).toBeUndefined();
  const templates = result.result?.resourceTemplates as Array<Record<string, unknown>>;
  expect(templates).toBeDefined();
  expect(templates.some((t) => t.uriTemplate === "note://{id}")).toBe(true);
});

test("resources/list returns saved notes as note resources", async () => {
  const created = await callTool("create_note", {
    title: "Resource note",
    content: "This note should appear as a resource",
  });
  const note = created.structuredContent?.note as NoteRecord;

  const result = await rpc("resources/list", {});
  expect(result.error?.message).toBeUndefined();

  const resources = result.result?.resources as Array<Record<string, unknown>>;
  expect(resources).toBeDefined();
  const match = resources.find((r) => r.uri === `note://${note.id}`);
  expect(match).toBeDefined();
  expect(match?.name).toBe("Resource note");
  expect(match?.mimeType).toBe("text/plain");
});

test("resources/read returns the actual note text", async () => {
  const created = await callTool("create_note", {
    title: "Readable note",
    content: "Hello from the resource",
  });
  const note = created.structuredContent?.note as NoteRecord;

  const result = await rpc("resources/read", { uri: `note://${note.id}` });
  expect(result.error?.message).toBeUndefined();

  const contents = result.result?.contents as Array<Record<string, unknown>>;
  expect(contents).toHaveLength(1);
  expect(contents[0].uri).toBe(`note://${note.id}`);
  expect(contents[0].mimeType).toBe("text/plain");
  expect(String(contents[0].text)).toContain("Readable note");
  expect(String(contents[0].text)).toContain("Hello from the resource");
});

test("resources/read returns an error for a missing note", async () => {
  const result = await rpc("resources/read", { uri: "note://does-not-exist" });

  // The SDK may surface this as a JSON-RPC error or as a tool-like error payload.
  const message = result.error?.message ?? JSON.stringify(result.result ?? "");
  expect(message.toLowerCase()).toContain("not found");
});

test("prompts/list exposes the summarize_notes prompt with an optional tag", async () => {
  const result = await rpc("prompts/list", {});

  expect(result.error?.message).toBeUndefined();
  const prompts = result.result?.prompts as Array<Record<string, unknown>>;
  expect(prompts).toBeDefined();

  const summarize = prompts.find((p) => p.name === "summarize_notes");
  expect(summarize).toBeDefined();

  const args = summarize?.arguments as Array<Record<string, unknown>>;
  expect(args).toBeDefined();
  const tagArg = args.find((a) => a.name === "tag");
  expect(tagArg).toBeDefined();
  expect(tagArg?.required).toBe(false);
});

function promptText(result: McpResponse): string {
  const messages = result.result?.messages as Array<Record<string, unknown>>;
  expect(messages).toBeDefined();
  expect(messages.length).toBeGreaterThan(0);
  expect(messages[0].role).toBe("user");

  const content = messages[0].content as Record<string, unknown>;
  return String(content.text ?? "");
}

test("prompts/get with no tag tells the model to use the notes tools and resources", async () => {
  const result = await rpc("prompts/get", { name: "summarize_notes" });

  expect(result.error?.message).toBeUndefined();
  const text = promptText(result);

  expect(text.toLowerCase()).toContain("summarize");
  expect(text).toContain("list_notes");
  expect(text).toContain("note://");
  expect(text).toContain("resources/read");
  expect(text.toLowerCase()).toContain("get_note");
  // With no tag there is no tag-specific instruction.
  expect(text.toLowerCase()).not.toContain("focus only on notes with the tag");
});

test("prompts/get with a tag tells the model to focus on that tag", async () => {
  const result = await rpc("prompts/get", {
    name: "summarize_notes",
    arguments: { tag: "quarterly" },
  });

  expect(result.error?.message).toBeUndefined();
  const text = promptText(result);

  expect(text).toContain("quarterly");
  expect(text.toLowerCase()).toContain("focus only on notes with the tag");
  expect(text).toContain("list_notes");
  expect(text).toContain("note://");
});

test("prompts/get does not bake saved note content into the prompt", async () => {
  const sentinel = "UNIQUE_SENTINEL_DO_NOT_EMBED_8f3a";
  await callTool("create_note", {
    title: "Private note",
    content: sentinel,
  });

  const result = await rpc("prompts/get", { name: "summarize_notes" });
  expect(result.error?.message).toBeUndefined();

  // The model must fetch notes itself; the prompt carries instructions only.
  expect(promptText(result)).not.toContain(sentinel);
});
