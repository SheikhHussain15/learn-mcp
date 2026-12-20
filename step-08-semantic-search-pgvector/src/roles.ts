// Better Auth gives the company creator the "owner" role. Owners and admins
// are privileged; a plain member is not. One definition keeps every admin tool
// in step with the same rule.
const ADMIN_ROLES = new Set(["admin", "owner"]);

export function isAdmin(role: string): boolean {
  return ADMIN_ROLES.has(role);
}
