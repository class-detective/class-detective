import assert from "node:assert/strict";
import { test } from "node:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

// With Cache Components, `next build` tries to prerender GET Route Handlers.
// Reading `request.url` stops that by throwing an internal interruption. If the
// read happens inside a try block, the catch logs it as a real error
// (NEXT_PRERENDER_INTERRUPTED in the build output, issue #111). Handlers that
// read the query string must call `await connection()` before their first try.

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const apiDir = join(root, "app", "api");

function routeFiles(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return routeFiles(path);
    return name === "route.ts" ? [path] : [];
  });
}

function getHandlerBody(source) {
  const start = source.search(/export\s+async\s+function\s+GET\s*\(/);
  if (start < 0) return null;
  const open = source.indexOf("{", source.indexOf(")", start));
  let depth = 0;
  for (let index = open; index < source.length; index += 1) {
    if (source[index] === "{") depth += 1;
    if (source[index] === "}") depth -= 1;
    if (depth === 0) return source.slice(open + 1, index);
  }
  return source.slice(open + 1);
}

const staticRoutes = routeFiles(apiDir).filter((file) => !relative(apiDir, file).includes("["));

test("the courses and subjects routes are covered by this check", () => {
  const names = staticRoutes.map((file) => relative(apiDir, file).replaceAll("\\", "/"));
  assert.ok(names.includes("courses/route.ts"));
  assert.ok(names.includes("subjects/route.ts"));
});

for (const file of staticRoutes) {
  const name = relative(root, file).replaceAll("\\", "/");
  const body = getHandlerBody(readFileSync(file, "utf8"));
  if (!body || !/request\.url/.test(body)) continue;

  test(`${name} stops prerendering before its try block`, () => {
    const connectionAt = body.indexOf("await connection()");
    const tryAt = body.search(/\btry\s*\{/);
    const urlAt = body.indexOf("request.url");
    assert.ok(connectionAt >= 0, "GET should call await connection()");
    if (tryAt >= 0) {
      assert.ok(connectionAt < tryAt, "await connection() should come before the try block");
      assert.ok(urlAt < tryAt, "request.url should be read before the try block");
    }
    assert.ok(connectionAt < urlAt, "await connection() should come before reading request.url");
  });
}
