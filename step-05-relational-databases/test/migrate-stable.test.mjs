import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { expect, test } from "vitest";
import {
  ALLOWED_BRANCH,
  checkEndpoint,
  checkExistingObjects,
  checkIdentity,
  confirmationCode,
  endpointOf,
  expectedIdentityFromUrl,
  loadStableConnection,
  maskedEndpoint,
  requireArgs,
  requireConfirmation,
  requireStableBranch,
} from "../scripts/migrate-stable.mjs";

const STABLE_URL = "postgresql://stable_user:not-a-real-secret@ep-stable123.c-5.ap-southeast-1.aws.neon.tech/stable_db?sslmode=require";
const DEV_URL = "postgresql://dev_user:not-a-real-secret@ep-dev123.c-5.ap-southeast-1.aws.neon.tech/dev_db?sslmode=require";

test("only the stable branch name is accepted", () => {
  expect(ALLOWED_BRANCH).toBe("step-05");
  expect(() => requireStableBranch(["--branch", "step-05"])).not.toThrow();
  expect(() => requireStableBranch(["--branch", "step-05-dev"])).toThrow(/only accepts/);
  expect(() => requireStableBranch([])).toThrow(/only accepts/);
  expect(() => requireStableBranch(["--branch", "production"])).toThrow(/only accepts/);
});

test("endpoint confirmation is required", () => {
  expect(() => requireArgs(["--branch", "step-05"])).toThrow(/expect-endpoint/);
  expect(() => requireArgs(["--branch", "step-05", "--expect-endpoint", ""])).toThrow(/expect-endpoint/);
  const opts = requireArgs([
    "--branch",
    "step-05",
    "--expect-endpoint",
    "EP-STABLE123",
    "--check",
  ]);
  expect(opts.expectEndpoint).toBe("ep-stable123");
  expect(opts.isApply).toBe(false);
});

test("stable connection comes only from .dev.vars.stable", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "step05-stable-"));
  try {
    expect(() => loadStableConnection(root)).toThrow(/Missing .dev.vars.stable/);
    fs.writeFileSync(
      path.join(root, ".dev.vars.stable"),
      `DATABASE_URL_STABLE=${STABLE_URL}\n`,
    );
    expect(loadStableConnection(root)).toBe(STABLE_URL);
    const parsed = expectedIdentityFromUrl(STABLE_URL);
    expect(parsed.database).toBe("stable_db");
    expect(parsed.user).toBe("stable_user");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("endpoint prefix and identity are checked, never just trusted", () => {
  const host = endpointOf(STABLE_URL);
  expect(maskedEndpoint(host)).toBe("ep-****.c-5.ap-southeast-1.aws.neon.tech");
  expect(() => checkEndpoint(host, "ep-stable123")).not.toThrow();
  expect(() => checkEndpoint(host, "ep-dev123")).toThrow(/does not match/);

  const expected = expectedIdentityFromUrl(STABLE_URL);
  expect(() =>
    checkIdentity({ database: "stable_db", role: "stable_user" }, expected),
  ).not.toThrow();
  expect(() =>
    checkIdentity({ database: "dev_db", role: "stable_user" }, expected),
  ).toThrow(/identity does not match/);
});

test("confirmation codes use the full endpoint and differ by branch", () => {
  const stableCode = confirmationCode(endpointOf(STABLE_URL), "stable_db", "stable_user");
  const devCode = confirmationCode(endpointOf(DEV_URL), "dev_db", "dev_user");
  expect(stableCode).toHaveLength(12);
  expect(stableCode).not.toBe(devCode);
  expect(() => requireConfirmation(stableCode, stableCode)).not.toThrow();
  expect(() => requireConfirmation(undefined, stableCode)).toThrow(/--confirm/);
  expect(() => requireConfirmation("wrong-code", stableCode)).toThrow(/--confirm/);
});

test("unexpected existing tables or history stop the runner", () => {
  const empty = {
    final: Object.fromEntries(
      ["customers", "categories", "products", "orders", "order_items"].map((n) => [n, false]),
    ),
    staging: Object.fromEntries(
      ["flat_sales", "flat_sales_1nf", "orders_2nf", "products_2nf", "order_items_2nf"].map(
        (n) => [n, false],
      ),
    ),
    history: [],
  };
  expect(() => checkExistingObjects(empty)).not.toThrow();

  expect(() =>
    checkExistingObjects({ ...empty, final: { ...empty.final, customers: true } }),
  ).toThrow(/customers already exists/);
  expect(() =>
    checkExistingObjects({ ...empty, staging: { ...empty.staging, flat_sales: true } }),
  ).toThrow(/flat_sales already exists/);
  expect(() => checkExistingObjects({ ...empty, history: ["0001_flat_sales.sql"] })).toThrow(
    /migration_history already contains/,
  );
});
