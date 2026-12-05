import { McpServer } from "@modelcontextprotocol/server";
import { createMcpHandler } from "agents/mcp/server";
import { z } from "zod";

// A Note is the small piece of data we store in Cloudflare KV.
// We keep the shape consistent so every tool reads and writes the same fields.
type Note = {
  id: string;
  title: string;
  content: string;
  createdAt: string;
  updatedAt: string;
};

// The Worker gets its bindings (like KV) through `env`.
// `NOTES` is the KV namespace where notes are stored.
type WorkerEnv = {
  NOTES: KVNamespace;
};

const NOTE_KEY_PREFIX = "note:";

function noteKey(id: string): string {
  return `${NOTE_KEY_PREFIX}${id}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function parseNote(value: unknown): Note | null {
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

function noteSummary(note: Note) {
  const preview =
    note.content.length > 120 ? `${note.content.slice(0, 117)}...` : note.content;

  return {
    id: note.id,
    title: note.title,
    createdAt: note.createdAt,
    updatedAt: note.updatedAt,
    contentPreview: preview,
  };
}

function textResult(text: string) {
  return { content: [{ type: "text" as const, text }] };
}

function errorResult(message: string) {
  return {
    content: [{ type: "text" as const, text: message }],
    isError: true,
  };
}

// Zod schemas describe tool inputs and outputs. The MCP SDK uses them to check
// arguments before the tool code runs, and to describe the tool to the model.
const noteIdSchema = z
  .string()
  .trim()
  .min(1, "Note ID is required.")
  .max(100, "Note ID is too long.")
  .describe("The unique ID of the note, for example the ID returned by create_note.");

const noteSchema = z.object({
  id: z.string().describe("The unique note ID."),
  title: z.string().describe("The note title."),
  content: z.string().describe("The full note content."),
  createdAt: z.string().describe("When the note was created, in ISO 8601 format."),
  updatedAt: z.string().describe("When the note was last updated, in ISO 8601 format."),
});

const noteSummarySchema = z.object({
  id: z.string().describe("The unique note ID."),
  title: z.string().describe("The note title."),
  createdAt: z.string().describe("When the note was created, in ISO 8601 format."),
  updatedAt: z.string().describe("When the note was last updated, in ISO 8601 format."),
  contentPreview: z
    .string()
    .describe("A short preview of the note content so list results stay small."),
});

const listNotesInputSchema = z.object({
  limit: z
    .number()
    .int("Limit must be a whole number.")
    .min(1, "Limit must be at least 1.")
    .max(50, "Limit cannot be more than 50.")
    .default(10)
    .describe("Maximum number of notes to return. Defaults to 10, maximum 50."),
  cursor: z
    .string()
    .trim()
    .min(1, "Cursor cannot be empty. Omit cursor to start from the beginning.")
    .max(512, "Cursor is too long. Use the cursor returned by list_notes.")
    .optional()
    .describe("Pagination cursor from a previous list_notes result. Omit to start at the beginning."),
});

const listNotesOutputSchema = z.object({
  notes: z.array(noteSummarySchema).describe("Notes in this page of results."),
  nextCursor: z
    .string()
    .nullable()
    .describe("Cursor for the next page, or null when there are no more notes."),
});

const getNoteInputSchema = z.object({
  id: noteIdSchema,
});

const getNoteOutputSchema = z.object({
  note: noteSchema,
});

const createNoteInputSchema = z.object({
  title: z
    .string()
    .trim()
    .min(1, "Title is required.")
    .max(120, "Title must be 120 characters or fewer.")
    .describe("Short title for the note."),
  content: z
    .string()
    .trim()
    .min(1, "Content is required.")
    .max(5000, "Content must be 5000 characters or fewer.")
    .describe("The note text to store."),
});

const createNoteOutputSchema = z.object({
  note: noteSchema,
});

const deleteNoteInputSchema = z.object({
  id: noteIdSchema,
});

const deleteNoteOutputSchema = z.object({
  deletedId: z.string().describe("The ID of the note that was deleted."),
});

async function readNote(env: WorkerEnv, id: string): Promise<Note | null> {
  const raw = await env.NOTES.get(noteKey(id));
  if (raw === null) return null;

  try {
    return parseNote(JSON.parse(raw));
  } catch {
    return null;
  }
}

// This factory is called for every request. It returns a brand-new MCP server
// and uses the request's env bindings, so note data comes from KV (storage),
// not from variables inside this Worker.
function createServer(env: WorkerEnv): McpServer {
  const server = new McpServer({
    name: "learn-mcp-step-02",
    version: "1.0.0",
  });

  server.registerTool(
    "list_notes",
    {
      title: "List notes",
      description:
        "List saved notes, newest-first by creation time is not guaranteed. Use this when the user wants to browse existing notes. Returns note IDs and short previews; use get_note to read the full content of one note.",
      inputSchema: listNotesInputSchema,
      outputSchema: listNotesOutputSchema,
      annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
    },
    async ({ limit, cursor }) => {
      try {
        const listed = await env.NOTES.list({
          prefix: NOTE_KEY_PREFIX,
          limit,
          cursor,
        });

        const notes: ReturnType<typeof noteSummary>[] = [];
        for (const key of listed.keys) {
          const id = key.name.slice(NOTE_KEY_PREFIX.length);
          const note = await readNote(env, id);
          if (note) {
            notes.push(noteSummary(note));
          }
        }

        const nextCursor = listed.list_complete ? null : listed.cursor;
        const structuredContent = { notes, nextCursor };
        const text =
          notes.length === 0
            ? "No notes found."
            : `Found ${notes.length} note(s).${nextCursor ? " More notes are available; call list_notes again with nextCursor." : ""}`;

        return {
          content: [{ type: "text", text }],
          structuredContent,
        };
      } catch {
        // Do not expose internal error details. Give a safe, helpful message.
        return errorResult(
          "Could not list notes right now. If you provided a cursor, make sure it is the nextCursor returned by a previous list_notes call (or omit cursor to start from the beginning). Otherwise, please try again.",
        );
      }
    },
  );

  server.registerTool(
    "get_note",
    {
      title: "Get note",
      description:
        "Get one note by its ID. Use this when the user wants to read the full content of a specific note. If the ID does not exist, the tool returns a clear error.",
      inputSchema: getNoteInputSchema,
      outputSchema: getNoteOutputSchema,
      annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
    },
    async ({ id }) => {
      try {
        const note = await readNote(env, id);
        if (!note) {
          return errorResult(
            `Note not found for ID "${id}". Check the ID and call list_notes to see available note IDs.`,
          );
        }

        return {
          content: [{ type: "text", text: `Note "${note.title}" (${note.id}).` }],
          structuredContent: { note },
        };
      } catch {
        return errorResult(
          "Could not read the note right now. Please check the note ID and try again, or call list_notes to confirm available notes.",
        );
      }
    },
  );

  server.registerTool(
    "create_note",
    {
      title: "Create note",
      description:
        "Create and save a new note. Use this when the user wants to store a note with a title and content. Returns the saved note, including its generated ID.",
      inputSchema: createNoteInputSchema,
      outputSchema: createNoteOutputSchema,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    async ({ title, content }) => {
      try {
        const now = new Date().toISOString();
        const note: Note = {
          id: crypto.randomUUID(),
          title,
          content,
          createdAt: now,
          updatedAt: now,
        };

        // KV is Cloudflare's persistent key-value storage. Writing here means the
        // note is saved outside this Worker instance, so it can be read later.
        await env.NOTES.put(noteKey(note.id), JSON.stringify(note));

        return {
          content: [{ type: "text", text: `Created note "${note.title}" with ID ${note.id}.` }],
          structuredContent: { note },
        };
      } catch {
        return errorResult(
          "Could not save the note right now. Please try again. If it keeps failing, check that the NOTES storage binding is configured.",
        );
      }
    },
  );

  server.registerTool(
    "delete_note",
    {
      title: "Delete note",
      description:
        "Delete a note by its ID. Use this only when the user clearly wants to remove a note. This action cannot be undone. If the ID does not exist, the tool returns a clear error.",
      inputSchema: deleteNoteInputSchema,
      outputSchema: deleteNoteOutputSchema,
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    async ({ id }) => {
      try {
        const existing = await readNote(env, id);
        if (!existing) {
          return errorResult(
            `Cannot delete note "${id}" because it was not found. Call list_notes to see available note IDs, then try delete_note again with a valid ID.`,
          );
        }

        await env.NOTES.delete(noteKey(id));

        return {
          content: [{ type: "text", text: `Deleted note "${existing.title}" (${id}).` }],
          structuredContent: { deletedId: id },
        };
      } catch {
        return errorResult(
          "Could not delete the note right now. Please check the note ID and try again. You can call list_notes to confirm the note still exists.",
        );
      }
    },
  );

  return server;
}

export default {
  fetch(request: Request, env: WorkerEnv, ctx: ExecutionContext) {
    // We create the MCP handler for this request and pass in the request's env.
    // That gives tools access to KV bindings without storing note data in memory.
    const handler = createMcpHandler(() => createServer(env));
    return handler(request, env, ctx);
  },
};
