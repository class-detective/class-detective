import { parsePrerequisites } from "./lib/prerequisiteParser";
import { checkEligibility } from "./lib/eligibilityChecker";

const bot101L = parsePrerequisites({
  subject: "BOT",
  courseNumber: "101L",
  description: "Prerequisites: 101 (or concurrent)",
});


console.log("\n=== BOT 101L Parser Test ===");
console.dir(bot101L, { depth: null });

const botTranscript = [
  {
    subject: "BOT",
    courseNumber: "101",
    grade: "C",
    status: "completed",
  },
];

console.log(
  "Eligibility:",
  bot101L ? checkEligibility(bot101L, botTranscript) : "Parser returned null"
);