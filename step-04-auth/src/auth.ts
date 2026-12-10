import { betterAuth } from "better-auth";
import { buildAuthOptions, type AuthEnv } from "./auth-config";

export type { AuthEnv } from "./auth-config";
export { ORG_CLAIM, SCOPES, resourceFor } from "./auth-config";

// Bindings are request-scoped on Workers. A fresh auth instance per request
// keeps D1 and secrets tied to that request instead of module-level memory.
export function getAuth(env: AuthEnv) {
  return betterAuth(buildAuthOptions(env));
}
