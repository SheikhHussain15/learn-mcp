https://learn-mcp-step-02.hr7730774.workers.dev/mcp

# Step 02 Notes

## What I built
- Replaced the Step 01 demo tools with a notes toolset: `list_notes`, `get_note`, `create_note`, and `delete_note`.
- Stored notes in Cloudflare Workers KV (`NOTES` binding) instead of Worker memory.
- Added Zod input/output schemas, structured content + short text summaries, tool annotations, and clear `isError: true` messages for missing notes/invalid input.
- Added tests for create/list/get/delete, missing notes, invalid input, and 20 concurrent create requests.
- Deployed the Worker and confirmed the MCP endpoint works.

## Checks run
- `npm run typecheck` — passed
- `npm test` — passed (1 file, 8 tests)

## Deployed endpoint
- Worker URL: https://learn-mcp-step-02.hr7730774.workers.dev
- MCP endpoint: https://learn-mcp-step-02.hr7730774.workers.dev/mcp
- Version ID: af745088-aeab-468d-bc30-4eb0ea6da962

## Reflection (my own words)
What I learned: I learned that good MCP tool names, descriptions, schemas, and structured outputs help the AI pick and use the right tool.
What was hard and how I got past it: It was hard to understand why Worker memory is not safe for saved notes, but I got past it by using Cloudflare KV for persistent storage.
What I will learn next on my own: I will learn how to test tool selection more carefully in Claude and ChatGPT and improve tool descriptions when needed.
