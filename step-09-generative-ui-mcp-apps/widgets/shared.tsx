import { useState } from "react";
import { useApp, useHostStyleVariables } from "@modelcontextprotocol/ext-apps/react";

/**
 * The shape we read from the host's tool result. `structuredContent` is the
 * primary source; plain text is a fallback for hosts that only send that.
 */
type ToolResultLike = {
  structuredContent?: unknown;
  content?: Array<{ type: string; text?: string }>;
  isError?: boolean;
};

export type Payload = Record<string, unknown>;

/** One App per widget, with host styling applied and the latest tool result kept in state. */
export function useWidget(name: string) {
  const [payload, setPayload] = useState<Payload | null>(null);
  const [error, setError] = useState<string | null>(null);

  const { app, isConnected, error: connectionError } = useApp({
    appInfo: { name, version: "1.0.0" },
    capabilities: {},
    onAppCreated: (instance) => {
      // Handlers must be set before connect(), which useApp does for us.
      instance.ontoolresult = (result) => {
        const toolResult = result as unknown as ToolResultLike;
        if (toolResult.isError) {
          setError("The tool could not load this data. Check the chat reply for details.");
          setPayload(null);
          return;
        }
        const structured = toolResult.structuredContent;
        if (structured && typeof structured === "object" && !Array.isArray(structured)) {
          setPayload(structured as Payload);
          setError(null);
          return;
        }
        const text = toolResult.content?.find((item) => item.type === "text")?.text;
        if (text) {
          try {
            const parsed: unknown = JSON.parse(text);
            if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
              setPayload(parsed as Payload);
              setError(null);
              return;
            }
          } catch {
            // Plain text is still useful as a message below.
          }
          setError(text);
          setPayload(null);
          return;
        }
        setError("No data was returned.");
        setPayload(null);
      };
    },
  });

  useHostStyleVariables(app, app?.getHostContext());

  return {
    app,
    isConnected,
    payload,
    error: error ?? (connectionError ? connectionError.message : null),
  };
}

/** Safe display of a value the model or database supplied (never as HTML). */
export function asText(value: unknown): string {
  if (value === null || value === undefined) return "";
  return String(value);
}
