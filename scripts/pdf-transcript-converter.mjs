// Converts a text-based PDF transcript into the same JSON shape as
// convertCsvToTranscript (see transcript-converter.mjs).
//
// The work is split in two so the parsing can be tested without a browser:
//   1. readPdfTextItems(pdfjs, data)    -> positioned text, page by page (uses pdf.js)
//   2. convertPdfTextToTranscript(pages) -> transcript JSON (pure function)
//
// Expected layout: a header with "Student Name:", "Student ID:" and
// "Institution:", then one table per term introduced by "Term: Fall 2024",
// with a column header row containing Subject, Course, Level, Title, Grade,
// and Credit Hours. A "Courses in Progress" heading marks in-progress terms.

const SAME_LINE_TOLERANCE = 2; // points; items this close vertically share a line
const MERGE_GAP = 2.5; // points; items closer than this horizontally are one cell
const TERM = /^(?:Term:\s*)?((?:Spring|Summer|Fall)\s+\d{4})\b/i;
const SUBJECT = /^[A-Z]{2,5}$/;
const COURSE_NUMBER = /^\d{3}[A-Z]?$/;
const CREDITS = /^\d+(?:\.\d+)?$/;
const NOT_A_TITLE = /^(?:term|cumulative|overall|transfer)\s+totals\b|\bGPA\b/i;

/**
 * Reads every text item from a PDF with pdf.js.
 * @param pdfjs the pdfjs-dist module (browser or Node build)
 * @param data the PDF bytes
 * @returns pages of { str, x, y, width }, with y measured from the bottom of the page
 */
export async function readPdfTextItems(pdfjs, data) {
  const document = await pdfjs.getDocument({ data, isEvalSupported: false, verbosity: 0 }).promise;
  try {
    const pages = [];
    for (let number = 1; number <= document.numPages; number += 1) {
      const page = await document.getPage(number);
      const { items } = await page.getTextContent();
      pages.push(
        items
          .filter((item) => typeof item.str === "string" && item.str.trim() !== "")
          .map((item) => ({ str: item.str, x: item.transform[4], y: item.transform[5], width: item.width })),
      );
    }
    return pages;
  } finally {
    await document.destroy();
  }
}

/** Groups a page's items into lines (top to bottom), each a list of cells (left to right). */
function toLines(items) {
  const sorted = [...items].sort((a, b) => b.y - a.y || a.x - b.x);
  const lines = [];
  for (const item of sorted) {
    const line = lines.at(-1);
    if (line && Math.abs(line.y - item.y) <= SAME_LINE_TOLERANCE) line.items.push(item);
    else lines.push({ y: item.y, items: [item] });
  }
  return lines.map(({ y, items: lineItems }) => {
    const cells = [];
    for (const item of lineItems.sort((a, b) => a.x - b.x)) {
      const previous = cells.at(-1);
      const gap = previous ? item.x - (previous.x + previous.width) : Infinity;
      if (previous && gap < MERGE_GAP) {
        previous.text += (gap > 0.5 ? " " : "") + item.str;
        previous.width = item.x + item.width - previous.x;
      } else {
        cells.push({ text: item.str, x: item.x, width: item.width });
      }
    }
    for (const cell of cells) cell.text = cell.text.replace(/\s+/g, " ").trim();
    return { y, cells: cells.filter((cell) => cell.text) };
  });
}

const LABELS = ["Student Name", "Name", "Student ID", "ID", "Institution", "Transcript Type", "Date", "Date Issued", "Birth Date", "Major", "Program", "College", "Degree"];
const NEXT_LABEL = `(?=\\s{2,}|\\s+(?:${LABELS.join("|")})\\s*:|$)`;

/** Finds the value after a label such as "Student ID:" in a line's text, stopping at the next known label. */
function labeled(text, label) {
  const match = new RegExp(`(?:^|\\s)${label}\\s*:\\s*(.+?)${NEXT_LABEL}`, "i").exec(text);
  return match ? match[1].trim() : null;
}

function splitName(fullName) {
  if (fullName.includes(",")) {
    const [last, first] = fullName.split(",", 2).map((part) => part.trim());
    return { firstName: first, lastName: last };
  }
  const parts = fullName.split(/\s+/);
  return { firstName: parts[0], lastName: parts.slice(1).join(" ") };
}

