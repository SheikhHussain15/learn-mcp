# Step 09: Generative UI with MCP Apps — Implementation Plan

## Goal

Build three fixed React widgets for the Step 08 sales server. The model should choose the right widget for the user's request:

- **OrdersTable** — show orders in a table.
- **SalesChart** — show sales information in a chart.
- **OrderForm** — let the user enter a new order.

The widgets must work through standard MCP Apps APIs and be usable in both Claude and ChatGPT.

## Phase 1 — Prepare the Step 09 project

1. Create the folder `step-09-generative-ui-mcp-apps/`.
2. Copy the Step 08 project into it, following the **Copying a step** instructions in `AGENTS.md`.
3. Do not copy `README.md`, `NOTES.md`, `node_modules`, `.wrangler`, `dist`, or `.dev.vars`.
4. Keep Step 09 self-contained. Do not import code from another step folder.
5. Rename the Cloudflare Worker to `learn-mcp-step-09`.
6. Create a separate Neon branch named `step-09`, based on the previous step's branch.
7. Keep the earlier steps working. Do not change their code.
8. Before making changes, list what will be copied, renamed, created, and what tasks must be done manually.

## Phase 2 — Plan the MCP Apps design

1. Read and follow the installed `build-mcp-app` skill.
2. Use React for the widgets.
3. Use only standard APIs from `@modelcontextprotocol/ext-apps`.
4. Plan how each tool will connect to its UI resource using a `ui://` resource.
5. Plan how tool results reach the widget and how the widget can call tools through the host.
6. Use sandboxed UI resources.
7. Do not use Claude-specific or ChatGPT-specific APIs or behavior.
8. Do not use a separate frontend framework such as AG-UI, CopilotKit, or A2UI.
9. Keep the widgets fixed. Do not build open/model-written HTML or the Step 19 approved-parts dashboard system.

## Phase 3 — Set up the React widget build

1. Add the React widget build setup to the Step 09 project.
2. Bundle each widget into a self-contained asset that can be served as a `ui://` resource.
3. Register the UI resources with the MCP server.
4. Add a `build:widgets` script that builds the widgets.
5. Make sure the widget build runs before deployment.
6. Keep the bundles and tool payloads small.
7. Follow the skill guidance for host theming, accessibility, and sandbox limits.

## Phase 4 — Build the OrdersTable widget

1. Create the `OrdersTable` React widget.
2. Link it to the existing `list_orders` tool.
3. Pass the tool result to the widget.
4. Display the signed-in company's orders in a clear table.
5. Make sure the widget handles empty results and errors.
6. Do not accept a company ID or user ID from the widget as a way to choose whose data to show.

## Phase 5 — Build the SalesChart and OrderForm widgets

1. Create the `SalesChart` React widget.
2. Link it to the existing `get_sales_summary` tool.
3. Display the returned sales summary as a chart.
4. Create the `OrderForm` React widget.
5. Make the form call the existing `create_order` tool through the MCP Apps host communication flow.
6. Show useful success and error states in the widget.
7. Keep authentication, authorization, validation, and tenant checks on the server.

## Phase 6 — Help the model choose the right widget

1. Improve tool and widget descriptions so the model can understand when to choose each one.
2. Make the model choose `OrdersTable` for requests to view or list orders.
3. Make the model choose `SalesChart` for requests to view sales information.
4. Make the model choose `OrderForm` for requests to create or enter an order.
5. Prepare example prompts that should produce each of the three widgets.
6. Do not add a dashboard that combines widgets; that belongs to Step 19.

## Phase 7 — Deploy and test in both clients

1. Run the local checks before deployment.
2. Deploy the Step 09 Worker to the learner's own Cloudflare account.
3. Confirm the deployed `/mcp` endpoint works.
4. Test in Claude web or Claude Desktop.
5. Test with the ChatGPT custom MCP server.
6. Check that all three widgets render correctly.
7. Check that host theming is respected.
8. Check that widget-to-host tool calls work, especially `OrderForm` calling `create_order`.
9. Check loading, empty, and error states.
10. Confirm that widgets only show the signed-in company's data.
11. Confirm that every tool called by a widget checks the caller's company on the server.
12. Note any differences between Claude and ChatGPT.

## Phase 8 — Final checks and submission

1. Run the project's type checks, widget build, and tests.
2. Confirm the `dev`, `test`, `deploy`, and `build:widgets` scripts are present.
3. Confirm there are no secrets in the project.
4. Keep `.dev.vars` local and provide `.dev.vars.example` with placeholders.
5. Add a `NOTES.md` inside the Step 09 folder. Put the live `/mcp` URL at the top.
6. End `NOTES.md` with the three required reflection lines:
   - What did I learn?
   - What was hard, and how did I solve it?
   - What will I learn next?
7. Save the Claude screenshot as `claude.png`.
8. Save the ChatGPT screenshot as `chatgpt.png`.
9. Check that the screenshots show the React widgets rendering in chat.
10. Review the changes yourself. Do not let OpenCode or Claude commit or push.
11. Commit and push the work using GitHub Desktop.
12. Create and push the tag `step-09-done`.
13. Submit through the bootcamp submission form. Do not open a pull request to the original bootcamp repository.

## Required deliverables

- All Step 09 code inside `step-09-generative-ui-mcp-apps/`.
- Three fixed React widgets: `OrdersTable`, `SalesChart`, and `OrderForm`.
- UI resources served using `ui://`.
- Tool-to-widget links for `list_orders`, `get_sales_summary`, and `create_order`.
- A `build:widgets` script.
- A deployed Cloudflare Worker named `learn-mcp-step-09` with a working `/mcp` endpoint.
- Tenant-safe behavior: widgets show only the signed-in company's data, and server-side tenant checks remain in place.
- `NOTES.md` with the live endpoint and required reflections.
- `claude.png` and `chatgpt.png`.
- Git tag `step-09-done`, pushed to the learner's fork.
- Bootcamp submission completed.

## Important limits

- Follow the official Step 09 instructions. Do not add unrelated features.
- Use React and standard `@modelcontextprotocol/ext-apps` APIs.
- Do not use client-specific APIs.
- Do not build open/model-written HTML.
- Do not build the approved-parts dashboard system from Step 19.
- Do not weaken authentication or tenant isolation.
- Do not edit bootcamp-owned `README.md`, `AGENTS.md`, or other protected files.
- Do not commit or push using OpenCode or Claude; use GitHub Desktop.

## Official references

- [Step 09 official instructions](https://github.com/panaversity/learn-mcp/tree/main/step-09-generative-ui-mcp-apps)
- [MCP Apps overview](https://modelcontextprotocol.io/extensions/apps/overview)
- [MCP Apps build guide](https://modelcontextprotocol.io/extensions/apps/build)
- [MCP Apps client support matrix](https://modelcontextprotocol.io/extensions/client-matrix)
- [MCP Apps extension SDK](https://github.com/modelcontextprotocol/ext-apps)
