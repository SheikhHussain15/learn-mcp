import { env } from "cloudflare:workers";
import { McpServer, ResourceTemplate } from "@modelcontextprotocol/server";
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

function errorResult(message: string) {
  return {
    content: [{ type: "text" as const, text: message }],
    isError: true,
  };
}

// Read a note from KV and make sure it has the shape we expect.
async function readNote(notes: KVNamespace, id: string): Promise<Note | null> {
  const value = await notes.get(noteKey(id), "json");
  if (value === null) return null;

  const note = parseNote(value);
  if (!note) {
    throw new Error(`Stored note "${id}" has an invalid shape.`);
  }

  return note;
}

// Return all stored notes, newest first.
async function readAllNotes(notes: KVNamespace): Promise<Note[]> {
  const listed = await notes.list({ prefix: NOTE_KEY_PREFIX });
  const allNotes: Note[] = [];

  for (const key of listed.keys) {
    const value = await notes.get(key.name, "json");
    if (value === null) continue;

    const note = parseNote(value);
    if (!note) {
      throw new Error(`Stored note "${key.name}" has an invalid shape.`);
    }

    allNotes.push(note);
  }

  allNotes.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  return allNotes;
}

function noteUri(id: string): string {
  return `note://${id}`;
}

function noteResourceText(note: Note): string {
  return `# ${note.title}\n\n${note.content}\n\nCreated: ${note.createdAt}\nUpdated: ${note.updatedAt}\nID: ${note.id}`;
}

// One-time module-scope handler reference (set after createServer is defined below).
// This is NOT request-scoped mutable env; it lets tool handlers notify the shared handler.
let handler!: ReturnType<typeof createMcpHandler>;

function createServer(): McpServer {
  const server = new McpServer({
    name: "learn-mcp-step-03",
    version: "1.0.0",
  });

  // Read KV binding from the Cloudflare Workers runtime env (fresh per request context).
  const notes = (env as Env).NOTES;

  // Resource template: exposes each saved note as note://{id}.
  // The list callback makes saved notes discoverable through resources/list.
  server.registerResource(
    "note",
    new ResourceTemplate("note://{id}", {
      list: async () => {
        const allNotes = await readAllNotes(notes);
        return {
          resources: allNotes.map((note) => ({
            uri: noteUri(note.id),
            name: note.title,
            description: `Saved note ${note.id}`,
            mimeType: "text/plain",
          })),
        };
      },
    }),
    {
      description: "A saved note from the Step 03 notes server.",
      mimeType: "text/plain",
    },
    async (uri, variables) => {
      const rawId = variables.id;
      const id = Array.isArray(rawId) ? rawId[0] : rawId;
      if (!id) {
        throw new Error("A note id is required.");
      }

      const note = await readNote(notes, id);
      if (!note) {
        throw new Error(`Note "${id}" was not found.`);
      }

      return {
        contents: [
          {
            uri: uri.toString(),
            name: note.title,
            mimeType: "text/plain",
            text: noteResourceText(note),
          },
        ],
      };
    },
  );

  // Tool 1: list all notes so the model can see what exists.
  server.registerTool(
    "list_notes",
    {
      description: "List saved notes. Returns newest notes first.",
      inputSchema: z.object({}),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
      },
    },
    async () => {
      const allNotes = await readAllNotes(notes);
      const lines =
        allNotes.length === 0
          ? ["No notes saved yet."]
          : allNotes.map(
              (note, index) => `${index + 1}. ${note.title} (id: ${note.id})`,
            );

      return {
        content: [{ type: "text", text: lines.join("\n") }],
        structuredContent: { notes: allNotes },
      };
    },
  );

  // Tool 2: fetch one note by id.
  server.registerTool(
    "get_note",
    {
      description: "Get one saved note by its id.",
      inputSchema: z.object({
        id: z.string().trim().min(1).describe("The note id to fetch"),
      }),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
      },
    },
    async ({ id }) => {
      const note = await readNote(notes, id);
      if (!note) {
        return errorResult(`Note "${id}" was not found.`);
      }

      return {
        content: [
          {
            type: "text",
            text: `# ${note.title}\n\n${note.content}`,
          },
        ],
        structuredContent: { note },
      };
    },
  );

  // Tool 3: create a note and store it in KV.
  server.registerTool(
    "create_note",
    {
      description: "Create a new note with a title and content.",
      inputSchema: z.object({
        title: z.string().trim().min(1).max(120).describe("Short note title"),
        content: z
          .string()
          .trim()
          .min(1)
          .max(5000)
          .describe("The note content"),
      }),
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
      },
    },
    async ({ title, content }) => {
      const now = new Date().toISOString();
      const note: Note = {
        id: crypto.randomUUID(),
        title,
        content,
        createdAt: now,
        updatedAt: now,
      };

      await notes.put(noteKey(note.id), JSON.stringify(note));
      // Notify only after a successful write (no-op if no subscriptions/listen stream is open).
      await handler.notify.resourcesChanged();

      return {
        content: [{ type: "text", text: `Saved note "${note.title}" (${note.id}).` }],
        structuredContent: { note },
      };
    },
  );

  // Tool 4: delete a note by id.
  server.registerTool(
    "delete_note",
    {
      description: "Delete a saved note by its id.",
      inputSchema: z.object({
        id: z.string().trim().min(1).describe("The note id to delete"),
      }),
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
      },
    },
    async ({ id }) => {
      const existing = await readNote(notes, id);
      if (!existing) {
        return errorResult(`Note "${id}" was not found.`);
      }

      await notes.delete(noteKey(id));
      // Notify only after a successful delete.
      await handler.notify.resourcesChanged();

      return {
        content: [{ type: "text", text: `Deleted note "${existing.title}" (${id}).` }],
        structuredContent: { deleted: true, id },
      };
    },
  );

  // Prompt: a message template the user chooses to run. It only gives
  // instructions; the model still fetches the notes itself through our
  // tools and resources, so the prompt stays small and works in any client.
  server.registerPrompt(
    "summarize_notes",
    {
      title: "Summarize notes",
      description:
        "Summarize saved notes. Optionally focus on notes that carry a given tag.",
      argsSchema: z.object({
        tag: z
          .string()
          .trim()
          .min(1)
          .optional()
          .describe("Optional tag to focus the summary on"),
      }),
    },
    async ({ tag }) => {
      const instructions = [
        "Summarize my saved notes.",
        tag
          ? `Focus only on notes with the tag "${tag}". A tag may appear in a note's title or content; leave out notes that do not match.`
          : "Cover all of the saved notes.",
        "Use the list_notes tool to discover which notes exist, then read their full text through the note:// resources (resources/list and resources/read) or the get_note tool. Base the summary only on what those notes actually say.",
        "If there are no matching notes, say so plainly instead of inventing a summary.",
      ];

      return {
        messages: [
          {
            role: "user" as const,
            content: {
              type: "text" as const,
              text: instructions.join("\n\n"),
            },
          },
        ],
      };
    },
  );

  return server;
}

// Create one handler at module scope so notify/subscriptions work for this handler instance.
handler = createMcpHandler(createServer);

export default {
  fetch(request: Request, _env: Env, ctx: ExecutionContext) {
    // Fresh MCP server per request (factory); KV is read via cloudflare:workers env.
    return handler(request, _env, ctx);
  },
};

