import assert from "node:assert/strict";
import { test, after } from "node:test";
import { mkdtempSync, rmSync, existsSync, copyFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, dirname } from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

const out = mkdtempSync(join(tmpdir(), "class-detective-eligibility-"));
const base = resolve(dirname(fileURLToPath(import.meta.url)), "../lib");
try {
  execFileSync(process.execPath, [fileURLToPath(import.meta.resolve("typescript/bin/tsc")), "--strict", "--skipLibCheck", "--target", "ES2022", "--module", "commonjs", "--typeRoots", dirname(dirname(fileURLToPath(import.meta.resolve("@types/node/package.json")))), "--outDir", out, ...["eligibilityChecker.ts", "prerequisiteParser.ts", "eligibilityService.ts", "eligibilityHistory.ts", "courseInfo.ts"].map(file => join(base, file))], { stdio: "inherit" });
  const generatedParser = join(base, "generatedPrerequisiteParser.js");
  if (existsSync(generatedParser)) copyFileSync(generatedParser, join(out, "generatedPrerequisiteParser.js"));
} catch (error) {
  rmSync(out, { recursive: true, force: true });
  throw error;
}
after(() => rmSync(out, { recursive: true, force: true }));
const load = async file => (await import(pathToFileURL(join(out, file)).href)).default;
const { evaluateCourseEligibility, evaluatePlannedCourseEligibility, unavailableHistory } = await load("eligibilityService.js");
const { getEligibilityHistory } = await load("eligibilityHistory.js");
const { splitDescription } = await load("courseInfo.js");
const { parsePrerequisites } = await load("prerequisiteParser.js");
const record = (courseNumber, grade = "B", status = "completed", subject = "ICS") => ({ subject, courseNumber, grade, status });
const history = (...courses) => ({ source: "account", courses });
const evaluate = (description, academicHistory, courseNumber = "311") => evaluateCourseEligibility({ subject: "ICS", courseNumber, description }, academicHistory);

