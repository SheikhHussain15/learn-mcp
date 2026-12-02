# Step 01 — Notes

## What this is

A minimal stateless remote MCP server on Cloudflare Workers for the Step 01 hello-world example.

## Prerequisites

- Node.js and npm installed.
- Cloudflare/Wrangler login: `npx wrangler whoami`.

## Install dependencies

```bash
npm install
```

## Run locally

```bash
npm run dev
```

Local MCP endpoint:

```text
http://localhost:8787/mcp
```

## Test

```bash
npm test
```

Sends 20 concurrent `greet` tool calls to the local MCP server and checks that each response contains only its own greeting.

## Typecheck

```bash
npm run typecheck
```

## Deploy

```bash
npm run deploy
```

## Live deployed MCP URL

```text
https://learn-mcp-step-01.hr7730774.workers.dev/mcp
```

## Notes

- Tools: `greet` and `get_time`.
- The MCP endpoint is the `/mcp` path.
- The stateless design uses a fresh MCP server per request and keeps the handler at module level.
