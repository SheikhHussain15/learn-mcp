# Tool design comparison: bad example vs `list_notes`

This short note compares a **bad example** (`do_stuff` in `examples/bad-tool.ts`) with the real `list_notes` tool in `src/index.ts`.

The bad example is **only for learning**. It is not imported or registered by the real server.

## Quick comparison

| Part | Bad example (`do_stuff`) | Good tool (`list_notes`) | Why it matters |
|---|---|---|---|
| Tool name | `do_stuff` (vague) | `list_notes` (clear action) | A clear name helps the AI pick the right tool. "List notes" obviously means "show notes". "Do stuff" could mean anything. |
| Description | Missing | Explains when to use it and what it returns | The description tells the AI when this tool is the right choice. Without it, the AI has to guess. |
| Input schema | Loose (`z.object({}).passthrough()`) | Precise (`limit` is 1-50 integer, `cursor` is optional string) | A precise schema blocks bad input early and shows the AI exactly what arguments are allowed. |
| Output | Unclear text only | Structured content (`notes`, `nextCursor`) plus short text summary | Structured output is easy for the AI to read and use. A short text summary is still helpful for humans. |
| Reliability | Low | Higher | The good tool is predictable: clear name, clear rules, clear result. That makes wrong calls less likely. |

## Why the good `list_notes` tool is better

### 1. Clear tool names help the AI choose correctly
The AI sees many tool names. A name like `list_notes` says the action clearly: list notes. A vague name like `do_stuff` gives no clue, so the AI might choose the wrong tool or pass the wrong arguments.

### 2. Precise input schemas prevent invalid inputs
The real `list_notes` tool uses Zod to check inputs before the tool runs. `limit` must be a whole number from 1 to 50, and `cursor` must be a valid string when provided. This prevents bad requests like a negative limit or random fields. The bad example accepts almost anything, which makes mistakes easier.

### 3. Descriptions explain when a tool should be used
The real tool description says to use it when the user wants to browse existing notes, and it explains that it returns IDs/previews and that `get_note` should be used for full content. That gives the AI context. The bad example has no description, so the AI has less guidance.

### 4. Good structure makes the tool easier to call correctly
The real tool returns both:
- `structuredContent` (data the AI can understand and reuse, like note IDs and `nextCursor`)
- `content` (a short human-readable summary)

It also uses correct annotations (`readOnlyHint: true` for a read action). Together, this makes the tool more reliable and easier for Claude/ChatGPT to use safely and correctly.