test("missing history is not the same as an empty transcript", () => {
  assert.equal(evaluate("Pre: 211.", unavailableHistory).status, "unchecked");
  assert.equal(evaluate("Pre: 211.", history()).status, "ineligible");
});
test("completed courses take precedence over prerequisites", () => {
  assert.equal(evaluate("Pre: 211.", history(record("311"))).status, "completed");
  assert.notEqual(evaluate("Pre: 211.", history(record("311", "F"))).status, "completed");
});
test("AND requirements use the existing checker", () => {
  assert.equal(evaluate("Pre: 211 and 241.", history(record("211"), record("241"))).status, "eligible");
  assert.equal(evaluate("Pre: 211 and 241.", history(record("211"))).status, "ineligible");
});
test("OR alternatives use the existing checker", () => {
  assert.equal(evaluate("Pre: 211 or 241.", history(record("241"))).status, "eligible");
  assert.equal(evaluate("Pre: 211 or 241.", history()).status, "ineligible");
});
test("in-progress courses are projected rather than confirmed", () => {
  assert.equal(evaluate("Pre: 211.", history(record("211", null, "in_progress"))).status, "projected");
});
test("unsuccessful attempts do not satisfy prerequisites", () => {
  assert.equal(evaluate("Pre: 211.", history(record("211", "D"))).status, "ineligible");
});
test("consent is approval required", () => {
  assert.equal(evaluate("Pre: consent.", history()).status, "approval_required");
});
test("standing and major restrictions are evaluated without a Pre marker", () => {
  assert.equal(evaluate("Junior standing required.", history()).status, "review_required");
  assert.equal(evaluate("Computer Science majors only.", history()).status, "review_required");
});
test("missing descriptions require review", () => {
  assert.equal(evaluate(undefined, history()).status, "review_required");
});
test("no listed prerequisites and known empty history can be eligible", () => {
  assert.equal(evaluate("Introduction to computing.", history()).status, "eligible");
});
test("plural prerequisite labels are parsed", () => {
  assert.equal(evaluate("Prerequisites: 211.", history()).status, "ineligible");
});
test("planner and course pages use equivalent results", () => {
  const h = history(record("211"));
  assert.deepEqual(evaluatePlannedCourseEligibility({ code: "ICS 311", description: "Pre: 211 and 241." }, h), evaluate("Pre: 211 and 241.", h));
});
test("fictional history is development-only and isolated", async () => {
  const previous = process.env.NODE_ENV;
  try {
    process.env.NODE_ENV = "production";
    assert.deepEqual(await getEligibilityHistory("student"), unavailableHistory);
    process.env.NODE_ENV = "development";
    assert.deepEqual(await getEligibilityHistory(""), unavailableHistory);
    const first = await getEligibilityHistory("student");
    assert.equal(first.source, "preview");
    first.courses.length = 0;
    assert.ok((await getEligibilityHistory("student")).courses.length > 0);
  } finally {
    if (previous === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previous;
  }
});

test("abbreviated math alternatives retain the department for every course", () => {
  const description = "Pre: MATH 215 or 241 or 251A.";
  for (const number of ["215", "241", "251A"]) {
    assert.equal(evaluate(description, history(record(number, "B", "completed", "MATH")), "141").status, "eligible");
    assert.equal(evaluate(description, history(record(number)), "141").status, "ineligible");
  }
});

test("nested AND and OR requirements require one course from each group", () => {
  const description = "Pre: (211 or ECE 205) and (241 or ECE 362).";
  assert.equal(evaluate(description, history(record("205", "B", "completed", "ECE"), record("241"))).status, "eligible");
  assert.equal(evaluate(description, history(record("205", "B", "completed", "ECE"))).status, "ineligible");
  assert.equal(evaluate(description, history(record("211"), record("362", "B", "completed", "ECE"))).status, "eligible");
});

test("mandatory consent without a prerequisite label never confirms eligibility", () => {
  assert.ok(["review_required", "approval_required"].includes(evaluate("Instructor consent required.", history()).status));
});

test("a missing standalone corequisite never confirms eligibility", () => {
  const result = evaluateCourseEligibility({ subject: "BOT", courseNumber: "201L", description: "Corequisite: 201." }, history());
  assert.ok(["review_required", "ineligible"].includes(result.status));
});

test("a specific B requirement is not satisfied by a C", () => {
  assert.ok(["review_required", "ineligible"].includes(evaluate("Pre: a grade of B in ICS 211.", history(record("211", "C"))).status));
});

test("recommended experience is not a mandatory prerequisite", () => {
  assert.equal(evaluate("Pre: Recommended: computer experience.", history()).status, "eligible");
});

test("consent is an alternative rather than a mandatory extra requirement", () => {
  assert.equal(evaluate("Pre: 211 or consent.", history(record("211"))).status, "eligible");
  assert.equal(evaluate("Pre: 211 or consent.", history()).status, "approval_required");
});

test("a successful retake satisfies a prerequisite after an unsuccessful attempt", () => {
  assert.equal(evaluate("Pre: 211.", history(record("211", "F"), record("211", "B"))).status, "eligible");
});

test("withdrawn and incomplete attempts do not confirm eligibility", () => {
  for (const grade of ["W", "I", "NC", "F", null]) {
    assert.notEqual(evaluate("Pre: 211.", history(record("211", grade))).status, "eligible");
  }
});

test("permitted concurrent enrollment differs from an ordinary in-progress prerequisite", () => {
  const h = history(record("211", null, "in_progress"));
  assert.equal(evaluate("Pre: 211.", h).status, "projected");
  assert.equal(evaluate("Pre: 211 (or concurrent).", h).status, "eligible");
  assert.ok(["review_required", "ineligible"].includes(evaluate("Pre: 211 (or concurrent).", history()).status));
});

test("unknown placement requirements do not silently become eligible", () => {
  assert.equal(evaluate("Pre: 211 and placement test.", history(record("211"))).status, "review_required");
});


test("corequisite explanations preserve explicit departments", () => {
  const result = evaluate("Pre: ICS 211. Corequisite: PHYS 170L.", history(record("211")));
  assert.equal(result.status, "review_required");
  assert.ok(result.messages.some(message => message.includes("same semester: PHYS 170L")));
  assert.ok(result.messages.every(message => !message.includes("ICS PHYS")));
});

test("standalone abbreviated corequisite explanations use the course department", () => {
  const result = evaluateCourseEligibility({ subject: "BOT", courseNumber: "201L", description: "Corequisite: 201." }, history());
  assert.equal(result.status, "review_required");
  assert.ok(result.messages.some(message => message.includes("same semester: BOT 201")));
});

test("course summaries do not repeat labeled corequisites", () => {
  assert.deepEqual(splitDescription("An introduction. Pre: ICS 211. Corequisite: PHYS 170L. Additional information."), {
    summary: "An introduction. Additional information.", prerequisites: "ICS 211"
  });
  assert.deepEqual(splitDescription("Lab course. Corequisite: 201."), {
    summary: "Lab course.", prerequisites: null
  });
});

test("mandatory enrollment restrictions are recognized before and after Pre", () => {
  const h = history(record("211"));
  for (const restriction of ["Computer Science majors only", "Restricted to nursing majors", "Open only to graduate students", "Enrollment limited to classified doctoral students", "Restrictions: admission to the program", "Junior standing required", "Must be a declared ICS major"]) {
    for (const description of [`${restriction}. Pre: ICS 211.`, `Pre: ICS 211. ${restriction}.`, `Pre: none. ${restriction}.`]) {
      const result = evaluate(description, h);
      assert.equal(result.status, "review_required", description);
      assert.ok(result.messages.some(message => message.includes(restriction)), description);
    }
  }
});

test("no listed prerequisites do not override mandatory restrictions or explicit prerequisites", () => {
  assert.equal(evaluate("No prerequisites listed. Departmental approval required.", history()).status, "approval_required");
  assert.equal(evaluate("No prerequisites are listed. Computer Science majors only.", history()).status, "review_required");
  assert.equal(evaluate("Pre: No prerequisites listed. Restricted to nursing students.", history()).status, "review_required");
  assert.equal(evaluate("Pre: ICS 211. No prerequisites listed.", history()).status, "ineligible");
  assert.equal(evaluate("No prerequisites listed.", history()).status, "eligible");
  assert.equal(evaluate("Pre: none. Instructor consent is not required.", history()).status, "eligible");
  assert.equal(evaluate("Pre:", history()).status, "review_required");
});

test("mandatory approval never disappears after completing the course prerequisite", () => {
  const h = history(record("211"));
  for (const approval of ["Instructor’s consent required", "Departmental approval required", "Permission of the instructor", "Approval from the department", "Program director approval required"]) {
    for (const description of [`Pre: ICS 211. ${approval}.`, `${approval}. Pre: ICS 211.`, `Pre: ICS 211 and ${approval}.`]) {
      const result = evaluate(description, h);
      assert.equal(result.status, "approval_required", description);
      assert.ok(result.messages.some(message => message.toLowerCase().includes(approval.toLowerCase())), description);
    }
  }
  assert.equal(evaluate("Pre: ICS 211. Instructor consent required.", history()).status, "ineligible");
});

test("explicit course or approval alternatives remain valid", () => {
  for (const approval of ["departmental approval", "instructor consent", "permission of the instructor", "consent"]) {
    const description = `Pre: ICS 211 or ${approval}.`;
    assert.equal(evaluate(description, history(record("211"))).status, "eligible", description);
    assert.equal(evaluate(description, history()).status, "approval_required", description);
    assert.equal(evaluate(description, history(record("211", null, "in_progress"))).status, "projected", description);
  }
});

test("mandatory approval blocks projected eligibility as well as confirmed eligibility", () => {
  const h = history(record("211", null, "in_progress"));
  for (const description of ["Pre: ICS 211 and instructor consent.", "Pre: ICS 211. Departmental approval required.", "Pre: ICS 211 (or concurrent). Departmental approval required."]) {
    assert.equal(evaluate(description, h).status, "approval_required", description);
  }
});

test("independent restrictions apply to course alternatives, but ambiguous scope requires review", () => {
  const h = history(record("211"));
  for (const description of ["Pre: ICS 211 or 241. Computer Science majors only.", "Pre: ICS 211 or 241; Computer Science majors only.", "Pre: ICS 211 or 241, restricted to ICS majors."]) {
    assert.equal(evaluate(description, h).status, "review_required", description);
  }
  assert.equal(evaluate("Pre: ICS 211 or 241; departmental approval required.", h).status, "review_required");
  assert.equal(evaluate("Pre: ICS 211 or 241, instructor consent required.", h).status, "review_required");
  assert.equal(evaluate("Pre: (ICS 211 or 241); departmental approval required.", h).status, "approval_required");
  assert.equal(evaluate("Pre: ICS 211 or 241. Departmental approval required.", h).status, "approval_required");
  assert.equal(evaluate("Pre: ICS 211; or departmental approval.", h).status, "eligible");
});

test("multiword major requirements inside Pre are retained with course requirements", () => {
  const result = evaluate("Pre: ICS 211 and Computer Science majors only.", history(record("211")));
  assert.equal(result.status, "review_required");
  assert.ok(result.messages.some(message => message.includes("Computer Science majors only")));
  assert.equal(evaluate("Pre: ICS 211 and Computer Science majors only.", history()).status, "ineligible");
  assert.equal(evaluate("Pre: ICS 211 or Computer Science major.", history(record("211"))).status, "eligible");
});

test("ordinary descriptions and explicitly unrestricted courses are not flagged", () => {
  for (const description of ["Introduction to computer science for all majors.", "Open to all majors. Pre: none.", "No enrollment restrictions. Pre: none.", "Pre: Recommended: computer experience.", "Pre: none. Instructor consent optional.", "Pre: ICS 211. Restrictions: none."]) {
    assert.equal(evaluate(description, history(record("211"))).status, "eligible", description);
  }
});

test("ambiguous enrollment restrictions require verification rather than guessed eligibility", () => {
  for (const description of ["Pre: ICS 211. Open to majors or by instructor consent.", "Pre: ICS 211. Restrictions: cohort A.", "Pre: ICS 211. Instructor consent required unless exempt."]) {
    assert.equal(evaluate(description, history(record("211"))).status, "review_required", description);
  }
});

test("planned courses use the same restriction handling", () => {
  const description = "Pre: ICS 211. Restricted to Computer Science majors.";
  const h = history(record("211"));
  assert.deepEqual(evaluatePlannedCourseEligibility({ code: "ICS 311", description }, h), evaluate(description, h));
});

test("additional enrollment restriction phrasings are never silently satisfied", () => {
  const restrictions = ["Open to all majors except ICS majors", "Not open to all students", "Admission to the nursing program", "For majors in computer science", "A minimum of 60 credits", "Placement score of 80 or higher", "This course is restricted to graduate students", "Non-majors may enroll with permission"];
  for (const restriction of restrictions) {
    for (const description of [`${restriction}. Pre: ICS 211.`, `Pre: ICS 211. ${restriction}.`]) {
      assert.equal(evaluate(description, history(record("211"))).status, "review_required", description);
      assert.equal(evaluate(description, history(record("211", null, "in_progress"))).status, "review_required", description);
      assert.equal(evaluate(description, history()).status, "ineligible", description);
      assert.equal(evaluate(description, history(record("211", "D"))).status, "ineligible", description);
    }
  }
  for (const approval of ["Enrollment requires instructor authorization", "Approval of advisor required", "Permission of the chair"]) {
    assert.equal(evaluate(`Pre: ICS 211. ${approval}.`, history(record("211"))).status, "approval_required", approval);
  }
});

test("independent restrictions do not swallow later course requirements", () => {
  for (const restriction of ["ICS majors only", "restricted to ICS majors", "instructor consent required"]) {
    const description = `Pre: ICS 211; ${restriction}; ICS 241.`;
    assert.equal(evaluate(description, history(record("211"))).status, "ineligible", description);
    assert.ok(evaluate(description, history(record("211"))).messages.some(message => message.includes("ICS 241")), description);
    assert.equal(evaluate(description, history(record("241"))).status, "ineligible", description);
    assert.equal(evaluate(description, history(record("211"), record("241", "D"))).status, "ineligible", description);
    assert.equal(evaluate(description, history(record("211"), record("241"))).status, restriction.includes("consent") ? "approval_required" : "review_required", description);
  }
  assert.equal(evaluate("Pre: ICS 211; restricted to ICS majors or ICS 241.", history(record("241"))).status, "review_required");
  const description = "Pre: (ICS 211 or ICS 241); ICS majors only; MATH 242.";
  assert.equal(evaluate(description, history(record("211"), record("242", "B", "completed", "MATH"))).status, "review_required");
  assert.equal(evaluate(description, history(record("241"), record("242", "B", "completed", "MATH"))).status, "review_required");
  assert.equal(evaluate(description, history(record("211"))).status, "ineligible");
});

test("explicitly optional approvals do not impose requirements or waive course prerequisites", () => {
  for (const approval of ["No instructor consent required", "Consent of instructor not required", "Instructor consent recommended, but not required", "Instructor consent is not required for enrollment", "Departmental authorization optional"]) {
    for (const description of [`Pre: ICS 211. ${approval}.`, `Pre: ICS 211; ${approval}.`, `Pre: ICS 211 and ${approval}.`]) {
      assert.equal(evaluate(description, history(record("211"))).status, "eligible", description);
      assert.equal(evaluate(description, history()).status, "ineligible", description);
    }
    assert.equal(evaluate(`Pre: ${approval}.`, history()).status, "eligible", approval);
  }
  assert.equal(evaluate("Pre: ICS 211. Instructor consent not required for majors.", history(record("211"))).status, "review_required");
  assert.equal(evaluate("Pre: ICS 211. No instructor consent required. Departmental approval required.", history(record("211"))).status, "approval_required");
});

test("descriptive uses of restriction words are not mistaken for enrollment rules", () => {
  for (const summary of ["Students only need a calculator", "This course is designed for students preparing for graduate standing", "This class examines instructor consent and student rights", "This course discusses program admission", "Not restricted to majors", "Enrollment restrictions: none"]) {
    assert.equal(evaluate(`${summary}. Pre: ICS 211.`, history(record("211"))).status, "eligible", summary);
    assert.equal(evaluate(`Pre: ICS 211. ${summary}.`, history()).status, "ineligible", summary);
  }
});

test("explicit alternatives and nested course groups survive restriction extraction", () => {
  for (const description of ["Pre: ICS 211; instructor consent, or ICS 241.", "Pre: ICS 211, instructor consent or ICS 241."]) {
    assert.equal(evaluate(description, history(record("241"))).status, "eligible", description);
    assert.equal(evaluate(description, history(record("211"))).status, "approval_required", description);
  }
  assert.equal(evaluate("Pre: ICS\n211.", history(record("211"))).status, "eligible");
  const description = "Pre: (ICS 211 or ICS 241) and (MATH 241 or MATH 251A); departmental approval required.";
  assert.equal(evaluate(description, history(record("211"), record("251A", "B", "completed", "MATH"))).status, "approval_required");
  assert.equal(evaluate(description, history(record("211"))).status, "ineligible");
});

test("approval explanations stay aligned after aggregate alternatives", () => {
  const tree = parsePrerequisites({ subject: "ICS", courseNumber: "311", description: "Pre: at least one course in MATH or consent by instructor and departmental approval." });
  assert.equal(tree.type, "OR");
  assert.deepEqual(tree.requirements[1], { type: "AND", requirements: [{ type: "CONSENT", description: "consent by instructor" }, { type: "CONSENT", description: "departmental approval" }] });
});

test("restriction regression matrix: mandatory notes and wrapped requirements are never silently eligible", () => {
  const cases = [
    ["Note: Instructor consent required", "approval_required"],
    ["Note: ICS majors only", "review_required"],
    ["Note: Junior standing required", "review_required"],
    ["(Instructor consent required.)", "approval_required"],
    ["This course requires junior standing", "review_required"],
    ["ICS majors only (others by consent)", "review_required"],
    ["Prior approval of instructor required", "approval_required"],
    ["Written permission of instructor required", "approval_required"],
    ["Junior or senior standing required", "review_required"],
    ["This course requires instructor consent", "approval_required"],
    ["No instructor consent required unless a non-major", "review_required"],
    ["May only be taken by ICS majors", "review_required"],
    ["This course may be taken only by ICS majors", "review_required"],
    ["Important: (Departmental approval required)", "approval_required"],
    ["For enrollment, instructor consent required", "approval_required"],
    ["Please note: junior standing or higher required", "review_required"],
    ["Students must have a minimum GPA of 3.0", "review_required"],
    ["Minimum cumulative grade point average of 3.0", "review_required"],
    ["Majors in ICS only", "review_required"],
    ["At least 30 credits required", "review_required"],
    ["Completion of 30 credits required", "review_required"],
    ["Must have completed 30 credits", "review_required"],
    ["Not restricted to majors except for first-year students", "review_required"],
    ["Instructor approval needed", "approval_required"],
    ["Instructor consent is mandatory", "approval_required"],
  ];
  for (const [restriction, expected] of cases) {
    const sentence = /[.)]$/.test(restriction) ? `${restriction}${restriction.endsWith(')') ? '.' : ''}` : `${restriction}.`;
    for (const description of [`${sentence} Pre: ICS 211.`, `Pre: ICS 211. ${sentence}`]) {
      for (const h of [history(record("211")), history(record("211", null, "in_progress"))]) {
        assert.equal(evaluate(description, h).status, expected, description);
      }
      for (const h of [history(), history(record("211", "D"))]) {
        assert.equal(evaluate(description, h).status, "ineligible", description);
      }
    }
  }
});

