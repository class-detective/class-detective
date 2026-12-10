import assert from "node:assert/strict";
import { test } from "node:test";
import { createRequire } from "node:module";

// Transcript uploads are read with pdf.js. Versions before 6.2.108 could run
// JavaScript hidden in a crafted PDF (CVE-2026-16633, GHSA-hq66-cqwq-w95j).
const require = createRequire(import.meta.url);
const minimum = [6, 2, 108];

test("pdf.js is a version with the CVE-2026-16633 fix", () => {
  const { version } = require("pdfjs-dist/package.json");
  const parts = version.split(/[.-]/).slice(0, 3).map(Number);
  const atLeast = parts[0] !== minimum[0] ? parts[0] > minimum[0]
    : parts[1] !== minimum[1] ? parts[1] > minimum[1]
    : parts[2] >= minimum[2];
  assert.ok(atLeast, `pdfjs-dist ${version} is older than ${minimum.join(".")}`);
});
