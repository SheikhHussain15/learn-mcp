import type { VerifiedIdentity } from "./identity";

export type Note = {
  id: string;
  title: string;
  content: string;
  createdAt: string;
  updatedAt: string;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

export function parseNote(value: unknown): Note | null {
  if (!isRecord(value)) return null;
  const { id, title, content, createdAt, updatedAt } = value;
  if (
    typeof id !== "string" ||
    typeof title !== "string" ||
    typeof content !== "string" ||
    typeof createdAt !== "string" ||
    typeof updatedAt !== "string"
  ) {
    return null;
  }
  return { id, title, content, createdAt, updatedAt };
}

/**
 * Every note key starts with the verified company and user. A guessed ID
 * cannot point at another user's note because the prefix is never taken from
 * tool input.
 */
export function noteKeyPrefix(identity: VerifiedIdentity): string {
  if (!/^[\w-]+$/.test(identity.orgId) || !/^[\w-]+$/.test(identity.userId)) {
    throw new Error("Unexpected character in a company or user ID.");
  }
  return `org:${identity.orgId}:user:${identity.userId}:note:`;
}

export function noteKey(identity: VerifiedIdentity, id: string): string {
  if (!/^[\w-]+$/.test(id)) {
    throw new Error("Unexpected character in a note ID.");
  }
  return `${noteKeyPrefix(identity)}${id}`;
}

export async function readNote(
  notes: KVNamespace,
  identity: VerifiedIdentity,
  id: string,
): Promise<Note | null> {
  const value = await notes.get(noteKey(identity, id), "json");
  if (value === null) return null;
  const note = parseNote(value);
  if (!note) throw new Error(`Stored note "${id}" has an invalid shape.`);
  return note;
}

export async function readAllNotes(
  notes: KVNamespace,
  identity: VerifiedIdentity,
): Promise<Note[]> {
  const listed = await notes.list({ prefix: noteKeyPrefix(identity) });
  const allNotes: Note[] = [];

  for (const key of listed.keys) {
    const value = await notes.get(key.name, "json");
    if (value === null) continue;
    const note = parseNote(value);
    if (!note) throw new Error(`Stored note "${key.name}" has an invalid shape.`);
    allNotes.push(note);
  }

  allNotes.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  return allNotes;
}