test("restriction regression matrix: recommendations and non-enrollment approvals are not requirements", () => {
  for (const note of [
    "Permission required for field trips",
    "Junior standing recommended",
    "Graduate standing is recommended, not required",
    "Instructor consent required to audit only",
    "Note: No instructor consent required",
    "Instructor consent is recommended, not required",
    "(Instructor consent is not required.)",
    "This course discusses junior standing requirements",
  ]) {
    const sentence = note.endsWith(')') ? note : `${note}.`;
    for (const description of [`${sentence} Pre: ICS 211.`, `Pre: ICS 211. ${sentence}`]) {
      assert.equal(evaluate(description, history(record("211"))).status, "eligible", description);
      assert.equal(evaluate(description, history()).status, "ineligible", description);
    }
  }
});

test("restriction regression matrix: consent atoms preserve the original logical tree", () => {
  const description = "Pre: ICS 211 or ICS 241; instructor consent; ICS 311.";
  // Use a different target course so completing ICS 311 does not bypass the parser.
  const tree = parsePrerequisites({ subject: "ICS", courseNumber: "414", description });
  assert.equal(tree.type, "OR");
  assert.deepEqual(tree.requirements[0], { type: "COURSE", subject: "ICS", courseNumber: "211" });
  assert.equal(tree.requirements[1].type, "AND");
  assert.deepEqual(tree.requirements[1].requirements.map(node => node.type), ["COURSE", "CONSENT", "COURSE"]);
  assert.equal(evaluate(description, history(record("211")), "414").status, "eligible");
  assert.equal(evaluate(description, history(record("241"), record("311")), "414").status, "approval_required");
  assert.equal(evaluate(description, history(record("241")), "414").status, "ineligible");
  assert.equal(evaluate("Pre: ICS 211 or ICS 241; instructor consent required; ICS 311.", history(record("211")), "414").status, "review_required");
  assert.equal(evaluate("Pre: (ICS 211 or ICS 241); instructor consent; ICS 311.", history(record("211"), record("311")), "414").status, "approval_required");
});

