
import { parsePrerequisites } from "./lib/prerequisiteParser";

const testCourses = [
  {
    subject: "ICS",
    courseNumber: "141",
    description: "Pre: (MATH 215 or 241 or 251A)",
  },
  {
    subject: "ICS",
    courseNumber: "141",
    description: "Pre: (ICS 111 or 211 or 241)",
  },
  {
    subject: "ICS",
    courseNumber: "141",
    description: "Pre: 111 and (MATH 241 or 251A)",
  },
  {
    subject: "BIOL",
    courseNumber: "171",
    description:
      "Pre: CHEM (131 AND 151 AND 161 AND 171 or 181A) CONCURRENT and BIOL 171 CONCURRENT or consent",
  },
  {
    subject: "BIOL",
    courseNumber: "172",
    description:
      "Pre: CHEM (131 AND 151 AND 161 AND 171 or 181A) CONCURRENT or consent",
  },
  {
    subject: "BIOL",
    courseNumber: "275",
    description: "Pre: 171/171L and CHEM 272",
  },
  {
    subject: "ANSC",
    courseNumber: "491",
    description: "Pre: junior or SENIOR_STANDING",
  },
  {
    subject: "BIOL",
    courseNumber: "472L",
    description: "Pre: 275/275L and CONSENT",
  },
];

let passed = 0;
let failed = 0;

for (const course of testCourses) {
  console.log("\n======================================");
  console.log(`${course.subject} ${course.courseNumber}`);
  console.log("======================================");

  const result = parsePrerequisites(course);

  if (!result) {
    console.error("FAILED: No prerequisite tree returned.");
    failed++;
    continue;
  }

  console.log(JSON.stringify(result, null, 2));

  if (result.type === "REVIEW") {
    console.warn("WARNING: Entire prerequisite expression needs review.");
  }

  passed++;
}

console.log("\n======================================");
console.log("TEST SUMMARY");
console.log("======================================");
console.log(`Returned a result: ${passed}`);
console.log(`No result: ${failed}`);