/** Recognizes the table header row and records where each column starts. */
function readColumns(cells) {
  const columns = {};
  for (const cell of cells) {
    const label = cell.text.toLowerCase();
    if (label === "subject" || label === "subj") columns.subject = cell.x;
    else if (label === "course" || label === "crse" || label === "number") columns.courseNumber = cell.x;
    else if (label === "level") columns.level = cell.x;
    else if (label === "title" || label === "course title") columns.title = cell.x;
    else if (label === "grade") columns.grade = cell.x;
    else if (/credit|hours|^hrs$|^units$/.test(label)) columns.credits = cell.x;
  }
  const required = ["subject", "courseNumber", "title", "grade", "credits"];
  return required.every((key) => key in columns) ? columns : null;
}

/** Puts each cell in the column whose header starts closest to its left. */
function byColumn(cells, columns) {
  const starts = Object.entries(columns).sort((a, b) => a[1] - b[1]);
  const row = {};
  for (const cell of cells) {
    let column = null;
    for (const [key, x] of starts) if (cell.x >= x - 4) column = key;
    if (!column) return null; // something left of the table: not a row
    row[column] = row[column] ? `${row[column]} ${cell.text}` : cell.text;
  }
  return row;
}

/**
 * Converts positioned PDF text into transcript JSON.
 * @param pages output of readPdfTextItems
 */
export function convertPdfTextToTranscript(pages) {
  if (!pages.some((items) => items.length > 0)) {
    throw new Error("This PDF has no selectable text. It may be a scanned image; please upload a text-based PDF or a CSV transcript.");
  }

  let student = null;
  let institution = null;
  let term = null;
  let inProgressSection = false;
  const courses = [];

  for (const items of pages) {
    let columns = null;
    let lastCourse = null; // the row a wrapped title line would continue

    for (const { cells } of toLines(items)) {
      const text = cells.map((cell) => cell.text).join("   ");
      const first = cells[0]?.text ?? "";

      // Header fields (repeated on every page; the first page wins)
      const name = labeled(text, "Student Name");
      const id = labeled(text, "Student ID");
      if (name && !student) student = { ...splitName(name), studentId: "" };
      if (id && student && !student.studentId) student.studentId = id;
      const school = labeled(text, "Institution");
      if (school && !institution) institution = school;
      if (name || id || school) { lastCourse = null; continue; }

      // Section headings
      if (/^courses in progress\b/i.test(text)) { inProgressSection = true; columns = null; lastCourse = null; continue; }
      if (/^(?:completed courses|transcript totals|institution credit)\b/i.test(text)) { inProgressSection = false; columns = null; lastCourse = null; continue; }
      if (/^(?:grade key|transfer credit)\b/i.test(text)) { columns = null; lastCourse = null; continue; }

      const termMatch = TERM.exec(first);
      if (termMatch && cells.length === 1) {
        const [season, year] = termMatch[1].split(/\s+/);
        term = `${season[0].toUpperCase()}${season.slice(1).toLowerCase()} ${year}`;
        lastCourse = null;
        continue;
      }

      const header = readColumns(cells);
      if (header) { columns = header; lastCourse = null; continue; }
      if (!columns || !term) continue;

      const row = byColumn(cells, columns);
      if (!row) { lastCourse = null; continue; }

      const isCourse = SUBJECT.test(row.subject ?? "") && COURSE_NUMBER.test(row.courseNumber ?? "") && CREDITS.test(row.credits ?? "") && row.title;
      if (isCourse) {
        const grade = row.grade?.trim() || null;
        const inProgress = inProgressSection || grade === "***" || grade === "IP";
        lastCourse = {
          term,
          subject: row.subject,
          courseNumber: row.courseNumber,
          title: row.title,
          level: row.level ?? "",
          credits: Number(row.credits),
          grade: inProgress ? null : grade,
          status: inProgress ? "in_progress" : "completed",
        };
        courses.push(lastCourse);
        continue;
      }

      // A line with only title text right under a course is the rest of a long title.
      const onlyTitle = Object.keys(row).length === 1 && row.title;
      if (lastCourse && onlyTitle && !NOT_A_TITLE.test(row.title)) {
        lastCourse.title = `${lastCourse.title} ${row.title}`;
        continue;
      }
      lastCourse = null;
    }
  }

  if (!student?.firstName || !student.studentId) {
    throw new Error("Could not find the student name and ID in this PDF. Please check that it is an unofficial transcript.");
  }
  if (!institution) throw new Error("Could not find the institution in this PDF.");
  if (courses.length === 0) throw new Error("No courses were found in this PDF. Please check that it is an unofficial transcript.");

  return { schemaVersion: "1.0", student, institution, courses };
}

/** Reads and converts a PDF transcript in one step. */
export async function convertPdfToTranscript(pdfjs, data) {
  return convertPdfTextToTranscript(await readPdfTextItems(pdfjs, data));
}
