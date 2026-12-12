
import { parse as parsePeggy } from "./generatedPrerequisiteParser";

export type Prerequisite =
  | {
      type: "COURSE";
      subject: string;
      courseNumber: string;
      minimumGrade?: string;
    }
  | {
      type: "AND" | "OR";
      requirements: Prerequisite[];
    }
  | {
      type: "CONSENT";
      description?: string;
    }
  | {
      type: "NO_REQUIREMENT";
    }
  | {
      type: "STANDING";
      level: "SOPHOMORE" | "JUNIOR" | "SENIOR" | "GRADUATE";
    }
  | {
      type: "CONCURRENT";
      requirement: Prerequisite;
    }
  | {
      type: "COREQUISITE";
      description: string;
    }
  | {
      type: "REVIEW";
      description: string;
    };

interface CourseInfo {
  subject: string;
  courseNumber: string;
  description: string;
}

function combine(
  type: "AND" | "OR",
  requirements: Prerequisite[]
): Prerequisite {
  if (requirements.length === 1) {
    return requirements[0];
  }

  return { type, requirements };
}

// Approval is not inferable from a transcript. Normalize explicit approval alternatives
// inside Pre: separately from enrollment restrictions elsewhere in the catalog.
const approvalPhrase = /\b(?:(?:instructor(?:['’]s)?|department(?:al)?(?:\s+(?:head|chair))?(?:['’]s)?|head\s+of\s+(?:the\s+)?department(?:['’]s)?|program\s+director(?:['’]s)?|(?:academic\s+)?advisor(?:['’]s)?|chair(?:['’]s)?)\s+(?:approval|permission|consent|authorization)|(?:approval|permission|consent|authorization)\s+(?:by|of|from)\s+(?:the\s+)?(?:course\s+instructor|instructor|department(?:\s+(?:head|chair))?|head\s+of\s+(?:the\s+)?department|program\s+director|(?:academic\s+)?advisor|chair)|consent\s+DP)\b/i;

