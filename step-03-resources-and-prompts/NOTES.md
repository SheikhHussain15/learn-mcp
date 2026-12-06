https://learn-mcp-step-03.hr7730774.workers.dev/mcp

Deployed Worker: `learn-mcp-step-03`
Worker URL: https://learn-mcp-step-03.hr7730774.workers.dev
Live MCP endpoint: https://learn-mcp-step-03.hr7730774.workers.dev/mcp

# Step 03 notes

This server keeps the four notes tools from step 2, publishes every note as a
resource (`note://{id}`), sends `notifications/resources/list_changed` after a
successful create or delete, and offers one prompt, `summarize_notes`.

The prompt does **not** read all notes from KV and paste them into the prompt.
Its messages only give instructions: use `list_notes`, the `note://` resources
(`resources/list` and `resources/read`), or `get_note` to fetch the notes, then
summarize what those notes actually say. If a `tag` argument is given, the
model focuses on notes that carry that tag. This keeps the prompt small and
lets the model work the same way in any client.

## Why MCP prompts are rarely used today

Prompts are still part of the MCP specification and are not deprecated, but very
few servers offer them. A prompt is a ready-made message template that a person
has to find and choose first, often from a slash menu. In practice most people
just type what they want, and the model picks the right tools on its own. Client
support is uneven too: one client may show a prompt menu, another may hide it,
and a third may not show prompts at all. So a prompt is easy to build but often
goes unused, which is why this step keeps it small.

## How a skill over MCP differs from an MCP prompt

A skill (step 10) is a short set of instructions served as a `skill://` resource
and read with `resources/read`. It describes a repeatable procedure the server
wants the model to know about. A prompt is a one-off message template that
starts a task when a human selects it. In short: a prompt is a message the user
starts; a skill is know-how the model pulls in when it becomes relevant.

## Who chooses a prompt and who chooses a skill

- The **user** chooses a prompt. They open the prompt menu (or type a slash
  command) and decide to run `summarize_notes`.
- The **model** chooses a skill. The server just makes the skill available; the
  model reads it when it decides the procedure applies to the current task.
- For comparison: the model chooses **tools**, while the app or user chooses
  which **resources** to attach.

## When each one loads

A prompt loads only when the user picks it. Its messages become the starting
messages of that conversation, whether or not they are needed later.

A skill loads on demand, in the middle of a task, when the model decides it
needs that know-how. Only the relevant skill is read, so the rest of the
server's instructions stay out of the model's context.

## Why skills work better across different clients

Every MCP client already understands resources: it can call `resources/list`
and `resources/read` in the same standard way. Prompt menus and slash commands
are not standard across clients, and some clients do not expose prompts at all.
Serving reusable know-how as a resource means any client can discover and read
it without special UI, and the model can find it by itself instead of waiting
for a human to open a menu. That is why step 10 uses skills for procedures that
prompts were originally meant to handle.

## Feature review: tool, resource or prompt?

This is the review of every feature in this server. The rule I used is about
**who decides to use the feature**: the model picks tools, the app or user picks
resources to attach, and the user picks prompts.

| Feature | MCP type | Why this type is right |
| --- | --- | --- |
| `note://{id}` (registered name `note`) | **Resource** (with a `note://{id}` resource template) | A note is read-only data with a fixed address. The user or app can attach one exact note to a chat through `resources/list` and `resources/read`. A tool would let the model decide when to fetch it, which takes away that deliberate user choice. The template's `list` callback keeps every saved note discoverable. |
| `list_notes` | **Tool** | This is a query the model runs when it needs to know what notes exist. It returns a short text list plus structured data, and the model decides when to call it. A resource list gives URIs and names, but not this structured view, and not every client shows resource lists to the model. It is also a step 2 tool we must keep so the earlier server still works. |
| `get_note` | **Tool** | The model picks a note by id and reads it. This is intentionally a second path alongside `resources/read`, for clients that do not show resources to the model. Keeping both means the same note is reachable all three ways, which is the point of this step. |
| `create_note` | **Tool** | Writing new data changes state. Resources are read-only and prompts are just templates, so only a tool can do this. The Zod input schema and annotations tell the model exactly how to call it safely. |
| `delete_note` | **Tool** | This is a destructive write, so it must be a tool with `destructiveHint: true`. It checks the note exists first so the model gets a clear error, then reports success. |
| `notifications/resources/list_changed` | **Notification** (not a tool, resource or prompt) | This is a server-to-client message, not one of the three primitives. It is sent after a successful create or delete because those actions change what `resources/list` returns. A notification is right here: the client subscribes once with `subscriptions/listen` instead of the model polling with a tool. With no stream open it is a no-op, which is fine for this step. |
| `summarize_notes` | **Prompt** | A named message template with an optional `tag` argument that the user chooses to start a task. It is correct for this teaching step because it shows that a human, not the model, starts a prompt. Its messages only give instructions, so the model still uses the notes tools and resources to get the data. |

### Should any feature move to a different MCP type?

**No feature should move in this step.** Here is why:

- The four tools are the step 2 baseline. Moving or removing one would break the
  rule that each step builds on the same server, and would break existing tests.
- `get_note` and `list_notes` overlap with the resources on purpose. That overlap
  is a portability fallback for clients that hide resources, such as some
  ChatGPT setups. Removing them would make notes unreachable in those clients.
- The list-changed notification belongs with the create and delete tools. It
  cannot be a resource or a prompt, and turning it into a polling tool would be
  worse for both the client and the model.
- `summarize_notes` has to be a prompt for Stage 4 of this step, and keeping it
  here demonstrates the limitation we learned about: few clients show prompts,
  so it may rarely be used.

One honest note for later: if I were designing a client-ready server from
scratch today, `summarize_notes` would be a **skill served over MCP**, not a
prompt. The model would load it when a summary was needed, and it would work in
clients with no prompt menu. That is what step 10 teaches. Changing it now would
not fix a problem in this step; it would skip part of the bootcamp.
