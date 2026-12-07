
import {
  checkEligibility,
  type TranscriptCourse,
} from "./lib/eligibilityChecker";

import type { Prerequisite } from "./lib/prerequisiteParser";

const transcript: TranscriptCourse[] = [
  {
    subject: "ICS",
    courseNumber: "111",
    grade: "B",
    status: "completed",
  },
  {
    subject: "ICS",
    courseNumber: "311",
    grade: null,
    status: "in_progress",
  },
];

const tests: {
  name: string;
  prerequisite: Prerequisite;
  expected: string;
}[] = [
  {
    name: "All courses passed AND consent",
    prerequisite: {
      type: "AND",
      requirements: [
        { type: "COURSE", subject: "ICS", courseNumber: "111" },
        { type: "CONSENT" },
      ],
    },
    expected: "need_approval",
  },
  {
    name: "Missing required course AND consent",
    prerequisite: {
      type: "AND",
      requirements: [
        { type: "COURSE", subject: "ICS", courseNumber: "211" },
        { type: "CONSENT" },
      ],
    },
    expected: "not_eligible",
  },
  {
    name: "In-progress course OR consent",
    prerequisite: {
      type: "OR",
      requirements: [
        { type: "COURSE", subject: "ICS", courseNumber: "311" },
        { type: "CONSENT" },
      ],
    },
    expected: "pending",
  },
  {
    name: "Missing course OR consent",
    prerequisite: {
      type: "OR",
      requirements: [
        { type: "COURSE", subject: "ICS", courseNumber: "211" },
        { type: "CONSENT" },
      ],
    },
    expected: "need_approval",
  },
  {
    name: "Missing course AND manual review",
    prerequisite: {
      type: "AND",
      requirements: [
        { type: "COURSE", subject: "ICS", courseNumber: "211" },
        { type: "REVIEW", description: "Department approval" },
      ],
    },
    expected: "not_eligible",
  },
  {
    name: "Passed course OR manual review",
    prerequisite: {
      type: "OR",
      requirements: [
        { type: "COURSE", subject: "ICS", courseNumber: "111" },
        { type: "REVIEW", description: "Department approval" },
      ],
    },
    expected: "eligible",
  },
];

let passed = 0;

for (const test of tests) {
  const result = checkEligibility(test.prerequisite, transcript);
  const success = result.status === test.expected;

  if (success) passed++;

  console.log(
    `${success ? "PASS" : "FAIL"}: ${test.name}`
  );

  console.log("Expected:", test.expected);
  console.log("Received:", result.status);
  console.log("Reasons:", result.reasons);
  console.log("--------------------------------");
}

console.log(`\n${passed}/${tests.length} tests passed.`);