test("legacy standing recognition survives longer mandatory statements", () => {
  const mandatory = [
    "Must have junior standing",
    "Students must have graduate standing",
    "Students with junior standing only",
    "Must attain junior standing before enrollment",
    "For students with junior standing",
    "Students must have second-year standing",
    "For students with third year standing or higher",
    "Must attain fourth-year standing",
    "For students with sophomore standing",
    "Senior standing or higher is necessary",
  ];
  for (const restriction of mandatory) {
    assert.equal(evaluate(`${restriction}.`, history()).status, "review_required", restriction);
    for (const description of [`${restriction}. Pre: ICS 211.`, `Pre: ICS 211. ${restriction}.`]) {
      for (const h of [history(record("211")), history(record("211", null, "in_progress"))]) {
        assert.equal(evaluate(description, h).status, "review_required", description);
      }
      for (const h of [history(), history(record("211", "D"))]) {
        assert.equal(evaluate(description, h).status, "ineligible", description);
      }
    }
  }
});

test("explicit enrollment requirements fall back to manual review rather than eligibility", () => {
  for (const [restriction, expected] of [
    ["Requires instructor consent", "approval_required"],
    ["Requires departmental approval", "approval_required"],
    ["Instructor approval may be required", "review_required"],
    ["Consent of the department chair is required", "approval_required"],
    ["Enrollment requires a minimum GPA of 3.0", "review_required"],
    ["No enrollment restrictions except for freshmen", "review_required"],
    ["Registration is subject to verification of cohort membership", "review_required"],
    ["Admission is conditional on a portfolio assessment", "review_required"],
    ["Enrollment requires instructor permission", "approval_required"],
    ["Junior standing is not required for enrollment unless registering for honors credit", "review_required"],
  ]) {
    assert.equal(evaluate(`${restriction}.`, history()).status, expected, restriction);
    for (const description of [`${restriction}. Pre: ICS 211.`, `Pre: ICS 211. ${restriction}.`]) {
      for (const h of [history(record("211")), history(record("211", null, "in_progress"))]) {
        assert.equal(evaluate(description, h).status, expected, description);
      }
      assert.equal(evaluate(description, history()).status, "ineligible", description);
    }
  }
});

