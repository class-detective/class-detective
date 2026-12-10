import assert from 'node:assert/strict';
import { test, after } from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const out = mkdtempSync(join(tmpdir(), 'class-detective-housekeeping-'));
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
after(() => rmSync(out, { recursive: true, force: true }));
execFileSync(process.execPath, [fileURLToPath(import.meta.resolve('typescript/bin/tsc')), '--strict', '--skipLibCheck', '--target', 'ES2022', '--module', 'commonjs', '--outDir', out, ...['lib/profileValidation.ts', 'lib/courseFriendMatching.ts'].map((file) => join(root, file))], { stdio: 'inherit' });
const { validateProfileUpdate } = (await import(pathToFileURL(join(out, 'lib/profileValidation.js')).href)).default;
const { matchingPlannedSection, friendSharingFlags } = (await import(pathToFileURL(join(out, 'lib/courseFriendMatching.js')).href)).default;

test('profile update normalizes names and permits the existing major list', () => {
  assert.deepEqual(validateProfileUpdate({ fullName: '  New   Name ', major: 'Mathematics' }), { data: { fullName: 'New Name', major: 'Mathematics' } });
});
test('profile update rejects bad names, bad majors and unexpected account fields', () => {
  for (const value of [null, [], { fullName: 'x', major: 'Mathematics' }, { fullName: 'x'.repeat(101), major: 'Mathematics' }, { fullName: 'Name', major: 'Unknown' }, { fullName: 'Name', major: 'Mathematics', friendCode: '123456' }, { fullName: 'Name', major: 'Mathematics', userId: 'other' }]) assert.ok('error' in validateProfileUpdate(value));
});
const scheduled = { status: 'scheduled', termCode: '202730', section: '003', code: 'ICS 3110', crn: '1' };
const provisional = { status: 'provisional', termCode: '202830', referenceTermCode: '202730', code: 'ICS 311', section: null };
const plans = [{ term: 'Spring', year: 2027, courses: [scheduled] }, { term: 'Spring', year: 2028, courses: [provisional] }];
test('course friend matches normalized course code and actual semester, not reference term', () => {
  assert.deepEqual(matchingPlannedSection(plans, '202730', 'ICS', '311'), { provisional: false, section: '003' });
  assert.deepEqual(matchingPlannedSection(plans, '202830', 'ICS', '311'), { provisional: true, section: null });
  assert.equal(matchingPlannedSection(plans, '202730', 'ICS', '211'), null);
  assert.equal(matchingPlannedSection(plans, '202710', 'ICS', '311'), null);
  assert.equal(matchingPlannedSection([plans[1]], '202730', 'ICS', '311'), null);
  assert.equal(matchingPlannedSection([{ ...plans[0], year: 2028 }], '202830', 'ICS', '311'), null);
});
test('eligibility sharing requires both actual participants', () => {
  assert.equal(friendSharingFlags('me', 'friend', [{ ownerId: 'me' }, { ownerId: 'friend' }]), true);
  for (const shares of [[], [{ ownerId: 'me' }], [{ ownerId: 'friend' }], [{ ownerId: 'me' }, { ownerId: 'stranger' }]]) assert.equal(friendSharingFlags('me', 'friend', shares), false);
});
