/// <reference types="@cloudflare/vitest-pool-workers/types" />

import { env, SELF } from "cloudflare:test";
import { beforeAll, expect, test } from "vitest";
import { ORG_CLAIM } from "../src/auth-config";
import { noteKey, readAllNotes, readNote, type Note } from "../src/notes-store";
import type { VerifiedIdentity } from "../src/identity";
import { issueAccessToken } from "./oauth-helper";

let token = "";
let caller: VerifiedIdentity = { userId: "", orgId: "", role: "member" };
let nextId = 1;

beforeAll(async () => {
  token = await issueAccessToken(["mcp:read", "mcp:write"]);
  const part = token.split(".")[1] ?? "";
  const padded = part.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(part.length / 4) * 4, "=");
  const claims = JSON.parse(atob(padded)) as Record<string, unknown>;
  caller = {
    userId: String(claims.sub),
    orgId: String(claims[ORG_CLAIM]),
    role: "member",
  };
});

async function callTool(name: string, args: Record<string, unknown>) {
  const response = await SELF.fetch("https://example.com/mcp", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      "MCP-Protocol-Version": "2025-11-25",
      authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: nextId++,
      method: "tools/call",
      params: { name, arguments: args },
    }),
  });
  expect(response.status).toBe(200);
  const text = (await response.text()).trim();
  const json = text.startsWith("{")
    ? text
    : (text.split(/\r?\n/).find((line) => line.startsWith("data:")) ?? "").slice(5).trim();
  return JSON.parse(json) as {
    result?: { isError?: boolean; structuredContent?: Record<string, unknown>; content?: Array<{ text?: string }> };
  };
}

function makeNote(title: string): Note {
  const now = new Date().toISOString();
  return { id: crypto.randomUUID(), title, content: "private body", createdAt: now, updatedAt: now };
}

test("note keys use the verified org and user prefix", async () => {
  const note = makeNote("Prefixed");
  await env.NOTES.put(noteKey(caller, note.id), JSON.stringify(note));
  expect(noteKey(caller, note.id)).toBe(
    `org:${caller.orgId}:user:${caller.userId}:note:${note.id}`,
  );
});

test("a user sees only their own notes in the same organisation", async () => {
  const own = makeNote("My note");
  await env.NOTES.put(noteKey(caller, own.id), JSON.stringify(own));

  const other: VerifiedIdentity = { ...caller, userId: "user-b" };
  const otherNote = makeNote("Other user's note");
  await env.NOTES.put(noteKey(other, otherNote.id), JSON.stringify(otherNote));

  const listed = await callTool("list_notes", {});
  const notes = (listed.result?.structuredContent?.notes ?? []) as Note[];
  expect(notes.some((note) => note.id === own.id)).toBe(true);
  expect(notes.some((note) => note.id === otherNote.id)).toBe(false);

  const fetched = await callTool("get_note", { id: otherNote.id });
  expect(fetched.result?.isError).toBe(true);
  expect(fetched.result?.content?.[0]?.text).toContain("not found");
});

test("a guessed note ID cannot be deleted by another user", async () => {
  const other: VerifiedIdentity = { ...caller, userId: "user-b" };
  const note = makeNote("Protected");
  await env.NOTES.put(noteKey(other, note.id), JSON.stringify(note));

  const deleted = await callTool("delete_note", { id: note.id });
  expect(deleted.result?.isError).toBe(true);
  expect(await env.NOTES.get(noteKey(other, note.id))).not.toBeNull();
});

test("a user in another organisation cannot read the note", async () => {
  const otherOrg: VerifiedIdentity = { userId: "user-c", orgId: "other-org", role: "member" };
  const note = makeNote("Other company");
  await env.NOTES.put(noteKey(otherOrg, note.id), JSON.stringify(note));

  expect(await readNote(env.NOTES, otherOrg, note.id)).not.toBeNull();
  expect(await env.NOTES.get(noteKey(caller, note.id))).toBeNull();
  const fetched = await callTool("get_note", { id: note.id });
  expect(fetched.result?.isError).toBe(true);
});

test("extra identity arguments cannot redirect where a note is stored", async () => {
  const created = await callTool("create_note", {
    title: "Still mine",
    content: "Owned by caller",
    userId: "user-b",
    orgId: "other-org",
    role: "admin",
  });
  const note = created.result?.structuredContent?.note as Note | undefined;
  expect(note?.id).toBeTruthy();
  expect(await env.NOTES.get(noteKey(caller, note!.id))).not.toBeNull();
  expect((await readAllNotes(env.NOTES, caller)).some((item) => item.id === note!.id)).toBe(true);
});