test("explicitly optional standing remains optional without waiving course prerequisites", () => {
  for (const statement of [
    "Graduate standing is strongly recommended but not required",
    "Junior standing is not required for enrollment",
    "Junior standing is not necessary",
    "Senior standing is highly recommended",
    "No junior standing is necessary for registration",
    "This course discusses junior standing requirements",
  ]) {
    for (const description of [`${statement}. Pre: ICS 211.`, `Pre: ICS 211. ${statement}.`]) {
      assert.equal(evaluate(description, history(record("211"))).status, "eligible", description);
      assert.equal(evaluate(description, history(record("211", null, "in_progress"))).status, "projected", description);
      assert.equal(evaluate(description, history()).status, "ineligible", description);
    }
  }
});

test("middle restrictions retain original grouping when a subsequent OR has unclear scope", () => {
  const description = "Pre: ICS 211; ICS majors only; ICS 241 or ICS 251.";
  const tree = parsePrerequisites({ subject: "ICS", courseNumber: "414", description });
  assert.equal(tree.type, "AND");
  assert.equal(tree.requirements[0].type, "REVIEW");
  assert.match(tree.requirements[0].description, /Verify the scope/);
  // Preserve the original expression inside the outer review guard, rather
  // than hoisting the middle operand and changing the grammar's precedence.
  assert.equal(tree.requirements[1].type, "OR");
  assert.deepEqual(tree.requirements[1].requirements[0].requirements.map(node => node.type), ["COURSE", "REVIEW", "COURSE"]);
  assert.deepEqual(tree.requirements[1].requirements[1], { type: "COURSE", subject: "ICS", courseNumber: "251" });
  assert.equal(evaluate(description, history(record("251")), "414").status, "review_required");
  assert.equal(evaluate(description, history(record("211"), record("241")), "414").status, "review_required");
  assert.equal(evaluate(description, history(), "414").status, "ineligible");
  assert.equal(evaluate("Pre: ICS 211; instructor consent required; ICS 241 or ICS 251.", history(record("251")), "414").status, "review_required");
  assert.equal(evaluate("Pre: ICS 211; instructor consent optional; ICS 241 or ICS 251.", history(record("251")), "414").status, "review_required");
  // Explicitly parenthesized alternatives still have unambiguous grouping.
  assert.equal(evaluate("Pre: ICS 211; ICS majors only; (ICS 241 or ICS 251).", history(record("211"), record("251")), "414").status, "review_required");
});

