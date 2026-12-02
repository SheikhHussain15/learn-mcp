import { McpServer } from "@modelcontextprotocol/server";
import { createMcpHandler } from "agents/mcp/server";
import { z } from "zod";

// Zod describes the shape of each tool's input. The MCP SDK uses these schemas
// to reject bad arguments before our tool callback runs.
const greetInputSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Please provide a name.")
    .max(100, "Please keep the name under 100 characters.")
    .describe("The name of the person to greet."),
});

const greetOutputSchema = z.object({
  greeting: z.string(),
});

function isIanaTimeZone(value: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

const getTimeInputSchema = z.object({
  timezone: z
    .string()
    .trim()
    .min(1, "Please provide an IANA timezone, or leave this out to use UTC.")
    .refine(isIanaTimeZone, {
      message:
        "Use a valid IANA timezone, such as UTC, Asia/Karachi, Asia/Tokyo or America/New_York.",
    })
    .describe(
      "Optional IANA timezone such as Asia/Karachi, Asia/Tokyo or America/New_York. Defaults to UTC.",
    )
    .optional(),
});

const getTimeOutputSchema = z.object({
  timezone: z.string(),
  time: z.string(),
});

// This factory is called for every request. It returns a brand-new MCP server,
// so nothing one caller does can leak into another caller's request.
function createServer(): McpServer {
  const server = new McpServer({
    name: "learn-mcp-step-01",
    version: "1.0.0",
  });

  server.registerTool(
    "greet",
    {
      title: "Greet",
      description: "Return a friendly greeting for the given person's name.",
      inputSchema: greetInputSchema,
      outputSchema: greetOutputSchema,
      annotations: { readOnlyHint: true },
    },
    ({ name }) => {
      const greeting = `Hello, ${name}! Nice to meet you.`;
      return {
        content: [{ type: "text", text: greeting }],
        structuredContent: { greeting },
      };
    },
  );

  server.registerTool(
    "get_time",
    {
      title: "Get time",
      description:
        "Return the current date and time in an optional IANA timezone. Omit timezone to use UTC.",
      inputSchema: getTimeInputSchema,
      outputSchema: getTimeOutputSchema,
      annotations: { readOnlyHint: true },
    },
    ({ timezone }) => {
      const zone = timezone ?? "UTC";
      const time = new Intl.DateTimeFormat("en-GB", {
        timeZone: zone,
        dateStyle: "full",
        timeStyle: "long",
      }).format(new Date());

      return {
        content: [{ type: "text", text: `Current time in ${zone}: ${time}` }],
        structuredContent: { timezone: zone, time },
      };
    },
  );

  return server;
}

// One handler is created when the Worker starts. It calls createServer() each
// time a request arrives, which is how the stateless MCP transport works.
const handler = createMcpHandler(createServer);

export default {
  fetch(request, env, ctx) {
    return handler(request, env, ctx);
  },
} satisfies ExportedHandler;
