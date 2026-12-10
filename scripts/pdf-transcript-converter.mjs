// Converts a text-based PDF transcript into the same JSON shape as
// convertCsvToTranscript (see transcript-converter.mjs).
//
// The work is split in two so the parsing can be tested without a browser:
//   1. readPdfTextItems(pdfjs, data)    -> positioned text, page by page (uses pdf.js)
//   2. convertPdfTextToTranscript(pages) -> transcript JSON (pure function)
//
// Two layouts are understood:
//  - STAR's "Combination Transcript by Semester" (University of Hawai'i), saved
//    with the browser's "Save as PDF". See convertStarCombination below.
//  - A generic transcript: a header with "Student Name:", "Student ID:" and
//    "Institution:", then one table per term introduced by "Term: Fall 2024",
//    with a column header row containing Subject, Course, Level, Title, Grade,
//    and Credit Hours. A "Courses in Progress" heading marks in-progress terms.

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
  // pdf.js 6.2.108 or newer is required: older versions could run JavaScript
  // hidden in a crafted PDF (CVE-2026-16633). Only text is read here; nothing
  // in the PDF is rendered or run.
  const loadingTask = pdfjs.getDocument({ data, verbosity: 0 });
  const document = await loadingTask.promise;
  try {
    const pages = [];
    for (let number = 1; number <= document.numPages; number += 1) {
      const page = await document.getPage(number);
      const { items } = await page.getTextContent();
      const splitWords = findSplitWords(pdfjs.OPS, await page.getOperatorList());
      pages.push(
        items
          .filter((item) => typeof item.str === "string" && item.str.trim() !== "")
          .map((item) => ({ str: fixSplitWords(item.str, splitWords), x: item.transform[4], y: item.transform[5], width: item.width })),
      );
    }
    return pages;
  } finally {
    await loadingTask.destroy();
  }
}

// Some PDFs (STAR's, for one) place each letter separately, and their fonts
// leave a small gap after letters like f, m, v, w and y. pdf.js turns gaps of
// about a tenth of the font size into spaces, so "Software" comes out as
// "Softw are". A real space is a space character, so a small gap inside a run
// of letters is never a real word break. Gaps are fractions of the font size.
const SPLIT_GAP_MIN = 0.08;
const SPLIT_GAP_MAX = 0.35; // wider gaps separate words or columns

/**
 * Finds the words on a page that pdf.js may show with stray spaces, using the
 * letter positions in the page's operator list. Returns each word's pieces,
 * for example ["Softw", "are"].
 */
export function findSplitWords(OPS, { fnArray, argsArray }) {
  const words = new Map();
  let fontSize = 1;
  let charSpacing = 0;
  let wordSpacing = 0;
  let lineStart = 0; // x of the current text line, in text space
  let lineY = 0;
  let x = 0;
  let word = null; // { parts, end, y }

  const finish = () => {
    if (word && word.parts.length > 1 && word.parts.every((part) => /[A-Za-z]/.test(part))) {
      words.set(word.parts.join("|"), word.parts);
    }
    word = null;
  };

  const show = (glyphs) => {
    for (const glyph of glyphs) {
      if (typeof glyph === "number") { x -= (glyph / 1000) * fontSize; continue; }
      if (!glyph) continue;
      const text = glyph.unicode ?? "";
      const advance = ((glyph.width ?? 0) / 1000) * fontSize + charSpacing + (glyph.isSpace ? wordSpacing : 0);
      if (glyph.isSpace || text.trim() === "") {
        finish();
      } else {
        const gap = word ? (x - word.end) / fontSize : 0;
        if (!word || word.y !== lineY || Math.abs(gap) > SPLIT_GAP_MAX) {
          finish();
          word = { parts: [text], end: 0, y: lineY };
        } else if (gap > SPLIT_GAP_MIN) {
          word.parts.push(text);
        } else {
          word.parts[word.parts.length - 1] += text;
        }
        word.end = x + advance;
      }
      x += advance;
    }
  };

  for (let index = 0; index < fnArray.length; index += 1) {
    const args = argsArray[index];
    switch (fnArray[index]) {
      case OPS.beginText:
      case OPS.endText:
      case OPS.setTextMatrix:
        finish();
        lineStart = 0;
        lineY = 0;
        x = 0;
        break;
      case OPS.setFont:
        fontSize = Math.abs(args[1]) || 1;
        break;
      case OPS.setCharSpacing:
        charSpacing = args[0];
        break;
      case OPS.setWordSpacing:
        wordSpacing = args[0];
        break;
      case OPS.moveText: // Td: relative to the start of the current line
      case OPS.setLeadingMoveText:
        lineStart += args[0];
        lineY += args[1];
        x = lineStart;
        break;
      case OPS.nextLine:
        finish();
        lineY -= 1;
        x = lineStart;
        break;
      case OPS.showText:
      case OPS.showSpacedText:
        show(args[0]);
        break;
      case OPS.nextLineShowText:
      case OPS.nextLineSetSpacingShowText:
        finish();
        lineY -= 1;
        x = lineStart;
        show(args.at(-1));
        break;
      default:
        break;
    }
  }
  finish();
  return [...words.values()];
}