test("mandatory enrollment clauses embedded in summaries survive descriptive filtering", () => {
  for (const [summary, expected] of [
    ["This course covers advanced topics (instructor consent required)", "approval_required"],
    ["This course introduces advanced topics (junior standing required)", "review_required"],
    ["This course covers advanced topics, instructor consent required", "approval_required"],
    ["This course introduces advanced topics and is restricted to students with junior standing", "review_required"],
    ["This course explores algorithms, ICS majors only", "review_required"],
    ["This course covers advanced topics and requires instructor consent", "approval_required"],
    ["This course covers advanced topics, instructor consent required, except for majors", "review_required"],
  ]) {
    for (const description of [`${summary}. Pre: ICS 211.`, `Pre: ICS 211. ${summary}.`]) {
      assert.equal(evaluate(description, history(record("211"))).status, expected, description);
      assert.equal(evaluate(description, history(record("211", null, "in_progress"))).status, expected, description);
      for (const h of [history(), history(record("211", "D"))]) {
        assert.equal(evaluate(description, h).status, "ineligible", description);
      }
    }
  }
});

test("descriptive clauses and explicitly non-enrollment approval remain non-restrictive", () => {
  for (const summary of [
    "This course discusses junior standing requirements",
    "This class examines instructor consent and student rights",
    "This course covers advanced topics (instructor consent not required)",
    "This course introduces advanced topics (junior standing recommended)",
    "This course covers advanced topics, instructor consent required to audit only",
    "This course covers advanced topics, instructor consent required for field trips",
  ]) {
    for (const description of [`${summary}. Pre: ICS 211.`, `Pre: ICS 211. ${summary}.`]) {
      assert.equal(evaluate(description, history(record("211"))).status, "eligible", description);
      assert.equal(evaluate(description, history(record("211", null, "in_progress"))).status, "projected", description);
      assert.equal(evaluate(description, history()).status, "ineligible", description);
    }
  }
});

test("trailing restrictions preserve unparenthesized OR grouping with a review guard", () => {
  const description = "Pre: ICS 211 or ICS 241; junior standing.";
  const tree = parsePrerequisites({ subject: "ICS", courseNumber: "414", description });
  assert.equal(tree.type, "AND");
  assert.match(tree.requirements[0].description, /Verify the scope/);
  assert.equal(tree.requirements[1].type, "OR");
  assert.deepEqual(tree.requirements[1].requirements[0], { type: "COURSE", subject: "ICS", courseNumber: "211" });
  assert.deepEqual(tree.requirements[1].requirements[1].requirements.map(node => node.type), ["COURSE", "STANDING"]);
  for (const h of [history(record("211")), history(record("241")), history(record("211", null, "in_progress"))]) {
    assert.equal(evaluate(description, h, "414").status, "review_required");
  }
  assert.equal(evaluate(description, history(), "414").status, "ineligible");
  assert.equal(evaluate("Pre: (ICS 211 or ICS 241); junior standing.", history(record("211")), "414").status, "review_required");
  assert.equal(evaluate("Pre: ICS 211 or ICS 241; instructor consent.", history(record("211")), "414").status, "eligible");
});

test("conditional exceptions are not discarded at semicolons or line breaks", () => {
  for (const note of ["No instructor consent required; except for non-majors", "Open to all majors; except ICS majors", "No enrollment restrictions;\nexcept for freshmen", "No instructor consent required\nexcept for non-majors"]) {
    for (const description of [`${note}. Pre: ICS 211.`, `Pre: ICS 211. ${note}.`, `Pre: ICS 211; ${note}.`]) {
      assert.equal(evaluate(description, history(record("211"))).status, "review_required", description);
      assert.equal(evaluate(description, history(record("211", null, "in_progress"))).status, "review_required", description);
      assert.equal(evaluate(description, history()).status, "ineligible", description);
    }
  }
});

test("explicit registration approval wording cannot confirm eligibility", () => {
  for (const note of ["Enrollment by instructor consent only", "Students need instructor approval", "For registration: departmental approval"]) {
    for (const description of [`${note}. Pre: ICS 211.`, `Pre: ICS 211. ${note}.`]) {
      assert.equal(evaluate(description, history(record("211"))).status, "approval_required", description);
      assert.equal(evaluate(description, history(record("211", null, "in_progress"))).status, "approval_required", description);
      assert.equal(evaluate(description, history()).status, "ineligible", description);
    }
  }
});

