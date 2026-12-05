/// <reference types="@cloudflare/vitest-pool-workers/types" />

import { SELF } from "cloudflare:test";
import { beforeEach, expect, test } from "vitest";

interface ToolResult {
  content?: Array<{ type: string; text?: string }>;
  structuredContent?: Record<string, unknown>;
  isError?: boolean;
}

interface McpResponse {
  jsonrpc: string;
  id: number | string | null;
  result?: ToolResult;
  error?: { message: string };
}

interface NoteRecord {
  id: string;
  title: string;
  content: string;
  createdAt: string;
  updatedAt: string;
}

let nextId = 1;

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
    throw new Error(`Could not find MCP JSON in response: ${body}`);
  }

  return JSON.parse(dataLine.slice("data:".length).trim()) as McpResponse;
}

async function callTool(
  name: string,
  arguments_: Record<string, unknown>,
): Promise<McpResponse> {
  const id = nextId++;
  const response = await SELF.fetch("http://localhost/mcp", {
    method: "POST",
    headers: {
      Host: "localhost",
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id,
      method: "tools/call",
      params: { name, arguments: arguments_ },
    }),
  });

  const body = await response.text();
  expect(response.status, `HTTP ${response.status} for ${name}: ${body}`).toBe(200);

  const payload = parseMcpResponse(body);
  expect(payload.jsonrpc).toBe("2.0");
  expect(payload.id).toBe(id);
  expect(payload.error, `Protocol error for ${name}: ${body}`).toBeUndefined();
  expect(payload.result, `Missing result for ${name}: ${body}`).toBeDefined();
  return payload;
}

function expectToolError(payload: McpResponse, messagePart: string): string {
  const result = payload.result;
  expect(result?.isError).toBe(true);
  const text = result?.content?.find((item) => item.type === "text")?.text ?? "";
  expect(text).toContain(messagePart);
  return text;
}

async function createNote(title: string, content: string): Promise<NoteRecord> {
  const payload = await callTool("create_note", { title, content });
  expect(payload.result?.isError).toBeFalsy();
  const note = payload.result?.structuredContent?.note as NoteRecord | undefined;
  expect(note, "create_note should return a note").toBeDefined();
  return note as NoteRecord;
}

beforeEach(async () => {
  // Tests share the same local KV namespace. Clearing notes keeps each test
  // independent so one test does not affect the next.
  const listed = await callTool("list_notes", { limit: 50 });
  const notes = (listed.result?.structuredContent?.notes ?? []) as Array<{ id: string }>;
  for (const note of notes) {
    const deleted = await callTool("delete_note", { id: note.id });
    expect(deleted.result?.isError).toBeFalsy();
  }
});

test("create_note stores a note and returns its fields", async () => {
  const note = await createNote("Shopping list", "Milk, eggs, bread");

  expect(note.id).toMatch(
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
  );
  expect(note.title).toBe("Shopping list");
  expect(note.content).toBe("Milk, eggs, bread");
  expect(Date.parse(note.createdAt)).not.toBeNaN();
  expect(note.updatedAt).toBe(note.createdAt);
});

test("list_notes returns saved notes with previews", async () => {
  const created = await createNote("Trip plan", "Visit Lahore Fort and eat nihari.");

  const listed = await callTool("list_notes", { limit: 10 });
  const result = listed.result;
  expect(result?.isError).toBeFalsy();

  const notes = (result?.structuredContent?.notes ?? []) as Array<Record<string, unknown>>;
  expect(notes.length).toBeGreaterThanOrEqual(1);

  const found = notes.find((note) => note.id === created.id);
  expect(found, "created note should appear in list_notes").toBeDefined();
  expect(found).toMatchObject({
    id: created.id,
    title: "Trip plan",
    createdAt: created.createdAt,
    updatedAt: created.updatedAt,
  });
  expect(found?.contentPreview).toContain("Visit Lahore Fort");
  expect(found?.content).toBeUndefined(); // list returns preview, not full content
});

test("get_note returns an existing note", async () => {
  const created = await createNote("Read later", "Finish the MCP tool design lesson.");

  const payload = await callTool("get_note", { id: created.id });
  expect(payload.result?.isError).toBeFalsy();
  expect(payload.result?.structuredContent?.note).toEqual(created);
});

test("get_note returns a clear error for a missing note", async () => {
  const payload = await callTool("get_note", { id: "does-not-exist" });
  expectToolError(payload, "Note not found");
  expectToolError(payload, "does-not-exist");
});

test("delete_note removes an existing note", async () => {
  const created = await createNote("Temporary", "Delete me");

  const deleted = await callTool("delete_note", { id: created.id });
  expect(deleted.result?.isError).toBeFalsy();
  expect(deleted.result?.structuredContent).toEqual({ deletedId: created.id });

  const after = await callTool("get_note", { id: created.id });
  expectToolError(after, "Note not found");
});

test("delete_note returns a clear error for a missing note", async () => {
  const payload = await callTool("delete_note", { id: "missing-note-id" });
  expectToolError(payload, "Cannot delete note");
  expectToolError(payload, "missing-note-id");
});

test("invalid inputs return clear errors", async () => {
  const missingTitle = await callTool("create_note", { title: "", content: "hello" });
  expectToolError(missingTitle, "Title is required");

  const missingContent = await callTool("create_note", { title: "Hi", content: "   " });
  expectToolError(missingContent, "Content is required");

  const badLimit = await callTool("list_notes", { limit: 0 });
  const badLimitText = expectToolError(badLimit, "limit");
  expect(badLimitText.toLowerCase()).toContain("limit");

  const badId = await callTool("get_note", { id: "" });
  expectToolError(badId, "Note ID is required");
});

test("concurrent create_note calls keep each request separate", async () => {
  const inputs = Array.from({ length: 20 }, (_, index) => ({
    title: `Concurrent note ${index + 1}`,
    content: `Content for note ${index + 1}`,
  }));

  // Promise.all starts all requests before waiting, so these creates overlap.
  const notes = await Promise.all(
    inputs.map((input) => createNote(input.title, input.content)),
  );

  const ids = new Set(notes.map((note) => note.id));
  expect(ids.size).toBe(inputs.length);

  for (const input of inputs) {
    const match = notes.find((note) => note.title === input.title);
    expect(match, `missing note for ${input.title}`).toBeDefined();
    expect(match?.content).toBe(input.content);
  }

  const listed = await callTool("list_notes", { limit: 50 });
  const listedNotes = (listed.result?.structuredContent?.notes ?? []) as Array<{
    id: string;
    title: string;
  }>;
  for (const input of inputs) {
    expect(listedNotes.some((note) => note.title === input.title)).toBe(true);
  }
});
