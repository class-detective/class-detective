import assert from "node:assert/strict";
import { test } from "node:test";
import { convertCsvToTranscript } from "./transcript-converter.mjs";

const header = "First Name,Last Name,StudentID,Institution,Semester,Course Subject,Course Number,Course Title,Course Level,Course Credits,Course Grade";
const row = (overrides = {}) => {
  const fields = { first: "Jane", last: "Sample", id: "0000", institution: "Test College", term: "Fall 2026", subject: "ICS", number: "211", title: "Programming", level: "UG", credits: "4", grade: "B", ...overrides };
  return Object.values(fields).map(value => `"${String(value).replaceAll('"', '""')}"`).join(",");
};
const csv = (...rows) => [header, ...rows].join("\r\n");

test("CSV accepts a BOM, quoted commas and escaped quotes", () => {
  const result = convertCsvToTranscript("\uFEFF" + csv(row({ title: 'Programming, "Algorithms"' })));
  assert.equal(result.courses[0].title, 'Programming, "Algorithms"');
  assert.equal(result.courses[0].credits, 4);
});

test("CSV retains repeated courses and distinguishes in-progress grades", () => {
  const result = convertCsvToTranscript(csv(row({ grade: "F" }), row({ term: "Spring 2027", grade: "***" })));
  assert.deepEqual(result.courses.map(c => [c.term, c.grade, c.status]), [["Fall 2026", "F", "completed"], ["Spring 2027", null, "in_progress"]]);
});

test("CSV rejects records from multiple students or institutions", () => {
  assert.throws(() => convertCsvToTranscript(csv(row(), row({ id: "0001" }))), /different student or institution/);
  assert.throws(() => convertCsvToTranscript(csv(row(), row({ institution: "Other College" }))), /different student or institution/);
});

test("CSV rejects invalid credits and accepts zero-credit courses", () => {
  for (const credits of ["", "-1", "NaN", "Infinity"]) {
    assert.throws(() => convertCsvToTranscript(csv(row({ credits }))), /invalid course credits/);
  }
  assert.equal(convertCsvToTranscript(csv(row({ credits: "0" }))).courses[0].credits, 0);
});

test("CSV rejects missing or duplicate columns", () => {
  assert.throws(() => convertCsvToTranscript(csv(row()).replace("Course Grade", "Grade")), /missing required columns/);
  assert.throws(() => convertCsvToTranscript(csv(row()).replace("Course Grade", "Course Credits")), /duplicate column header/);
});

test("CSV rejects empty input, malformed rows and unterminated quotes", () => {
  assert.throws(() => convertCsvToTranscript(header), /at least one course row/);
  assert.throws(() => convertCsvToTranscript(csv('"unfinished')), /unterminated quoted field/);
  assert.throws(() => convertCsvToTranscript(csv("Jane,Sample")), /fields; expected/);
});