const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Removes the stray spaces pdf.js put inside the given split words
 * ("Softw are" becomes "Software"). Real word breaks are left alone.
 */
export function fixSplitWords(text, splitWords = []) {
  let fixed = text;
  for (const parts of splitWords) {
    const pattern = new RegExp(`(?<![A-Za-z])${parts.map(escapeRegExp).join(" ?")}(?![A-Za-z])`, "g");
    fixed = fixed.replace(pattern, parts.join(""));
  }
  return fixed;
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

/** Puts each cell in the column whose header starts closest to its left (within `slack` points). */
function byColumn(cells, columns, slack = 4) {
  const starts = Object.entries(columns).sort((a, b) => a[1] - b[1]);
  const row = {};
  for (const cell of cells) {
    let column = null;
    for (const [key, x] of starts) if (cell.x >= x - slack) column = key;
    if (!column) return null; // something left of the table: not a row
    row[column] = row[column] ? `${row[column]} ${cell.text}` : cell.text;
  }
  return row;
}

// ---------------------------------------------------------------------------
// STAR "Combination Transcript by Semester"
//
// Header: "Name:", "Banner ID:", "Institution:". Then one "Campus Report by
// Semester for <campus>" table per campus attended, with columns Campus,
// Subject, No, Title, Lvl, Credits, Grade, Notes, Focus/Attributes,
// Actions/Comments; terms are heading lines ("Fall 2023 ...") above their rows.
// Then a "Transfer Report by Semester" table pairing each transfer course with
// its UH equivalent (long equivalent titles wrap onto the lines just above and
// below the row). An "In-Progress Report" at the end repeats current courses
// and is skipped.

const STAR_TERM = /^(?:Spring|Summer|Fall|Winter)\s+\d{4}(?:\/\d{4})?$/;
const STAR_CAMPUS = /^[A-Z]{3}$/;
const STAR_SLACK = 6; // STAR right-aligns numbers, so they can start a few points left of their header
const squash = (text) => text.replace(/\s+/g, "");

/** True when the PDF is a STAR combination report (either sort order). */
function isStarCombination(lines) {
  return lines.some(({ cells }) => /^(?:CampusReportbySemesterfor|TransferReportbySemesterfor|CombinationReportbyDepartment)/i.test(squash(cells.map((cell) => cell.text).join(""))));
}

/** Value of a header label such as "Banner ID:", which STAR puts in its own cell or at the start of the value's cell. */
function starLabel(cells, label) {
  for (const [index, cell] of cells.entries()) {
    const text = squash(cell.text).toLowerCase();
    if (text === `${label}:`) return cells[index + 1]?.text.trim() || null;
    if (text.startsWith(`${label}:`)) return cell.text.slice(cell.text.indexOf(":") + 1).trim() || null;
  }
  return null;
}

const CAMPUS_COLUMNS = { campus: "campus", subject: "subject", no: "courseNumber", title: "title", lvl: "level", credits: "credits", grade: "grade", notes: "notes", "focus/attributes": "focus", "actions/comments": "comments" };
const TRANSFER_COLUMNS = { school: "school", subject: "subject", no: "courseNumber", title: "title", cr: "credits", gr: "grade", campus: "campus", "focus/attributes": "focus", "action*": "action" };

/** Reads a STAR table header row: the campus course table or the transfer table. */
function readStarColumns(cells) {
  const names = cells.map((cell) => squash(cell.text).toLowerCase());
  if (names[0] === "campus" && ["subject", "no", "title", "credits", "grade"].every((name) => names.includes(name))) {
    const columns = {};
    names.forEach((name, index) => { if (CAMPUS_COLUMNS[name]) columns[CAMPUS_COLUMNS[name]] = cells[index].x; });
    return { kind: "campus", columns };
  }
  if (names[0] === "school" && names.includes("campus") && names.includes("action*")) {
    const columns = {};
    let equivalent = false; // columns after "Campus" describe the UH equivalent
    names.forEach((name, index) => {
      const key = TRANSFER_COLUMNS[name];
      if (!key) return;
      if (key === "campus") equivalent = true;
      const isEquivalent = equivalent && ["subject", "courseNumber", "title", "credits"].includes(key);
      columns[isEquivalent ? `eq${key[0].toUpperCase()}${key.slice(1)}` : key] = cells[index].x;
    });
    columns.school = 0; // school names start left of their centered header
    return { kind: "transfer", columns };
  }
  return null;
}

/** STAR prints "First Middle M. Last"; the last word is the last name. */
function splitStarName(fullName) {
  if (fullName.includes(",")) return splitName(fullName);
  const parts = fullName.split(/\s+/);
  return parts.length === 1 ? { firstName: parts[0], lastName: "" } : { firstName: parts.slice(0, -1).join(" "), lastName: parts.at(-1) };
}

function convertStarCombination(pageLines) {
  let name = null;
  let studentId = null;
  let institution = null;
  let section = null; // "campus" | "transfer" | null (skip)
  let table = null;
  let term = null;
  const courses = [];

  for (const allLines of pageLines) {
    const lines = allLines;
    for (const [index, { y, cells }] of lines.entries()) {
      const flat = squash(cells.map((cell) => cell.text).join(""));

      name ??= starLabel(cells, "name");
      studentId ??= starLabel(cells, "bannerid");
      institution ??= starLabel(cells, "institution");

      if (/^CombinationReportbyDepartment/i.test(flat)) {
        throw new Error("This is STAR's Combination Transcript by Department. Please upload the Combination Transcript by Semester instead.");
      }
      if (/^CampusReportbySemesterfor/i.test(flat)) { section = "campus"; table = null; continue; }
      if (/^TransferReportbySemesterfor/i.test(flat)) { section = "transfer"; table = null; continue; }
      if (/In-ProgressReport$|^In-ProgressCourses|^SummaryofTransferWork|^\.?:?EndofRecord/i.test(flat)) {
        if (/In-Progress/i.test(flat)) section = null;
        table = null;
        continue;
      }
      if (!section) continue;

      const header = readStarColumns(cells);
      if (header) { table = header.kind === section ? header : null; continue; }
      if (!table) continue;

      if (STAR_TERM.test(cells[0]?.text ?? "")) {
        term = cells[0].text.replace(/\s+/g, " ");
        continue;
      }
      if (!term) continue;

      const row = byColumn(cells, table.columns, STAR_SLACK);
      if (!row) continue;

      if (table.kind === "campus") {
        if (!STAR_CAMPUS.test(row.campus ?? "") || !SUBJECT.test(row.subject ?? "") || !COURSE_NUMBER.test(row.courseNumber ?? "") || !CREDITS.test(row.credits ?? "")) continue;
        const grade = row.grade?.trim() || null;
        const inProgress = grade === "***";
        courses.push({
          term,
          subject: row.subject,
          courseNumber: row.courseNumber,
          title: row.title ?? "",
          level: row.level ?? "",
          credits: Number(row.credits),
          grade: inProgress ? null : grade,
          status: inProgress ? "in_progress" : "completed",
        });
        continue;
      }

      // Transfer: keep courses accepted (Action Y) with a numbered UH equivalent;
      // electives ("ELEC") and courses not accepted don't count toward prerequisites.
      if (!row.school || row.action !== "Y") continue;
      if (!SUBJECT.test(row.eqSubject ?? "") || !COURSE_NUMBER.test(row.eqCourseNumber ?? "") || !CREDITS.test(row.eqCredits ?? "")) continue;
      let title = row.eqTitle ?? "";
      if (!title) {
        const isTitleOnly = (line) => line && Math.abs(line.y - y) <= 6 && Object.keys(byColumn(line.cells, table.columns, STAR_SLACK) ?? {}).join() === "eqTitle";
        title = [lines[index - 1], lines[index + 1]].filter(isTitleOnly).map((line) => line.cells.map((cell) => cell.text).join(" ")).join(" ");
      }
      courses.push({
        term,
        subject: row.eqSubject,
        courseNumber: row.eqCourseNumber,
        title: title || row.title || "",
        level: "Transfer",
        credits: Number(row.eqCredits),
        grade: row.grade?.trim() || null,
        status: "completed",
      });
    }
  }

  if (!name || !studentId) {
    throw new Error("Could not find the student name and Banner ID in this STAR transcript.");
  }
  if (courses.length === 0) throw new Error("No courses were found in this STAR transcript.");

  return {
    schemaVersion: "1.0",
    student: { ...splitStarName(name), studentId },
    institution: institution ? `University of Hawai'i (${institution})` : "University of Hawai'i",
    courses,
  };
}

// Words any real transcript contains. PDFs made with a PDF printer (for example
// "Adobe PDF") can store letters as drawings, so their text comes out scrambled.
const COMMON_WORDS = /\b(?:student|name|id|institution|college|university|transcript|term|fall|spring|summer|course|subject|title|grade|credits?|the|of|and)\b/gi;

/**
 * Converts positioned PDF text into transcript JSON.
 * @param pages output of readPdfTextItems
 */
export function convertPdfTextToTranscript(pages) {
  if (!pages.some((items) => items.length > 0)) {
    throw new Error("This PDF has no selectable text. It may be a scanned image; please upload a text-based PDF or a CSV transcript.");
  }
  const allText = pages.flat().map((item) => item.str).join(" ");
  if ((allText.match(COMMON_WORDS) ?? []).length < 3) {
    throw new Error('The text in this PDF can\'t be read. It was probably saved with a PDF printer such as "Adobe PDF" or "Microsoft Print to PDF". Open your transcript in STAR, press Ctrl+P (Cmd+P on a Mac), choose "Save as PDF" as the destination, and upload that file.');
  }

  const pageLines = pages.map(toLines);
  if (isStarCombination(pageLines.flat())) return convertStarCombination(pageLines);

  let student = null;
  let institution = null;
  let term = null;
  let inProgressSection = false;
  const courses = [];

  for (const lines of pageLines) {
    let columns = null;
    let lastCourse = null; // the row a wrapped title line would continue

    for (const { cells } of lines) {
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
