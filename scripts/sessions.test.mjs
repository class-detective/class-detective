import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { test } from "node:test";
import { compileFunction } from "node:vm";
import ts from "typescript";

const source = readFileSync(new URL("../lib/sessions.ts", import.meta.url), "utf8");
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
});
const evaluate = compileFunction(outputText, ["require", "exports"]);
const require = createRequire(import.meta.url);
const token = "a".repeat(43);
const tokenHash = createHash("sha256").update(token).digest("hex");
const user = { id: "student-id", email: "student@example.test" };
const session = (overrides = {}) => ({ id: "session-id", expiresAt: new Date(Date.now() + 60_000), user, ...overrides });

function setup(row, overrides = {}) {
  const reads = [];
  const deletes = [];
  let current = row;
  const prisma = {
    session: {
      async findUnique(query) {
        reads.push(query);
        return current;
      },
      async deleteMany(query) {
        deletes.push(query);
        const count = current ? 1 : 0;
        current = null;
        return { count };
      },
      ...overrides,
    },
  };
  const exports = {};
  evaluate((id) => id === "@/lib/prisma" ? { getPrismaClient: () => prisma } : require(id), exports);
  return { ...exports, reads, deletes };
}

test("missing and malformed session tokens are rejected without database reads", async () => {
  const { verifySessionToken, reads, deletes } = setup(session());
  for (const value of [null, "", "short", "!".repeat(43), "a".repeat(44)]) {
    assert.equal(await verifySessionToken(value), null);
  }
  assert.deepEqual(reads, []);
  assert.deepEqual(deletes, []);
});

test("unknown session tokens return null", async () => {
  const { verifySessionToken, reads, deletes } = setup(null);
  assert.equal(await verifySessionToken(token), null);
  assert.deepEqual(reads[0].where, { tokenHash });
  assert.deepEqual(deletes, []);
});

test("valid sessions retain the existing user and expiry response", async () => {
  const row = session();
  const { verifySessionToken, deletes } = setup(row);
  assert.deepEqual(await verifySessionToken(token), {
    userId: user.id, email: user.email, expiresAt: Math.floor(row.expiresAt.getTime() / 1000),
  });
  assert.deepEqual(deletes, []);
});

test("sessions with a missing associated user are rejected and removed", async () => {
  const { verifySessionToken, deletes } = setup(session({ user: null }));
  assert.equal(await verifySessionToken(token), null);
  assert.deepEqual(deletes, [{ where: { id: "session-id" } }]);
});

test("expired sessions are rejected and removed", async () => {
  const { verifySessionToken, deletes } = setup(session({ expiresAt: new Date(Date.now() - 1_000) }));
  assert.equal(await verifySessionToken(token), null);
  assert.deepEqual(deletes, [{ where: { id: "session-id" } }]);
});

test("concurrent invalid-session cleanup tolerates a session already removed", async () => {
  for (const row of [session({ user: null }), session({ expiresAt: new Date(0) })]) {
    const { verifySessionToken, deletes } = setup(row);
    assert.deepEqual(await Promise.all(Array.from({ length: 4 }, () => verifySessionToken(token))), [null, null, null, null]);
    assert.equal(deletes.length, 4);
    assert.ok(deletes.every(query => query.where.id === row.id));
  }
});

test("database failures remain errors rather than being mistaken for invalid sessions", async () => {
  const error = new Error("Database unavailable");
  const readFailure = setup(null, { async findUnique() { throw error; } });
  await assert.rejects(readFailure.verifySessionToken(token), (failure) => failure === error);
  const deleteFailure = setup(session({ user: null }), { async deleteMany() { throw error; } });
  await assert.rejects(deleteFailure.verifySessionToken(token), (failure) => failure === error);
});
