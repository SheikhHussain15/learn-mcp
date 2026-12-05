import { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";

/**
 * INTENTIONAL BAD EXAMPLE — DO NOT USE IN THE REAL SERVER.
 *
 * This file is only for learning. It shows a badly designed version of the real
 * `list_notes` tool. It is NOT imported or registered by src/index.ts.
 *
 * Design mistakes shown on purpose:
 * 1. Vague tool name (`do_stuff`) does not tell the AI what the tool does.
 * 2. Missing description means the AI gets little guidance about when to use it.
 * 3. Loose input schema accepts almost anything, so bad input can slip through.
 * 4. No useful output schema/structure for the AI to rely on.
 * 5. The result is unclear, so the AI and user can get confused.
 */
export function registerBadToolExample(server: McpServer): void {
  // BAD: "do_stuff" is vague. Is it listing notes, deleting notes, or something else?
  server.registerTool(
    "do_stuff",
    {
      title: "Do stuff",
      // BAD: description is missing on purpose.
      // The AI should be told when to use a tool, but this example leaves it out.

      // BAD: loose schema. It accepts any object and does not validate useful fields.
      // A good schema would require a small integer limit and an optional cursor string.
      inputSchema: z.object({}).passthrough(),

      // BAD: no outputSchema. The AI cannot rely on a clear structured result shape.
      annotations: {
        // BAD: this is misleading for a read/list action.
        readOnlyHint: false,
      },
    },
    async (args) => {
      // BAD: because input is loose, we receive unclear values and guess what they mean.
      const maybeLimit = (args as { limit?: unknown }).limit;
      const maybeCursor = (args as { cursor?: unknown }).cursor;

      // BAD: unclear output. It does not return real note data or a useful next step.
      return {
        content: [
          {
            type: "text",
            text: `Did stuff. limit=${String(maybeLimit)} cursor=${String(maybeCursor)}`,
          },
        ],
      };
    },
  );
}
