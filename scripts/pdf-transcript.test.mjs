// Run with: node --test scripts/pdf-transcript.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import { convertPdfTextToTranscript, convertPdfToTranscript, fixSplitWords } from "./pdf-transcript-converter.mjs";

const fixtures = resolve(dirname(fileURLToPath(import.meta.url)), "../tests/fixtures");
const pdf = (name) => new Uint8Array(readFileSync(resolve(fixtures, name)));
const json = (name) => JSON.parse(readFileSync(resolve(fixtures, name), "utf8"));
const order = (t) => ({ ...t, courses: [...t.courses].sort((a, b) => `${a.term}|${a.subject}|${a.courseNumber}|${a.grade}`.localeCompare(`${b.term}|${b.subject}|${b.courseNumber}|${b.grade}`)) });

test("sample transcript 1 converts to the expected JSON", async () => {
  const transcript = await convertPdfToTranscript(pdfjs, pdf("sample-transcript.pdf"));
  assert.deepEqual(order(transcript), order(json("sample-transcript.expected.json")));
});

test("sample transcript 2 (summer terms, W/CR/NC, retake, wrapped title, page split) converts in PDF order", async () => {
  const transcript = await convertPdfToTranscript(pdfjs, pdf("sample-transcript-2.pdf"));
  assert.deepEqual(transcript, json("sample-transcript-2.expected.json"));
});

// Small hand-built pages for edge cases. Items are { str, x, y, width }.
const item = (str, x, y) => ({ str, x, y, width: str.length * 4.5 });
const columns = (y) => [item("Subject", 54, y), item("Course", 108, y), item("Level", 155, y), item("Title", 194, y), item("Grade", 414, y), item("Credit Hours", 454, y)];
const course = (y, subject, number, title, grade, credits) => [item(subject, 54, y), item(number, 108, y), item("UG", 155, y), item(title, 194, y), ...(grade ? [item(grade, 414, y)] : []), item(credits, 454, y)];
const header = (y = 720) => [item("Student Name: Doe, Jane Marie Student ID: 12345678", 54, y), item("Institution: Test College", 54, y - 13)];

test("header in one text run with a 'Last, First' name", () => {
  const t = convertPdfTextToTranscript([[...header(), item("Term: Fall 2025", 54, 680), ...columns(667), ...course(654, "ICS", "111", "Intro", "A", "4.000")]]);
  assert.deepEqual(t.student, { firstName: "Jane Marie", lastName: "Doe", studentId: "12345678" });
  assert.equal(t.institution, "Test College");
});

test("a wrapped title is joined, but a totals line is not", () => {
  const t = convertPdfTextToTranscript([[
    ...header(), item("Term: Spring 2026", 54, 680), ...columns(667),
    ...course(654, "ICS", "491", "Special Topics: Human-Computer", "A-", "3.000"),
    item("Interaction and Accessible Design", 194, 642),
    item("Term Totals: GPA Hours 3.000 Earned 3.000 GPA 3.700", 194, 629),
  ]]);
  assert.equal(t.courses.length, 1);
  assert.equal(t.courses[0].title, "Special Topics: Human-Computer Interaction and Accessible Design");
});

test("*** grades and the in-progress section both mean in progress; a blank grade elsewhere is null", () => {
  const t = convertPdfTextToTranscript([[
    ...header(), item("Term: Fall 2026", 54, 680), ...columns(667),
    ...course(654, "ICS", "311", "Algorithms", "***", "4.000"),
    ...course(641, "ICS", "314", "Software Engineering I", null, "3.000"),
    item("Courses in Progress", 54, 610), item("Term: Spring 2027", 54, 595), ...columns(582),
    ...course(569, "ICS", "414", "Software Engineering II", null, "3.000"),
  ]]);
  assert.deepEqual(t.courses.map((c) => [c.courseNumber, c.grade, c.status]), [
    ["311", null, "in_progress"],
    ["314", null, "completed"],
    ["414", null, "in_progress"],
  ]);
});

test("explains scanned PDFs and PDFs without courses", () => {
  assert.throws(() => convertPdfTextToTranscript([[], []]), /no selectable text/);
  assert.throws(() => convertPdfTextToTranscript([[...header(), item("Hello", 54, 600)]]), /No courses were found/);
  assert.throws(() => convertPdfTextToTranscript([[item("Term: Fall 2025", 54, 680), ...columns(667), ...course(654, "ICS", "111", "Intro", "A", "4.000")]]), /student name and ID/);
});

test("STAR Combination Transcript by Semester: every campus, accepted transfer equivalents, no duplicate in-progress courses", async () => {
  const transcript = await convertPdfToTranscript(pdfjs, pdf("star-combination-transcript.pdf"));
  assert.deepEqual(transcript, json("star-combination-transcript.expected.json"));
  assert.deepEqual(transcript.student, { firstName: "Jane K.", lastName: "Sample", studentId: "0000-0000" });
  assert.ok(transcript.courses.some((c) => c.subject === "PHYS" && c.courseNumber === "151"), "Honolulu CC courses are included");
  assert.ok(!transcript.courses.some((c) => c.courseNumber === "ELEC" || c.subject === "COLL"), "electives and courses not accepted are skipped");
  assert.equal(transcript.courses.filter((c) => c.courseNumber === "311").length, 1, "the In-Progress Report is not counted twice");
});

test("spaces STAR's fonts add inside words are removed, real spaces are kept", () => {
  assert.equal(fixSplitWords("Softw are Engineering I"), "Software Engineering I");
  assert.equal(fixSplitWords("Unof f icial Transcript of y our work"), "Unofficial Transcript of your work");
  assert.equal(fixSplitWords("Survey of Psychology"), "Survey of Psychology");
  assert.equal(fixSplitWords("Society and Law in History"), "Society and Law in History");
  assert.equal(fixSplitWords("Program Structure"), "Program Structure");
});

test("a PDF whose text is scrambled (saved with a PDF printer) gets a re-save message", () => {
  const scrambled = "?7=>68K=<L HX -9_9=q= GLK<6R 3HRU=79<=H7 1h: 9} \\~?[3_ @9DA".split(" ").map((str, index) => item(str, 40 + index * 30, 700));
  assert.throws(() => convertPdfTextToTranscript([scrambled]), /Save as PDF/);
});

test("STAR's by-Department report asks for the by-Semester one", () => {
  assert.throws(
    () => convertPdfTextToTranscript([[item("Name: Jane Sample", 30, 714), item("Banner ID: 0000-0000", 497, 738), item("Combination Report by Department Manoa", 200, 600), item("Fall 2024 Term Course Title Grade", 30, 580)]]),
    /Combination Transcript by Semester/,
  );
});