test("legacy restriction safeguard survives varied summary boundaries and unresolved prose", () => {
  const restrictions = [
    ["instructor consent required", "approval_required"],
    ["must have junior standing", "review_required"],
    ["for students with junior standing", "review_required"],
    ["ICS majors only", "review_required"],
  ];
  for (const [restriction, expected] of restrictions) {
    const summary = "This course covers advanced topics";
    for (const clause of [` — ${restriction}`, `: ${restriction}`, ` (${restriction})`, `, ${restriction}`, ` – ${restriction}`]) {
      for (const description of [`${summary}${clause}. Pre: ICS 211.`, `Pre: ICS 211. ${summary}${clause}.`]) {
        for (const h of [history(record("211")), history(record("211", null, "in_progress"))]) {
          assert.equal(evaluate(description, h).status, expected, description);
        }
        for (const h of [history(), history(record("211", "D"))]) {
          assert.equal(evaluate(description, h).status, "ineligible", description);
        }
      }
    }
    // Even an unrecognized boundary must not defeat the old recognizers.
    for (const separator of [" / ", " - ", " "]) {
      const description = `${summary}${separator}${restriction}. Pre: ICS 211.`;
      for (const h of [history(record("211")), history(record("211", null, "in_progress"))]) {
        assert.ok(["review_required", "approval_required"].includes(evaluate(description, h).status), description);
      }
    }
  }
});

test("a verified descriptive or optional clause does not exempt another restriction", () => {
  for (const note of [
    "This course discusses junior standing requirements, instructor consent required",
    "This course covers advanced topics (instructor consent not required) and is restricted to ICS majors",
    "This course covers advanced topics (junior standing recommended) (must have graduate standing)",
    "This course covers advanced topics (instructor consent required) (graduate standing required)",
    "This course covers advanced topics, no instructor consent required — except for non-majors",
    "This course covers advanced topics, instructor consent required (except for majors)",
  ]) {
    for (const h of [history(record("211")), history(record("211", null, "in_progress"))]) {
      assert.ok(["review_required", "approval_required"].includes(evaluate(`${note}. Pre: ICS 211.`, h).status), note);
    }
  }
  for (const note of [
    "This course discusses junior standing requirements",
    "This course is designed for students preparing for graduate standing",
    "This course covers advanced topics (instructor consent not required)",
    "This course covers advanced topics: junior standing is not required",
    "This course covers advanced topics — instructor consent required to audit only",
  ]) {
    assert.equal(evaluate(`${note}. Pre: ICS 211.`, history(record("211"))).status, "eligible", note);
  }
});

test("approval alternatives preserve the actual authority and any other outstanding requirements", () => {
  for (const approval of ["academic advisor approval", "department chair consent", "program director permission"]) {
    const description = `Pre: ICS 211 or ${approval}.`;
    const result = evaluate(description, history());
    assert.equal(result.status, "approval_required", description);
    assert.ok(result.messages.some(message => message.includes(approval)), description);
    assert.ok(!result.messages.some(message => message.includes("Instructor or department consent")), description);
    assert.equal(evaluate(description, history(record("211"))).status, "eligible", description);
    assert.equal(evaluate(description, history(record("211", null, "in_progress"))).status, "projected", description);
  }
  const result = evaluate("Pre: ICS 211 or (ICS 241 and academic advisor approval).", history(record("241", null, "in_progress")));
  assert.equal(result.status, "approval_required");
  assert.ok(result.messages.some(message => message.includes("academic advisor approval")));
  assert.ok(result.messages.some(message => message.includes("ICS 241")));
  const multiple = evaluate("Pre: ICS 211 or academic advisor approval or program director permission.", history());
  assert.equal(multiple.status, "approval_required");
  assert.ok(multiple.messages.some(message => message.includes("academic advisor approval")));
  assert.ok(multiple.messages.some(message => message.includes("program director permission")));
});

test("period-delimited exceptions outside the prerequisite expression remain restrictions", () => {
  for (const note of ["Open to all majors. Except ICS majors.", "No instructor consent required. Except for non-majors.", "No enrollment restrictions. Except for freshmen."]) {
    for (const description of [`${note} Pre: ICS 211.`, `Pre: ICS 211. ${note}`]) {
      assert.equal(evaluate(description, history(record("211"))).status, "review_required", description);
      assert.equal(evaluate(description, history(record("211", null, "in_progress"))).status, "review_required", description);
      assert.equal(evaluate(description, history()).status, "ineligible", description);
    }
  }
});

test("restriction and course parsing are invariant to whitespace within statements", () => {
  const cases = [
    ["Junior standing required. Pre: ICS 211.", "review_required", "review_required"],
    ["Graduate standing required. Pre: ICS 211.", "review_required", "review_required"],
    ["Instructor consent required. Pre: ICS 211.", "approval_required", "approval_required"],
    ["Computer Science majors only. Pre: ICS 211.", "review_required", "review_required"],
    ["Pre: ICS 211. Junior standing required.", "review_required", "review_required"],
    ["Pre: ICS 211; junior standing required.", "review_required", "review_required"],
    ["Pre: ICS 211; instructor consent required.", "approval_required", "approval_required"],
    ["Pre: ICS 211; no instructor consent required.", "eligible", "projected"],
    ["Junior standing is not required. Pre: ICS 211.", "eligible", "projected"],
    ["Pre: ICS 211 or academic advisor approval.", "eligible", "projected"],
    ["Pre: (ICS 211 or ICS 241); junior standing.", "review_required", "review_required"],
  ];
  for (const [description, completed, projected] of cases) {
    const academicHistories = [history(record("211")), history(record("211", null, "in_progress")), history(), history(record("211", "D"))];
    const baseline = academicHistories.map(h => evaluate(description, h).status);
    assert.equal(baseline[0], completed, description);
    assert.equal(baseline[1], projected, description);
    const tree = parsePrerequisites({ subject: "ICS", courseNumber: "311", description });
    const gaps = [...description.matchAll(/ /g)].map(match => match.index);
    for (const whitespace of ["\t", "\n", "\r\n", " \n  ", "  "]) {
      // Test both an individual wrap at every word boundary and a fully wrapped
      // statement. A soft wrap should not alter the AST or the eligibility result.
      const variants = [...gaps.map(i => description.slice(0, i) + whitespace + description.slice(i + 1)), description.replace(/ /g, whitespace)];
      for (const variant of variants) {
        assert.deepEqual(parsePrerequisites({ subject: "ICS", courseNumber: "311", description: variant }), tree, JSON.stringify(variant));
        assert.deepEqual(academicHistories.map(h => evaluate(variant, h).status), baseline, JSON.stringify(variant));
      }
    }
  }
});

