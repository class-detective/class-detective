import assert from 'node:assert/strict';
import { test, after } from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const out = mkdtempSync(join(tmpdir(), 'planner-target-'));
after(() => rmSync(out, { recursive: true, force: true }));
execFileSync(process.execPath, [fileURLToPath(import.meta.resolve('typescript/bin/tsc')), '--strict', '--skipLibCheck', '--target', 'ES2022', '--module', 'commonjs', '--outDir', out, join(root, 'lib/plannerNavigation.ts')]);
const { parsePlannerTarget, plannerCourseHref } = (await import(pathToFileURL(join(out, 'plannerNavigation.js')).href)).default;
test('planner links preserve the regular semester and normalize the course code', () => {
  assert.deepEqual(parsePlannerTarget('202730', 'ICS-3140'), { term: 'Spring', year: 2027, course: 'ICS 314' });
  assert.deepEqual(parsePlannerTarget('202710'), { term: 'Fall', year: 2026 });
  assert.deepEqual(parsePlannerTarget('202840', 'MATH 241'), { term: 'Summer', year: 2028, course: 'MATH 241' });
  assert.equal(plannerCourseHref('ICS 314', '202730', 'MAN'), '/planner?termCode=202730&course=ICS+314');
});
test('unsupported campus, extension term and invalid query inputs are not turned into course links', () => {
  for (const value of [undefined, ['202730'], '202733', 'bad', '000030']) assert.equal(parsePlannerTarget(value), null);
  assert.equal(plannerCourseHref('ICS 314', '202730', 'HIL'), null);
  assert.equal(plannerCourseHref('ICS 314', '202733', 'MAN'), null);
  assert.equal(plannerCourseHref('<script>', '202730', 'MAN'), null);
  assert.deepEqual(parsePlannerTarget('202730', ['ICS 314']), { term: 'Spring', year: 2027 });
});