// Outside Pre:, recognize enrollment wording rather than mentions of a topic
// in a course summary. Keep ambiguous restrictions for manual verification.
const restrictionSignals = [
  /^(?:(?:course|enrollment|registration|admission)\s+(?:is\s+)?)?(?:restricted|limited)\s+(?:to\b|enrollment\b)/i,
  /^(?:not\s+open\s+to\b|open\s+(?:only\s+)?to\s+(?!all\b|any\b)|open\s+to\s+(?:all|any)\b.*\b(?:except|excluding|unless|if|but\s+only)\b)/i,
  /^(?:only\s+(?:open\s+to|for|available\s+to)|available\s+only\s+to|not\s+available\s+to|not\s+for)\b/i,
  /^(?:(?:[\w&'’-]+\s+){0,8})(?:majors?|minors?|students?|candidates?|non[- ]majors?)\s+only(?:$|\s+(?:may\s+(?:enroll|register)|unless|except|or|with|and)\b)/i,
  /^(?:only|declared)\s+(?:[\w&'’-]+\s+){0,6}(?:majors?|minors?|students?)\b/i,
  /^(?:for\s+(?:majors?\s+in|(?:graduate|undergraduate|classified|doctoral|nursing)\s+students?)|(?:non[- ]majors?|majors?|students?)\s+may\s+(?:enroll|register)\s+(?:only\s+)?(?:with|by))\b/i,
  /^(?:(?:students?|applicants?)\s+)?must\s+(?:be\s+(?:enrolled|admitted|classified|an?\s+\w+|in\s+\w+)|have\s+(?:a\s+)?declared)\b/i,
  /^(?:major|minor|program\s+admission|admission\s+to\s+[^.;]+)\s+(?:is\s+)?required\b/i,
  /^(?:admission\s+to\s+(?:the\s+)?[^.;]+\s+program|(?:enrollment|registration)\s+requires?\s+admission\s+to\b|admitted\s+to\s+the\s+program|major\s+in\s+[^.;]+\s+required|minor\s+in\s+[^.;]+\s+required)\b/i,
  /^(?:sophomore|second[\s-]+year|junior|third[\s-]+year|senior|fourth[\s-]+year|graduate|upper[- ]division)\s+(?:standing|status)\b/i,
  /^classified\s+(?:graduate|doctoral)\s+students?\b/i,
  /^(?:(?:a\s+)?minimum\s+(?:of\s+)?\d+\s+credits?|(?:minimum\s+)?(?:cumulative\s+)?GPA\s*(?:of|:|at\s+least)?\s*\d)/i,
  /^(?:placement|audition|admission)\s+(?:test|exam|score|required)\b/i,
  /^(?:enrollment|registration)\s+(?:is\s+)?(?:by\s+permission|restricted|limited)\b/i,
  /^(?:majors?|minors?)\s+in\s+[^.;]+\s+only\b/i,
  /^not\s+restricted\s+to\b.*\b(?:except|unless|excluding)\b/i,
  /^(?:(?:students?\s+)?must\s+have\s+(?:a\s+)?)?(?:minimum\s+)?(?:cumulative\s+|overall\s+)?(?:grade\s+point\s+average|GPA)\s*(?:of|at\s+least|:)?\s*\d/i,
  /^(?:(?:students?\s+)?must\s+have\s+completed|completion\s+of|at\s+least)\s+\d+\s+credits?\b/i,
  /^(?:only\s+students?\s+admitted\s+to|(?:students?\s+)?must\s+be\s+in\s+good\s+academic\s+standing)\b/i,
  /^(?:enrollment\s+)?restrictions?\s*:/i,
  /^(?:pre|prerequisites?)\s*:/i,
];

const approvalTerm = "(?:consent|permission|approval|authorization)";
const approvalSubject = `(?:${approvalPhrase.source}|\\b${approvalTerm}\\b)`;
const optionalApproval = new RegExp(
  `^(?:the\\s+)?(?:no\\s+${approvalSubject}\\s+(?:is\\s+)?(?:required|necessary)|${approvalSubject}\\s+(?:is\\s+)?(?:not\\s+(?:required|necessary)|optional|recommended(?:(?:\\s*,\\s*(?:(?:but|and)\\s+)?|\\s+(?:but|and)\\s+)not\\s+required)?))(?:\\s+for\\s+(?:enrollment|registration))?$`, "i"
);
const unrestricted = /^(?:no\s+(?:enrollment\s+)?restrictions?|(?:enrollment\s+)?restrictions?\s*:\s*(?:none|not applicable)|not\s+restricted\s+to\s+(?:\w+\s+){0,8}majors?|open\s+to\s+(?:all|any)(?:\s+\w+)?|all\s+majors\s+welcome)$/i;

// Catalog notes may wrap an enrollment statement in a label or parentheses.
// Only unwrap complete statements; never remove parentheses from an expression.
function normalizeRestrictionStatement(statement: string): string {
  // Keep a condition attached to its preceding statement even when the
  // catalog uses a semicolon or line break before the exception.
  let normalized = joinConditionalExceptions(statement.trim()).replace(/\s+/g, " ");
  let previous: string;
  do {
    previous = normalized;
    normalized = normalized
      .replace(/^(?:note|please note|important|enrollment note|registration note)\s*:\s*/i, "")
      .replace(/^\(([^()]*)\)\s*\.?$/, "$1")
      .replace(/[.\s]+$/, "")
      .trim();
  } while (normalized !== previous);
  return normalized;
}

const standingPhrase = String.raw`(?:sophomore|second[\s-]+year|junior|third[\s-]+year|senior|fourth[\s-]+year|graduate|upper[- ]division)`;
const standingSubject = String.raw`${standingPhrase}(?:\s+or\s+${standingPhrase})?\s+(?:standing|status)(?:\s+or\s+higher)?`;
const optionalStanding = new RegExp(String.raw`^(?:${standingSubject}\s+(?:is\s+)?(?:(?:(?:strongly|highly)\s+)?recommended(?:(?:\s*,\s*(?:(?:but|and)\s+)?|\s+(?:but|and)\s+)not\s+(?:required|necessary))?|optional|not\s+(?:required|necessary))|no\s+${standingSubject}\s+(?:is\s+)?(?:required|necessary))(?:\s+for\s+(?:enrollment|registration))?$`, "i");
const nonEnrollmentApproval = new RegExp(String.raw`^(?:${approvalSubject}\s+(?:is\s+)?(?:required|necessary)\s+(?:only\s+)?(?:for|to)\s+(?:audit(?:ing)?|(?:attend(?:ing)?\s+)?field\s+trips?)(?:\s+only)?|${approvalSubject}\s+(?:is\s+)?required\s+to\s+audit\s+only)$`, "i");

// These are the original prefix recognizers. Keep them independent of the
// new context-sensitive classifier so a missed clause cannot silently erase
// a restriction that the original parser would have surfaced.
function hasLegacyRestriction(text: string): boolean {
  return /\binstructor\s+consent\s+required\b|\bconsent\s+required\b|\binstructor(?:'s)?\s+(?:approval|permission)\s+required\b/i.test(text) ||
    /\b(sophomore|second[\s-]+year|junior|third[\s-]+year|senior|fourth[\s-]+year|graduate)\s+standing(?:\s+or\s+higher)?\b/i.test(text) ||
    /\b([A-Za-z][A-Za-z &'-]*?)\s+majors?\s+only\b/i.test(text);
}

// A narrow exception for demonstrably descriptive standing topics. Do not
// exempt an entire summary merely because it starts with "covers" etc.
const descriptiveStandingTopic = new RegExp(String.raw`^(?:(?:this|the)\s+(?:course|class)\s+)?(?:(?:examines|discusses|explores|covers|introduces|studies)\s+${standingSubject}\s+(?:requirements?|policies|rules)|is\s+designed\s+for\s+students\s+preparing\s+for\s+${standingSubject})$`, "i");

function classifyOutsideRequirement(original: string): Prerequisite | null {
  const statement = normalizeRestrictionStatement(original);
  const enrollmentStatement = statement.replace(/^(?:this|the)\s+course\s+(?:is\s+)?/i, "");
  if (!statement || unrestricted.test(statement) || optionalApproval.test(statement) ||
      optionalStanding.test(statement) || nonEnrollmentApproval.test(statement)) return null;

  // Descriptive context is not a blanket exemption. Classify embedded
  // clauses separately, then conservatively retain any legacy signal not
  // explicitly identified as optional or a non-enrollment topic.
  const descriptive = /^(?:(?:this|the)\s+(?:course|class)\s+)?(?:examines|discusses|explores|covers|introduces|studies|is\s+designed\s+for\s+students\s+preparing\s+for)\b/i.test(statement);
  if (descriptive) {
    const [summary, ...parts] = statement.split(/(?:\(|[–—:]|,)(?!\s*(?:except(?:ing)?|unless|excluding|provided\s+that|otherwise|only\s+if|(?:but\s+)?not\s+required)\b)|\band\s+(?=(?:is\s+)?(?:restricted|limited|requires?)\b)/i);
    const embedded: Prerequisite[] = [];
    const head = normalizeRestrictionStatement(summary);
    if (hasLegacyRestriction(head) && !descriptiveStandingTopic.test(head)) {
      embedded.push({ type: "REVIEW", description: head });
    }
    for (const part of parts) {
      const clause = normalizeRestrictionStatement(part.replace(/\)\s*$/, "").replace(/^\s*is\s+/i, ""));
      if (!clause) continue;
      const requirement = classifyOutsideRequirement(clause);
      if (requirement) embedded.push(requirement);
    }
    return embedded.length > 0 ? combine("AND", embedded) : null;
  }
  const approval = new RegExp(
    String.raw`^(?:the\s+)?(?:(?:prior|written|formal)\s+)*${approvalSubject}(?:\s+(?:is\s+)?(?:required|necessary|needed|mandatory)|\s+(?:unless|except|if|or)\b.*|\s+(?:for\s+(?:enrollment|registration)))?$|` +
    String.raw`^(?:(?:(?:enrollment|registration|(?:this|the)\s+course)\s+(?:requires?|is\s+by)|requires?)|(?:students?\s+)?must\s+(?:obtain|have|receive)|only\s+with|by)\s+(?:(?:prior|written|formal)\s+)*${approvalSubject}\b|` +
    String.raw`^(?:(?:prior|written|formal)\s+)*${approvalSubject}\s+(?:is\s+)?(?:required|necessary|needed|mandatory)\b`, "i"
  ).test(statement) || new RegExp(String.raw`^(?:enrollment|registration)\s+by\s+${approvalSubject}\s+only$|^for\s+(?:enrollment|registration)\s*:\s*${approvalSubject}$|^students?\s+need\s+${approvalSubject}$`, "i").test(statement);
  const restricted = restrictionSignals.some((pattern) => pattern.test(enrollmentStatement)) ||
    new RegExp(String.raw`^(?:requires?\s+)?${standingSubject}\b`, "i").test(enrollmentStatement) ||
    /^(?:(?:may|can)\s+only\s+be\s+taken\s+by|(?:may|can)\s+be\s+taken\s+only\s+by|only\s+students?\s+(?:in|with))\b/i.test(enrollmentStatement) ||
    /^(?:(?:[\w&'’-]+\s+){0,8})(?:majors?|minors?)\s+only\s*\(/i.test(enrollmentStatement);

  // Retain previously supported explicit wording even if preceded by a note,
  // a subject, or other prose. Optional statements have already been excluded.
  const legacyApproval = /\b(?:instructor\s+consent|consent|instructor(?:['’]s)?\s+(?:approval|permission))\s+(?:is\s+)?required\b/i.test(statement);
  const legacyMajor = /\b[A-Za-z][A-Za-z &'-]*?\s+majors?\s+only\b/i.test(statement);
  // The original parser recognized standing anywhere in the prefix. Retain
  // that safety net; descriptive summaries are handled clause by clause above.
  const legacyStanding = new RegExp(String.raw`\b${standingSubject}\b`, "i").test(statement);
  // Only use a broad fallback for explicit enrollment language, not a generic
  // occurrence of words such as "requires" in the course summary.
  const explicitEnrollment = /^(?:(?:enrollment|registration|admission)\s+(?:requires?\b|is\s+(?:subject\s+to|conditional\s+on)\b)|no\s+(?:enrollment\s+)?restrictions?\s+(?:except|unless|excluding|if|but\s+only)\b)/i.test(enrollmentStatement);
  const uncertainApproval = new RegExp(String.raw`^(?:the\s+)?${approvalSubject}\s+(?:may|might|can|could)\s+be\s+(?:required|necessary|needed)\b`, "i").test(statement);
  const conditional = /\b(?:unless|except(?:ing)?|excluding|if|only\s+if|provided\s+that|otherwise|but\s+only)\b/i.test(statement);
  const ambiguousApproval = new RegExp(String.raw`^(?:no\s+|the\s+)?${approvalSubject}\s+(?:is\s+)?(?:not\s+required|recommended|optional|required|necessary)\b`, "i").test(statement) &&
    (conditional || /\bfor\s+(?!enrollment\b|registration\b)/i.test(statement) || /\b(?:not\s+required|recommended|optional)\b/i.test(statement));
  if (restricted || legacyMajor || legacyStanding || uncertainApproval || (explicitEnrollment && !approval) || ambiguousApproval || ((approval || legacyApproval) && (conditional || /\bor\b/i.test(statement)))) {
    return { type: "REVIEW", description: statement };
  }
  if (approval || legacyApproval) return { type: "CONSENT", description: statement };
  return hasLegacyRestriction(statement) ? { type: "REVIEW", description: statement } : null;
}

// A semicolon, period or line break before an exception is not a new
// independent requirement: the exception qualifies the preceding statement.
const exceptionWords = String.raw`(?:except(?:ing)?|unless|excluding|provided\s+that|otherwise|only\s+if)`;
const exceptionContinuation = new RegExp(String.raw`^\s*${exceptionWords}\b`, "i");
function joinConditionalExceptions(text: string): string {
  const joined = text.replace(new RegExp(String.raw`(?:[;\r\n]+\s*|\.\s+)(?=${exceptionWords}\b)`, "gi"), " ");
  // "If" can also start an unrelated sentence (e.g. advising information).
  // Attach these less-specific continuations only to an explicit waiver,
  // recommendation or open-enrollment statement, not to a course expression.
  return joined.replace(/(?:[;,\r\n]+\s*|\.\s+)(?=(?:if|but\s+only)\b)/gi,
    (separator: string, offset: number) => {
      const prefix = joined.slice(0, offset);
      // Try the preceding clause with soft wraps preserved, as well as its
      // final line in case an independent enrollment note precedes the wrap.
      const clause = prefix.split(/[.;](?=\s|$)/).pop() ?? "";
      const candidates = [clause, ...clause.split(/\r?\n/).slice(-1), ...clause.split(/,(?=\s|$)/).slice(-1)];
      const qualifies = candidates.some(value => {
        const statement = value.replace(/\s+/g, " ").trim()
          .replace(/^(?:pre|prerequisites?|note|please note|enrollment note|registration note)\s*:\s*/i, "");
        return optionalApproval.test(statement) || optionalStanding.test(statement) || unrestricted.test(statement);
      });
      return qualifies ? " " : separator;
    });
}

// Line breaks can be soft wraps or separate catalog notes. Fold soft wraps,
// but retain a boundary when the following text is an independent note and
// the preceding text is complete (or would otherwise hide a restriction).
// Never turn a wrap inside parentheses or across an explicit AND/OR into a
// new logical operator.
function isExplicitNonRestriction(text: string): boolean {
  const statement = normalizeRestrictionStatement(text);
  return unrestricted.test(statement) || optionalApproval.test(statement) ||
    optionalStanding.test(statement) || nonEnrollmentApproval.test(statement) ||
    descriptiveStandingTopic.test(statement);
}

function foldWrappedClause(text: string, inPrerequisite = false): string[] {
  const normalized = text.replace(/\s+/g, " ").trim();
  if (!/[\r\n]/.test(text) || isExplicitNonRestriction(normalized)) return [normalized];
  const wholeRequirement = classifyOutsideRequirement(normalized);
  let depth = 0;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (char === "(" || char === "[") depth++;
    if (char === ")" || char === "]") depth--;
    if (depth !== 0 || !/[\r\n]/.test(char)) continue;
    const left = text.slice(0, i).replace(/\s+/g, " ").trim();
    const right = text.slice(i + 1).replace(/\s+/g, " ").trim();
    if (!left || !right || /\b(?:and|or|but|not|no|for|to|of|with)\s*$/i.test(left) ||
        /^(?:and|or|but|not)\b/i.test(right) || exceptionContinuation.test(right)) continue;
    const rightNote = classifyOutsideRequirement(right) || isExplicitNonRestriction(right);
    if (!rightNote) continue;
    const leftNote = classifyOutsideRequirement(left) || isExplicitNonRestriction(left);
    const completeCourse = /\b\d{3}[A-Z]?(?:\s*\))?$/i.test(left);
    if (leftNote || (inPrerequisite && completeCourse) || (!inPrerequisite && !wholeRequirement)) {
      return [left, ...foldWrappedClause(text.slice(i + 1), inPrerequisite)];
    }
  }
  return [normalized];
}

function outsideRequirements(text: string): Prerequisite[] {
  return joinConditionalExceptions(text).split(/\.(?=\s|$)|;/).flatMap((part) =>
    foldWrappedClause(part).flatMap((clause) => {
      const statement = clause.trim().replace(/^[;,:\s]+|[;,:\s]+$/g, "");
      const requirement = classifyOutsideRequirement(statement);
      return requirement ? [requirement] : [];
    })
  );
}

function hasTopLevelOr(value: string): boolean {
  let nesting = 0;
  for (const token of value.match(/\(|\)|\[|\]|\bor\b/gi) ?? []) {
    if (token === "(" || token === "[") nesting++;
    else if (token === ")" || token === "]") nesting--;
    else if (nesting === 0) return true;
  }
  return false;
}

// Extract only complete, top-level independent clauses. Never consume the
// remaining prerequisite expression or pull a branch out of an explicit OR.
function extractIndependentRestrictions(text: string, requirements: Prerequisite[]): string {
  const clauses: { text: string; separator: string }[] = [];
  function appendClause(value: string, delimiter: string) {
    foldWrappedClause(value, true).forEach((part, index) => {
      clauses.push({ text: part, separator: index === 0 ? delimiter : "\n" });
    });
  }
  let depth = 0;
  let start = 0;
  let separator = "";
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (char === "(" || char === "[") depth++;
    if (char === ")" || char === "]") depth--;
    if (depth !== 0 || !/[;,]/.test(char)) continue;
    if (exceptionContinuation.test(text.slice(i + 1))) continue;
    // A comma in "recommended, but not required" is part of the same clause.
    if (char === "," && /^\s*(?:(?:but|and)\s+)?not\s+required\b/i.test(text.slice(i + 1))) continue;
    appendClause(text.slice(start, i), separator);
    separator = char;
    start = i + 1;
  }
  appendClause(text.slice(start), separator);
  // Check for OR at the top level only (parenthesized alternatives retain
  // their grouping). A bare consent atom is never an independent note.
  const ambiguousScope = /\bone\s+of\b/i.test(text) || clauses.some((clause) => hasTopLevelOr(clause.text));
  const retained: typeof clauses = [];
  for (let i = 0; i < clauses.length; i++) {
    const clause = clauses[i];
    const statement = clause.text.replace(/^and\s+/i, "");
    const explicitAlternative = /^or\b/i.test(clause.text) || /^or\b/i.test(clauses[i + 1]?.text ?? "") || /\bor\s*$/i.test(clauses[i - 1]?.text ?? "");
    // Course numbers (including abbreviated ones) are left to the grammar.
    // A mixed or ambiguous expression remains intact for its normal fallback.
    const hasCourseNumber = /\b\d+[A-Z]?\b/i.test(statement);
    const independent = !explicitAlternative && !hasCourseNumber && !/\bor\b|\band\s*$/i.test(statement);
    // An explicit enrollment restriction mixed with a course alternative has
    // unclear scope. Keep the original expression, but do not let the course
    // branch confirm eligibility without review of the enrollment wording.
    if (hasCourseNumber && /\bor\b/i.test(statement) && /^(?:(?:enrollment|course)\s+(?:is\s+)?)?(?:restricted|limited|(?:not\s+)?open)\s+to\b/i.test(statement)) {
      requirements.push({ type: "REVIEW", description: statement });
    }
    if (independent) {
      const normalized = normalizeRestrictionStatement(statement);
      if (optionalApproval.test(normalized) || optionalStanding.test(normalized) || unrestricted.test(normalized)) {
        if (ambiguousScope) {
          requirements.push({ type: "REVIEW", description: `Verify the scope of this statement: ${normalized}` });
          retained.push(clause);
        }
        continue;
      }
      const requirement = classifyOutsideRequirement(statement);
      // A bare consent atom is part of the grammar unless clearly delimited
      // as a separate mandatory requirement (semicolon or explicit required).
      const isIndependentApproval = requirement?.type !== "CONSENT" || clause.separator === ";" || /\b(?:required|necessary)\b/i.test(statement);
      const bareApproval = new RegExp(`^${approvalSubject}$`, "i").test(normalized);
      if (requirement && isIndependentApproval && clauses.length > 1 && !bareApproval) {
        // Do not move any operand out of an ungrouped disjunction.
        // If its enrollment scope is unclear, retain the expression and
        // require review instead of making a guessed eligibility decision.
        if (ambiguousScope) {
          requirements.push({ type: "REVIEW", description: `Verify the scope of this requirement: ${normalized}` });
          retained.push(clause);
          continue;
        }
        requirements.push(requirement);
        continue;
      }
    }
    retained.push(clause);
  }
  if (retained.length === 0 && text.trim()) return "none";
  return retained.map((clause, i) => `${i === 0 ? "" : clause.separator + " "}${clause.text}`).join("");
}

function parsePrerequisiteDescription(
  course: CourseInfo
): Prerequisite | null {
  // Attach conditional continuations before extracting Pre: so an apparently
  // optional clause cannot lose its qualifier. Preserve line boundaries until
  // the wrapped-clause normalizer can distinguish notes from soft wraps.
  const description = joinConditionalExceptions((course.description ?? "").replace(/\r\n?/g, "\n"));
  const match = description.match(
    /\b(?:Pre|Prerequisites?)\s*:\s*([\s\S]*?)(?=\.\s|\.?$)/i
  );
  const prefixRequirements = match
    ? [
        ...outsideRequirements(description.slice(0, match.index ?? 0)),
        ...outsideRequirements(description.slice((match.index ?? 0) + match[0].length)),
      ]
    : outsideRequirements(description);

  if (!match) {
    return prefixRequirements.length > 0
      ? combine("AND", prefixRequirements)
      : { type: "NO_REQUIREMENT" };
  }

  let prerequisiteText = match[1].trim();

  prerequisiteText = extractIndependentRestrictions(prerequisiteText, prefixRequirements);
  // An explicitly optional final conjunct is not a requirement. Do not
  // remove an optional phrase from an OR branch or an ambiguous group.
  const optionalConjunct = prerequisiteText.match(/^([\s\S]+)\s+and\s+([^()]+)$/i);
  if (optionalConjunct && !hasTopLevelOr(prerequisiteText) && optionalApproval.test(optionalConjunct[2].trim())) {
    prerequisiteText = optionalConjunct[1].trim();
  }

  const minimumGrades: {
    subject: string | null;
    courseNumber: string;
    grade: string;
  }[] = [];

  function recordMinimumGrade(
    courseToken: string,
    grade: string
  ) {
    const explicitCourse = courseToken.match(
      /^([A-Za-z]{2,6})\s+(\d+[A-Za-z]?)$/i
    );

    const hasValidSubject =
      explicitCourse &&
      !/^(AND|OR)$/i.test(explicitCourse[1]);

    const courseNumber = hasValidSubject
      ? explicitCourse[2].toUpperCase()
      : courseToken.match(/\d+[A-Za-z]?$/)?.[0].toUpperCase();

    if (!courseNumber) {
      return;
    }

    minimumGrades.push({
      subject: hasValidSubject
        ? explicitCourse[1].toUpperCase()
        : null,
      courseNumber,
      grade: grade.toUpperCase(),
    });
  }

  prerequisiteText = prerequisiteText.replace(
    /\b((?:[A-Za-z]{2,6}\s+)?\d+[A-Za-z]?)\s*\(\s*(?:with\s+a\s+)?minimum\s+grade\s+of\s+([A-F][+-]?)\s*(?:and\s+([^)]*))?\)/gi,
    (_fullMatch, courseToken: string, grade: string, remainder?: string) => {
      recordMinimumGrade(courseToken.trim(), grade);

      return remainder
        ? `(${courseToken} AND ${remainder.trim()})`
        : courseToken;
    }
  );

  prerequisiteText = prerequisiteText.replace(
    /\b(?:a\s+)?grade\s+of\s+([A-F][+-]?)\s+in\s+((?:[A-Za-z]{2,6}\s+)?\d+[A-Za-z]?)\b/gi,
    (_fullMatch, grade: string, courseToken: string) => {
      recordMinimumGrade(courseToken.trim(), grade);
      return courseToken;
    }
  );

  prerequisiteText = prerequisiteText.replace(
    /\b([A-F][+-]?)\s+or\s+better\s+in\s+((?:[A-Za-z]{2,6}\s+)?\d+[A-Za-z]?)\b/gi,
    (_fullMatch, grade: string, courseToken: string) => {
      recordMinimumGrade(courseToken.trim(), grade);
      return courseToken;
    }
  );

  if (
    /^(?:none|no prerequisites?(?:\s+(?:are\s+)?listed)?|no prerequisite requirements?|not applicable|n\/a|na|none required|no requirements?)\.?$/i.test(
      prerequisiteText
    )
  ) {
    return prefixRequirements.length > 0
      ? combine("AND", prefixRequirements)
      : { type: "NO_REQUIREMENT" };
  }

  prerequisiteText = prerequisiteText.replace(
    /\.?\s*\(?\s*Cross-listed\s+as\b[\s\S]*$/i,
    (tail) => {
      prefixRequirements.push(...outsideRequirements(tail));
      return "";
    }
  );

  prerequisiteText = prerequisiteText.replace(
    /\b([A-Za-z]+)\s*\/\s*\(\s*([A-Za-z]+)\s+(\d+[A-Za-z]?)\s+OR\s+([A-Za-z]+)\s+(\d+[A-Za-z]?)\s*\)/gi,
    (
      _fullMatch,
      leadingSubject: string,
      firstSubject: string,
      firstNumber: string,
      secondSubject: string,
      secondNumber: string
    ) => {
      return `(${leadingSubject.toUpperCase()} ${firstNumber} OR ${firstSubject.toUpperCase()} ${firstNumber} OR ${secondSubject.toUpperCase()} ${secondNumber})`;
    }
  );

  prerequisiteText = prerequisiteText.replace(
    /\b([A-Za-z]+)\/([A-Za-z]+)\/([A-Za-z]+)\s+(\d+[A-Za-z]?)\b/gi,
    (
      _fullMatch,
      subject1: string,
      subject2: string,
      subject3: string,
      number: string
    ) => {
      return `(${subject1.toUpperCase()} ${number} OR ${subject2.toUpperCase()} ${number} OR ${subject3.toUpperCase()} ${number})`;
    }
  );

  prerequisiteText = prerequisiteText.replace(
    /\s+\b(?:and|or)\b\s*$/i,
    ""
  );

  if (/^Recommended\s*:/i.test(prerequisiteText)) {
    prefixRequirements.push(...outsideRequirements(prerequisiteText));
    return prefixRequirements.length > 0
      ? combine("AND", prefixRequirements)
      : { type: "NO_REQUIREMENT" };
  }

  if (
    /^\s*(?:[A-Za-z]+\s*)?\d+[A-Za-z]?(?:\s+and\s+(?:[A-Za-z]+\s*)?\d+[A-Za-z]?)*\s+are\s+recommended\s*(?:,|\band\b)?\s*but\s+not\s+required\s*\.?\s*$/i.test(
      prerequisiteText
    )
  ) {
    return prefixRequirements.length > 0
      ? combine("AND", prefixRequirements)
      : { type: "NO_REQUIREMENT" };
  }

  const aggregateDescriptions: string[] = [];
  const reviewDescriptions: string[] = [];

  prerequisiteText = prerequisiteText.replace(
    /\bone\s+([A-Za-z]{2,6})\s+DL\s+courses?\b/gi,
    (_fullMatch, subject: string) => {
      reviewDescriptions.push(
        `${subject.toUpperCase()} DL course requirement`
      );
      return " RELEVANT_BACKGROUND_REVIEW ";
    }
  );

  prerequisiteText = prerequisiteText.replace(
    /\b(?:a\s+)?grade\s+of\s+all\s+of\s+the\s+following\s*:\s*/gi,
    ""
  );

  prerequisiteText = prerequisiteText.replace(
    /\ball\s+of\s+the\s+following\s*:\s*/gi,
    ""
  );

  const hasFollowingGroup =
    /\bone\s+of\s+(?:the\s+)?following\s*:/i.test(prerequisiteText);

  prerequisiteText = prerequisiteText.replace(
    /\band\s+one\s+of\s+(?:the\s+)?following\s*:\s*/i,
    " AND ("
  );

  prerequisiteText = prerequisiteText.replace(/&/g, " AND ");

  prerequisiteText = prerequisiteText.replace(
    /\s+or\s+better\b/gi,
    ""
  );

  prerequisiteText = prerequisiteText.replace(
    /^\s*[A-F][+-]?\s*\(\s*not\s+[A-F][+-]?\s*\)\s*/i,
    ""
  );

  prerequisiteText = prerequisiteText.replace(
    /\b(?:a\s+)?grade\s+of\s+[A-F][+-]?\s+in\s+/gi,
    ""
  );

  prerequisiteText = prerequisiteText.replace(
    /\b(?:two|three|four|\d+)\s+years?\s+(?:of\s+)?high[\s-]+school\b[^,;()]*/gi,
    (description) => {
      reviewDescriptions.push(
        `High-school coursework requirement: ${description.trim()}`
      );
      return " RELEVANT_BACKGROUND_REVIEW ";
    }
  );

  prerequisiteText = prerequisiteText.replace(
    /\bone semester of biological science\b/gi,
    () => {
      reviewDescriptions.push(
        "One semester of biological science"
      );
      return " RELEVANT_BACKGROUND_REVIEW ";
    }
  );

  prerequisiteText = prerequisiteText.replace(
    /\brelevant\s+background\s+in\s+anthropology\s+or\s+related\s+field\b/gi,
    () => {
      reviewDescriptions.push(
        "Relevant background in anthropology or a related field"
      );
      return " RELEVANT_BACKGROUND_REVIEW ";
    }
  );

  prerequisiteText = prerequisiteText.replace(
    /\bfamiliarity\s+with\s+waveguides?\s+or\s+waveguide\s+theory\b/gi,
    () => {
      reviewDescriptions.push(
        "Familiarity with waveguides or waveguide theory"
      );
      return " RELEVANT_BACKGROUND_REVIEW ";
    }
  );

  prerequisiteText = prerequisiteText.replace(
    /\b\d+\s+or\s+more\s+credits?\b/gi,
    (description) => {
      reviewDescriptions.push(
        `Credit-standing requirement: ${description.trim()}`
      );
      return " RELEVANT_BACKGROUND_REVIEW ";
    }
  );

  prerequisiteText = prerequisiteText.replace(
    /\b([A-Za-z]{2,6})\s+GTA\b/gi,
    (_fullMatch, subject: string) => {
      reviewDescriptions.push(
        `${subject.toUpperCase()} GTA program requirement`
      );
      return " RELEVANT_BACKGROUND_REVIEW ";
    }
  );

  prerequisiteText = prerequisiteText.replace(
    /\bknowledge\s+of\s+[^,;.]*(?:\s+desirable)?/gi,
    (description) => {
      reviewDescriptions.push(
        `Knowledge requirement: ${description.trim()}`
      );
      return " RELEVANT_BACKGROUND_REVIEW ";
    }
  );

  prerequisiteText = prerequisiteText.replace(
    /\bplacement\s+test\b/gi,
    (description) => {
      reviewDescriptions.push(
        `Placement requirement: ${description.trim()}`
      );
      return " RELEVANT_BACKGROUND_REVIEW ";
    }
  );

  if (/^\s*\d+\s+for\s+\([^)]+\)/i.test(prerequisiteText)) {
    reviewDescriptions.push(
      `Specialized prerequisite requirement: ${prerequisiteText.trim()}`
    );
    prerequisiteText = " RELEVANT_BACKGROUND_REVIEW ";
  }

  prerequisiteText = prerequisiteText.replace(
    /\b(?:all\s+(?:of\s+the\s+)?)?(?:(?:MBA\s+)?core\s+courses?)\s+(?:(?:completed|taken\s+concurrently)(?:\s+or\s+)?)*(?:completed|taken\s+concurrently)?/gi,
    (description) => {
      reviewDescriptions.push(
        `Core-course requirement: ${description.trim()}`
      );
      return " RELEVANT_BACKGROUND_REVIEW ";
    }
  );

  prerequisiteText = prerequisiteText.replace(
    /\bat\s+least\s+\d+\s+credits?\s+of\s+(?:MBA\s+)?electives?\b/gi,
    (description) => {
      reviewDescriptions.push(
        `Elective-credit requirement: ${description.trim()}`
      );
      return " RELEVANT_BACKGROUND_REVIEW ";
    }
  );

  prerequisiteText = prerequisiteText.replace(
    /\bstudent\s+status\s+in\s+[^,;()]+/gi,
    (description) => {
      reviewDescriptions.push(
        `Student or program status requirement: ${description.trim()}`
      );
      return " RELEVANT_BACKGROUND_REVIEW ";
    }
  );

  prerequisiteText = prerequisiteText.replace(
    /\bat\s+least\s+one\s+course\s+in\s+([A-Za-z]+(?:\s+or\s+[A-Za-z]+)*)\s+or\s+consent\s+by\s+instructor\b/gi,
    (_fullMatch, subjects: string) => {
      aggregateDescriptions.push(
        `At least one course in ${subjects
          .split(/\s+or\s+/i)
          .map((subject) => subject.toUpperCase())
          .join(" OR ")}`
      );
      return " AGGREGATE_REQUIREMENT OR consent by instructor ";
    }
  );

  prerequisiteText = prerequisiteText.replace(
    /\bat\s+least\s+one\s+course\s+in\s+([A-Za-z]+(?:\s+or\s+[A-Za-z]+)*)\b/gi,
    (_fullMatch, subjects: string) => {
      aggregateDescriptions.push(
        `At least one course in ${subjects
          .split(/\s+or\s+/i)
          .map((subject) => subject.toUpperCase())
          .join(" OR ")}`
      );
      return " AGGREGATE_REQUIREMENT ";
    }
  );

  prerequisiteText = prerequisiteText.replace(
    /\b(?:at\s+least\s+)?two\s+(\d{3})[- ]level\s+([A-Za-z]+)\s+(?:classes|courses)\b/gi,
    (_fullMatch, level: string, subject: string) => {
      aggregateDescriptions.push(
        `At least two ${level}-level ${subject.toUpperCase()} classes`
      );
      return " AGGREGATE_REQUIREMENT ";
    }
  );

  prerequisiteText = prerequisiteText.replace(
    /\btwo\s+of\s+((?:(?:[A-Za-z]+\s+)?\d+[A-Za-z]?\s+and\s+)*(?:[A-Za-z]+\s+)?\d+[A-Za-z]?)\b/gi,
    (_fullMatch, courses: string) => {
      aggregateDescriptions.push(
        `Two of the following courses: ${courses.trim()}`
      );
      return " AGGREGATE_REQUIREMENT ";
    }
  );

  prerequisiteText = prerequisiteText.replace(
    /\bone\s+of\s+((?:(?:[A-Za-z]+\s+)?\d+[A-Za-z]?\s*,\s*)+(?:[A-Za-z]+\s+)?\d+[A-Za-z]?)/gi,
    (_fullMatch, courses: string) => {
      const alternatives = courses
        .split(/\s*,\s*/)
        .map((item) => item.trim());
      return `( ${alternatives.join(" OR ")} )`;
    }
  );

  prerequisiteText = prerequisiteText.replace(
    /\b\d{3}\s*-\s*or\s+\d{3}\s*-\s*level\s+[A-Za-z]+\s+(?:class|course)s?\b/gi,
    (description) => {
      reviewDescriptions.push(
        `Course-level designation requirement: ${description.trim()}`
      );
      return " RELEVANT_BACKGROUND_REVIEW ";
    }
  );

  prerequisiteText = prerequisiteText.replace(
    /\b\d{3}\s*-\s*level\s+[A-Za-z]+\s+(?:class|course)s?\b/gi,
    (description) => {
      reviewDescriptions.push(
        `Course-level designation requirement: ${description.trim()}`
      );
      return " RELEVANT_BACKGROUND_REVIEW ";
    }
  );

  prerequisiteText = prerequisiteText.replace(
    /\b(?:a|an|the)\s+(?=RELEVANT_BACKGROUND_REVIEW\b)/gi,
    ""
  );

  prerequisiteText = prerequisiteText.replace(
    /\b(?:minimum\s+)?(?:cumulative|cum|overall|minimum)?\s*(?:undergraduate\s+)?GPA\s*(?:of|at\s+least|>=|>|:)?\s*\d+(?:\.\d+)?\b/gi,
    (description) => {
      reviewDescriptions.push(
        `GPA requirement: ${description.trim()}`
      );
      return " GPA_REVIEW ";
    }
  );

  prerequisiteText = prerequisiteText.replace(
    /\b(?:minimum\s+)?(?:cumulative|cum|overall)\s+(?:grade\s+point\s+average)\s*(?:of|at\s+least)?\s*\d+(?:\.\d+)?\b/gi,
    (description) => {
      reviewDescriptions.push(
        `GPA requirement: ${description.trim()}`
      );
      return " GPA_REVIEW ";
    }
  );

  prerequisiteText = prerequisiteText.replace(
    /\bAFROTC\s+Field\s+Training\b/gi,
    () => {
      reviewDescriptions.push(
        "Completion of AFROTC Field Training"
      );
      return " AFROTC_FIELD_TRAINING_REVIEW ";
    }
  );

  prerequisiteText = prerequisiteText.replace(
    /\b(?:completion\s+of|completed|must\s+complete|must\s+have\s+completed|required\s+to\s+complete|requires?)\s+([A-Za-z0-9' -]{1,70}?\btraining)\b/gi,
    (_fullMatch, description: string) => {
      reviewDescriptions.push(
        `External training requirement: ${description.trim()}`
      );
      return " EXTERNAL_TRAINING_REVIEW ";
    }
  );

  prerequisiteText = prerequisiteText.replace(
    /\b([A-Za-z][A-Za-z0-9' -]{0,50}\btraining)\b/gi,
    (_fullMatch, description: string) => {
      reviewDescriptions.push(
        `External training requirement: ${description.trim()}`
      );
      return " EXTERNAL_TRAINING_REVIEW ";
    }
  );

  prerequisiteText = prerequisiteText.replace(
    /\b(?:relevant|previous|prior|professional|related)\s+experience(?:\s+in\s+[^,;()]+)?/gi,
    (description) => {
      reviewDescriptions.push(
        `Experience requirement: ${description.trim()}`
      );
      return " EXPERIENCE_REVIEW ";
    }
  );

  const majorDescriptions: string[] = [];
  prerequisiteText = prerequisiteText.replace(
    /\b(?:(?:declared\s+)?(?:(?!(?:and|or|either)\b)[A-Za-z][A-Za-z0-9&'-]*\s+){1,8}(?:majors?|minors?)(?:\s+only)?(?:\s+(?:is\s+)?required)?|(?:majors?|minors?)\s+only)\b/gi,
    (description) => {
      majorDescriptions.push(description.trim());
      return " MAJOR_REVIEW ";
    }
  );

  prerequisiteText = prerequisiteText.replace(
    /\b[A-Za-z]+\s+assessment\s+exam\b/gi,
    (description) => {
      reviewDescriptions.push(
        `Assessment requirement: ${description.trim()}`
      );
      return " ASSESSMENT_REVIEW ";
    }
  );

  prerequisiteText = prerequisiteText.replace(
    /\bproject\s+proposals?\b/gi,
    (description) => {
      reviewDescriptions.push(
        `Project proposal requirement: ${description.trim()}`
      );
      return " PROJECT_REVIEW ";
    }
  );

  prerequisiteText = prerequisiteText.replace(
    /\b(?:junior\s+or\s+senior|junior|senior)\s+(?:standing\s+)?(?:in\s+)?field\s+of\s+study\b/gi,
    (description) => {
      reviewDescriptions.push(
        `Academic standing or field-of-study requirement: ${description.trim()}`
      );
      return " STANDING_REVIEW ";
    }
  );

  prerequisiteText = prerequisiteText.replace(
    /\bfield\s+of\s+study\b/gi,
    () => {
      majorDescriptions.push("Field-of-study requirement");
      return " AND MAJOR_REVIEW ";
    }
  );

  prerequisiteText = prerequisiteText.replace(
    /\bmust\s+have\s+completed\b/gi,
    " "
  );

  prerequisiteText = prerequisiteText
    .replace(/\(\s*or\s+their\s+equivalents?\s*\)/gi, () => {
      reviewDescriptions.push(
        "Equivalent-course requirement; equivalency needs review"
      );
      return " OR RELEVANT_BACKGROUND_REVIEW ";
    })
    .replace(/\(\s*or\s+equivalent\s*\)/gi, () => {
      reviewDescriptions.push(
        "Equivalent-course requirement; equivalency needs review"
      );
      return " OR RELEVANT_BACKGROUND_REVIEW ";
    })
    .replace(/\bor\s+their\s+equivalents?\b/gi, () => {
      reviewDescriptions.push(
        "Equivalent-course requirement; equivalency needs review"
      );
      return " OR RELEVANT_BACKGROUND_REVIEW ";
    })
    .replace(/\bor\s+equivalent\b/gi, () => {
      reviewDescriptions.push(
        "Equivalent-course requirement; equivalency needs review"
      );
      return " OR RELEVANT_BACKGROUND_REVIEW ";
    });

  prerequisiteText = prerequisiteText.replace(
    /\bfor\s+\(([A-Za-z])\)\s+only\b/gi,
    (_fullMatch, restriction: string) => {
      reviewDescriptions.push(
        `Course restriction (${restriction.toUpperCase()} only) needs verification`
      );
      return " AND RELEVANT_BACKGROUND_REVIEW ";
    }
  );

  prerequisiteText = prerequisiteText
    .replace(/\[/g, "(")
    .replace(/\]/g, ")");

  prerequisiteText = prerequisiteText
    .replace(
      /\bany\s+(?:[A-Za-z]+\s+)?110\s*\(\s*alpha\s*\)/gi,
      " ANY_110_ALPHA "
    )
    .replace(
      /\bany\s+[A-Za-z]+\s+ANY_110_ALPHA\b/gi,
      " ANY_110_ALPHA "
    )
    .replace(
      /\bany\s+110\s*\(\s*alpha\s*\)/gi,
      " ANY_110_ALPHA "
    )
    .replace(
      /\b110\s*\(\s*alpha\s*\)/gi,
      " ANY_110_ALPHA "
    );

  prerequisiteText = prerequisiteText.replace(
    /\b(?:[A-Za-z]+\s+)?ANY_110_ALPHA\b/gi,
    () => {
      reviewDescriptions.push(
        "Any-department 110 Alpha course requirement"
      );
      return " RELEVANT_BACKGROUND_REVIEW ";
    }
  );

  prerequisiteText = prerequisiteText.replace(
    /\bany\s+(\d{3})\b/gi,
    (_fullMatch, level: string) => {
      reviewDescriptions.push(
        `Any-department ${level}-level course requirement`
      );
      return " RELEVANT_BACKGROUND_REVIEW ";
    }
  );

  prerequisiteText = prerequisiteText.replace(
    /\b[A-F][+-]?\s*\(\s*not\s+[A-F][+-]?\s*\)\s+or\s+better\s+in\s+/gi,
    ""
  );

  prerequisiteText = prerequisiteText.replace(
    /\b[A-F][+-]?\s+or\s+better\s+in\s+/gi,
    ""
  );

  prerequisiteText = prerequisiteText.replace(
    /\b((?!and\b|or\b)[A-Za-z]{2,6})\s+(\d+[A-Za-z]?)\s+or\s+(\d+[A-Za-z]?)\b/gi,
    "($1 $2 OR $1 $3)"
  );

  prerequisiteText = prerequisiteText.replace(
    /\(?\s*or\s+concurrent\s*\)?/gi,
    " CONCURRENT "
  );

  prerequisiteText = prerequisiteText.replace(
    /\(\s*or\s+([^()]*)\)/gi,
    " OR $1"
  );

  prerequisiteText = prerequisiteText.replace(
    /\bin\s+(?=\d+[A-Za-z]?\b)/gi,
    ""
  );

  prerequisiteText = prerequisiteText
    .replace(
      /\b(?:sophomore|second[\s-]+year)\s+standing(?:\s+or\s+higher)?\b/gi,
      " SOPHOMORE_STANDING "
    )
    .replace(
      /\b(?:junior|third[\s-]+year)\s+standing(?:\s+or\s+higher)?\b/gi,
      " JUNIOR_STANDING "
    )
    .replace(
      /\b(?:senior|fourth[\s-]+year)\s+standing(?:\s+or\s+higher)?\b/gi,
      " SENIOR_STANDING "
    )
    .replace(
      /\bupper\s+division\s+standing\b/gi,
      " JUNIOR_STANDING "
    )
    .replace(
      /\bgraduate\s+(?:standing|status)(?:\s+or\s+higher)?\b/gi,
      " GRADUATE_STANDING "
    );

  prerequisiteText = prerequisiteText.replace(
    /\bgraduating\s+(?=(?:SOPHOMORE|JUNIOR|SENIOR|GRADUATE)_STANDING\b)/gi,
    ""
  );

  prerequisiteText = prerequisiteText.replace(
    /\b((?:SOPHOMORE|JUNIOR|SENIOR|GRADUATE)_STANDING)\s+in\s+[A-Za-z]+\b/gi,
    "$1"
  );

  const approvalDescriptions: string[] = [];
  prerequisiteText = prerequisiteText.replace(
    new RegExp(`${approvalPhrase.source}(?:\\s+(?:is\\s+)?required)?|\\bconsent(?:\\s+(?:is\\s+)?required)?\\b`, "gi"),
    (description) => {
      approvalDescriptions.push(description.trim());
      return " CONSENT ";
    }
  );

  prerequisiteText = prerequisiteText.replace(
    /\bone\s+DH\s+or\s+DL\s+course\b/gi,
    () => {
      reviewDescriptions.push(
        "At least one DH or DL designated course"
      );
      return " DH_OR_DL_REVIEW ";
    }
  );

  prerequisiteText = prerequisiteText.replace(
    /\s*\(?\s*with\s+a\s+minimum\s+grade\s+of\s+[A-F][+-]?\s*\)?/gi,
    " "
  );

  prerequisiteText = prerequisiteText.replace(
    /\b2\(\s*00\b/gi,
    "200"
  );

  prerequisiteText = prerequisiteText.replace(
    /\s+or\s+higher\b/gi,
    ""
  );

  prerequisiteText = prerequisiteText.replace(
    /\band\s+either\s+((?:[A-Za-z]+\s+)?\d+[A-Za-z]?)\s+or\s+((?:[A-Za-z]+\s+)?\d+[A-Za-z]?)/gi,
    " AND ($1 OR $2)"
  );

  prerequisiteText = prerequisiteText.replace(
    /\beither\b/gi,
    " "
  );

  prerequisiteText = prerequisiteText.replace(
    /\b([A-Za-z]+)\s+(\d+[A-Za-z]?)\/(\d+[A-Za-z]?)\b/g,
    "$1 $2 AND $1 $3"
  );

  prerequisiteText = prerequisiteText.replace(
    /\b([A-Za-z]+\s+\d+)\/L\b/gi,
    "$1L"
  );

  prerequisiteText = prerequisiteText.replace(
    /\b(\d+[A-Za-z]?)(\s*\/\s*[A-Za-z]+\s+\d+[A-Za-z]?)+/gi,
    (crossListedCourses) => {
      const courses = crossListedCourses.split(/\s*\/\s*/);
      return `(${courses.join(" OR ")})`;
    }
  );

  prerequisiteText = prerequisiteText.replace(
    /\b([A-Za-z]+)\s*\/\s*([A-Za-z]+)\s+(\d+[A-Za-z]?)\b/gi,
    "($1 $3 OR $2 $3)"
  );

  prerequisiteText = prerequisiteText.replace(
    /\b([A-Za-z]{2,6})\s*\(\s*((?:\d+[A-Za-z]?\s+(?:and|or)\s+)*\d+[A-Za-z]?)\s*\)/gi,
    (_fullMatch, subject: string, contents: string) => {
      const expandedContents = contents.replace(
        /\b(\d+[A-Za-z]?)\b/g,
        `${subject.toUpperCase()} $1`
      );
      return `( ${expandedContents} )`;
    }
  );

  prerequisiteText = prerequisiteText.replace(
    /\bcredit\s+for\s+(\d+[A-Za-z]?)\b/gi,
    (_fullMatch, number: string, offset: number, fullText: string) => {
      const precedingText = fullText.slice(0, offset);
      const subjectPattern = /\b([A-Za-z]{2,6})\s+\d+[A-Za-z]?\b/g;

      let subject = course.subject.toUpperCase();
      let subjectMatch: RegExpExecArray | null;

      while ((subjectMatch = subjectPattern.exec(precedingText))) {
        subject = subjectMatch[1].toUpperCase();
      }

      return `${subject} ${number}`;
    }
  );

  prerequisiteText = prerequisiteText.replace(
    /,\s*(and|or)\b/gi,
    " $1 "
  );

  prerequisiteText = prerequisiteText.replace(/,/g, " AND ");

  prerequisiteText = prerequisiteText.replace(
    /;\s*or\b/gi,
    " OR "
  );

  prerequisiteText = prerequisiteText.replace(/;/g, " AND ");

  prerequisiteText = prerequisiteText.replace(
    /\b(and|or)\s+\1\b/gi,
    "$1"
  );

  prerequisiteText = prerequisiteText.replace(/\s+/g, " ").trim();

  prerequisiteText = prerequisiteText.replace(
    /\s+\b(?:and|or)\b\s*$/i,
    ""
  );

  prerequisiteText = prerequisiteText.replace(
    /\(\s*any\s+alpha\s*\)/gi,
    ""
  );

  prerequisiteText = prerequisiteText.replace(
    /\ba\s+course\s+in\s+introduction\s+to\s+qualitative\s+research\s+methods\b/gi,
    (description) => {
      reviewDescriptions.push(
        `Course subject requirement: ${description.trim()}`
      );
      return " RELEVANT_BACKGROUND_REVIEW ";
    }
  );

  prerequisiteText = prerequisiteText.replace(
    /\bclassified\s+doctoral\s+student\b/gi,
    (description) => {
      reviewDescriptions.push(
        `Academic standing requirement: ${description.trim()}`
      );
      return " RELEVANT_BACKGROUND_REVIEW ";
    }
  );

  prerequisiteText = prerequisiteText.replace(
    /\(\s*with\s+a\s+grade\s+of\s+[A-F][+-]?\s*\)/gi,
    ""
  );

  while (
    (prerequisiteText.match(/\)/g)?.length ?? 0) >
    (prerequisiteText.match(/\(/g)?.length ?? 0)
  ) {
    prerequisiteText = prerequisiteText.replace(/\)(?![\s\S]*\))/g, "");
  }

  if (/^\s*teaching\s+experience\b/i.test(prerequisiteText)) {
    reviewDescriptions.push(
      `Teaching experience and specialization requirement: ${prerequisiteText.trim()}`
    );
    prerequisiteText = "RELEVANT_BACKGROUND_REVIEW";
  }

  if (/\([A-Z]\)\s*audition\b/i.test(prerequisiteText)) {
    reviewDescriptions.push(
      `Audition requirement: ${prerequisiteText.trim()}`
    );
    prerequisiteText = "RELEVANT_BACKGROUND_REVIEW";
  }

  if (hasFollowingGroup && prerequisiteText.includes("(")) {
    prerequisiteText = `${prerequisiteText} )`;
  }

  if (!prerequisiteText) {
    return combine("AND", [...prefixRequirements, { type: "REVIEW", description: "The prerequisite label has no interpretable requirement." }]);
  }

  try {
    const parsedRequirement = parsePeggy(prerequisiteText, {});

    const reviewFallbacks: Record<string, string> = {
      EXTERNAL_TRAINING_REVIEW: "External training requirement",
      EXPERIENCE_REVIEW: "Experience requirement",
      MAJOR_REVIEW: "Major requirement",
      RELEVANT_BACKGROUND_REVIEW:
        "Relevant background requirement",
      WAVEGUIDE_FAMILIARITY_REVIEW:
        "Familiarity with waveguides or waveguide theory",
      AFROTC_FIELD_TRAINING_REVIEW:
        "Completion of AFROTC Field Training",
      DH_OR_DL_REVIEW:
        "At least one DH or DL designated course",
      GPA_REVIEW: "GPA requirement",
      ASSESSMENT_REVIEW: "Assessment exam requirement",
      PROJECT_REVIEW: "Project proposal requirement",
      LEVEL_COURSE_REVIEW:
        "Course-level designation requirement",
      STANDING_REVIEW:
        "Academic standing or field-of-study requirement",
    };

    let approvalIndex = 0;
    let majorIndex = 0;
    let reviewIndex = 0;
    let aggregateIndex = 0;

    function findLastCourseSubject(
      node: Prerequisite
    ): string | null {
      if (node.type === "COURSE") {
        return node.subject || null;
      }

      if (node.type === "AND" || node.type === "OR") {
        for (
          let i = node.requirements.length - 1;
          i >= 0;
          i--
        ) {
          const subject = findLastCourseSubject(
            node.requirements[i]
          );

          if (subject) {
            return subject;
          }
        }
      }

      if (node.type === "CONCURRENT") {
        return findLastCourseSubject(node.requirement);
      }

      return null;
    }

    function finalize(
      node: Prerequisite,
      inheritedSubject: string
    ): Prerequisite {
      switch (node.type) {
        case "COURSE": {
          const subject = node.subject
            ? node.subject.toUpperCase()
            : inheritedSubject;

          const courseNumber = node.courseNumber.toUpperCase();

          const gradeRequirement = minimumGrades.find(
            (requirement) =>
              requirement.courseNumber === courseNumber &&
              (!requirement.subject || requirement.subject === subject)
          );

          return {
            ...node,
            subject,
            courseNumber,
            ...(gradeRequirement
              ? { minimumGrade: gradeRequirement.grade }
              : {}),
          };
        }

        case "AND": {
          return {
            ...node,
            requirements: node.requirements.map((requirement) =>
              finalize(requirement, inheritedSubject)
            ),
          };
        }

        case "OR": {
          let currentSubject = inheritedSubject;

          const requirements = node.requirements.map((requirement) => {
            const finalized = finalize(
              requirement,
              currentSubject
            );

            const lastSubject =
              findLastCourseSubject(finalized);

            if (lastSubject) {
              currentSubject = lastSubject;
            }

            return finalized;
          });

          return {
            ...node,
            requirements,
          };
        }

        case "CONCURRENT":
          return {
            ...node,
            requirement: finalize(
              node.requirement,
              inheritedSubject
            ),
          };

        case "CONSENT": {
          const description = approvalDescriptions[approvalIndex++];
          return description && !/^consent$/i.test(description) ? { ...node, description } : node;
        }

        case "REVIEW": {
          const marker = node.description.toUpperCase();

          if (marker === "AGGREGATE COURSE REQUIREMENT") {
            return {
              type: "REVIEW",
              description:
                aggregateDescriptions[aggregateIndex++] ??
                "Aggregate course requirement",
            };
          }

          if (marker === "MAJOR_REVIEW") {
            return { type: "REVIEW", description: majorDescriptions[majorIndex++] ?? "Major or minor requirement" };
          }

          if (reviewFallbacks[marker]) {
            return {
              type: "REVIEW",
              description:
                reviewDescriptions[reviewIndex++] ??
                reviewFallbacks[marker],
            };
          }

          return node;
        }

        default:
          return node;
      }
    }

    const finalizedRequirement = finalize(
      parsedRequirement,
      course.subject.toUpperCase()
    );

    if (prefixRequirements.length > 0) {
      return combine("AND", [
        ...prefixRequirements,
        finalizedRequirement,
      ]);
    }

    return finalizedRequirement;
  } catch {
    const reviewRequirement: Prerequisite = {
      type: "REVIEW",
      description: `Unable to automatically interpret prerequisite: ${match[1].trim()}`,
    };

    if (prefixRequirements.length > 0) {
      return combine("AND", [
        ...prefixRequirements,
        reviewRequirement,
      ]);
    }

    return reviewRequirement;
  }
}

export function parsePrerequisites(
  course: CourseInfo
): Prerequisite | null {
  const description = course.description ?? "";

  const corequisiteMatch = description.match(
    /\bco[- ]?requisites?\s*:\s*([\s\S]*?)(?=\.\s|\.?$)/i
  );

  const prerequisiteDescription = corequisiteMatch
    ? description.replace(corequisiteMatch[0], " ")
    : description;

  const prerequisite = parsePrerequisiteDescription({
    ...course,
    description: prerequisiteDescription,
  });

  if (!corequisiteMatch) {
    return prerequisite;
  }

  const corequisiteText = corequisiteMatch[1].trim();
  const corequisiteLabel = /^\d{3}[A-Z]?$/i.test(corequisiteText)
    ? `${course.subject.toUpperCase()} ${corequisiteText}`
    : corequisiteText;

  const corequisite: Prerequisite = {
    type: "COREQUISITE",
    description: corequisiteText
      ? `Must be taken in the same semester: ${corequisiteLabel}`
      : "A corequisite must be taken in the same semester",
  };

  if (!prerequisite) {
    return corequisite;
  }

  return {
    type: "AND",
    requirements: [prerequisite, corequisite],
  };
}