test("conditional continuations are attached before separating the prerequisite sentence", () => {
  for (const [statement, exception] of [
    ["no instructor consent required", "except for non-majors"],
    ["open to all majors", "except ICS majors"],
    ["no enrollment restrictions", "except for freshmen"],
    ["no instructor consent required", "unless a non-major"],
  ]) {
    for (const separator of [". ", ".\n", ".\r\n", "; ", ";\n", "\n", "\r\n"]) {
      const note = `${statement}${separator}${exception}.`;
      for (const description of [`Pre: ICS 211; ${note}`, `${note} Pre: ICS 211.`, `Pre: ICS 211. ${note}`]) {
        assert.equal(evaluate(description, history(record("211"))).status, "review_required", description);
        assert.equal(evaluate(description, history(record("211", null, "in_progress"))).status, "review_required", description);
        assert.equal(evaluate(description, history()).status, "ineligible", description);
        assert.equal(evaluate(description, history(record("211", "D"))).status, "ineligible", description);
      }
    }
  }
});

test("normalization leaves independent sentences and explicit course alternatives intact", () => {
  const descriptions = [
    ["Pre: ICS 211.\nNo instructor consent required.", "eligible"],
    ["Pre: ICS 211.\nJunior standing required.", "review_required"],
    ["Pre: ICS 211 or\nICS 241.", "eligible"],
    ["Pre: ICS 211 and\nICS 241.", "ineligible"],
    ["Pre: ICS 211. Enrollment requires a minimum GPA of 3.0.", "review_required"],
    ["Pre: ICS 211. Corequisite: ICS 241.", "review_required"],
  ];
  for (const [description, expected] of descriptions) {
    assert.equal(evaluate(description, history(record("211"))).status, expected, description);
  }
});

test("independent notes separated only by line breaks are not lost when folding soft wraps", () => {
  for (const note of [
    "Open to all majors\nDepartmental approval required",
    "This course covers algorithms\nDepartmental approval required",
    "This course covers advanced topics\nStudents must have a minimum GPA of 3.0",
    "Introduction to computing\r\nDepartmental approval required",
    "No instructor consent required\nJunior standing required",
  ]) {
    const description = `${note}. Pre: ICS 211.`;
    for (const h of [history(record("211")), history(record("211", null, "in_progress"))]) {
      assert.ok(["approval_required", "review_required"].includes(evaluate(description, h).status), description);
    }
    assert.equal(evaluate(description, history()).status, "ineligible", description);
  }
  for (const [note, expected] of [
    ["Junior\nstanding required", "review_required"],
    ["Instructor\nconsent required", "approval_required"],
    ["No instructor\nconsent required", "eligible"],
  ]) {
    const description = `Pre: ICS 211\n${note}.`;
    assert.equal(evaluate(description, history(record("211"))).status, expected, description);
    assert.equal(evaluate(description, history()).status, "ineligible", description);
  }
});

test("conditional if and but-only continuations do not turn waivers into unconditional eligibility", () => {
  for (const [statement, qualifier] of [
    ["no instructor consent required", "if admitted to the program"],
    ["no instructor consent required", "but only for majors"],
    ["instructor consent recommended, but not required", "if admitted to the program"],
    ["junior standing is not required", "if you are a major"],
    ["junior standing is not required", "but only for majors"],
    ["open to all majors", "if admitted to the program"],
    ["no enrollment restrictions", "but only for majors"],
  ]) {
    for (const separator of [". ", ".\n", ".\r\n", "; ", ";\n", "\n", "\r\n", ", ", " "]) {
      const note = `${statement}${separator}${qualifier}.`;
      for (const description of [`Pre: ICS 211; ${note}`, `${note} Pre: ICS 211.`, `Pre: ICS 211. ${note}`]) {
        for (const h of [history(record("211")), history(record("211", null, "in_progress"))]) {
          assert.equal(evaluate(description, h).status, "review_required", JSON.stringify(description));
        }
        for (const h of [history(), history(record("211", "D"))]) {
          assert.equal(evaluate(description, h).status, "ineligible", JSON.stringify(description));
        }
      }
    }
  }
});

test("unrelated if sentences do not become part of a course prerequisite expression", () => {
  for (const suffix of ["If you have questions, contact the department.", "If interested, see the department website."]) {
    const description = `Pre: ICS 211 or ICS 241. ${suffix}`;
    assert.deepEqual(parsePrerequisites({ subject: "ICS", courseNumber: "311", description }),
      parsePrerequisites({ subject: "ICS", courseNumber: "311", description: "Pre: ICS 211 or ICS 241." }));
    assert.equal(evaluate(description, history(record("211"))).status, "eligible");
    assert.equal(evaluate(description, history(record("241"))).status, "eligible");
    assert.equal(evaluate(description, history()).status, "ineligible");
  }
});
