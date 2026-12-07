
import { parse as parsePeggy } from "./generatedPrerequisiteParser";

export type Prerequisite =
  | {
      type: "COURSE";
      subject: string;
      courseNumber: string;
    }
  | {
      type: "AND" | "OR";
      requirements: Prerequisite[];
    }
  | {
      type: "CONSENT";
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

export function parsePrerequisites(
  course: CourseInfo
): Prerequisite | null {
  const description = course.description ?? "";

  // Explicitly recognize courses that have no listed prerequisites.
  if (
    /\bno\s+prerequisites?\s+(?:are\s+)?listed\b/i.test(description)
  ) {
    return { type: "NO_REQUIREMENT" };
  }

  if (!description.trim()) {
    return { type: "NO_REQUIREMENT" };
  }

  // Extract only the actual prerequisite section.
  const match = description.match(
    /\b(?:Pre|Prerequisites?):\s*([\s\S]*?)(?=\.\s|\.?$)/i
  );

  const textBeforePrerequisites = match
    ? description.slice(0, match.index ?? 0)
    : description;

  const prefixRequirements: Prerequisite[] = [];

  // Detect standing requirements before the prerequisite section.
  const standingRegex =
    /\b(sophomore|second[\s-]+year|junior|third[\s-]+year|senior|fourth[\s-]+year|graduate)\s+standing(?:\s+or\s+higher)?\b/gi;

  let standingMatch: RegExpExecArray | null;

  while ((standingMatch = standingRegex.exec(textBeforePrerequisites))) {
    const standing = standingMatch[1].toLowerCase();

    let level:
      | "SOPHOMORE"
      | "JUNIOR"
      | "SENIOR"
      | "GRADUATE";

    if (
      standing === "sophomore" ||
      /^second[\s-]+year$/.test(standing)
    ) {
      level = "SOPHOMORE";
    } else if (
      standing === "junior" ||
      /^third[\s-]+year$/.test(standing)
    ) {
      level = "JUNIOR";
    } else if (
      standing === "senior" ||
      /^fourth[\s-]+year$/.test(standing)
    ) {
      level = "SENIOR";
    } else {
      level = "GRADUATE";
    }

    prefixRequirements.push({
      type: "STANDING",
      level,
    });
  }

  // Detect major restrictions before the prerequisite section.
  const majorRegex =
    /\b([A-Za-z][A-Za-z &'-]*?)\s+majors?\s+only\b/gi;

  let majorMatch: RegExpExecArray | null;

  while ((majorMatch = majorRegex.exec(textBeforePrerequisites))) {
    prefixRequirements.push({
      type: "REVIEW",
      description: `${majorMatch[1].trim()} majors only`,
    });
  }

  if (!match) {
    // No prerequisite section means there is no prerequisite
    // expression to parse. Recognized restrictions are preserved.
    return prefixRequirements.length > 0
      ? combine("AND", prefixRequirements)
      : { type: "NO_REQUIREMENT" };
  }

  let prerequisiteText = match[1].trim();

  // Recognize courses that explicitly have no prerequisites.
  if (
    /^(?:none|no prerequisites?|no prerequisite requirements?|not applicable|n\/a|na|none required|no requirements?)\.?$/i.test(
      prerequisiteText
    )
  ) {
    return prefixRequirements.length > 0
      ? combine("AND", prefixRequirements)
      : { type: "NO_REQUIREMENT" };
  }

  // Remove cross-listed course metadata that is not part of the prerequisite.
  prerequisiteText = prerequisiteText.replace(
    /\.?\s*\(?\s*Cross-listed\s+as\b[\s\S]*$/i,
    ""
  );

  // Normalize cross-listed courses immediately.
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

  // Recommended courses are not mandatory prerequisites.
  if (/^Recommended\s*:/i.test(prerequisiteText)) {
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

  // NOTE: FW is intentionally not treated as a prerequisite.
  // It is a catalog designation, not a course requirement.

  // A designated-category requirement such as "one ENG DL course"
  // cannot be matched to a specific course in the transcript.
  prerequisiteText = prerequisiteText.replace(
    /\bone\s+([A-Za-z]{2,6})\s+DL\s+courses?\b/gi,
    (_fullMatch, subject: string) => {
      reviewDescriptions.push(
        `${subject.toUpperCase()} DL course requirement`
      );
      return " RELEVANT_BACKGROUND_REVIEW ";
    }
  );

  // Remove introductory wording before lists of required courses.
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

  // High-school coursework requirements need human review.
  prerequisiteText = prerequisiteText.replace(
    /\b(?:two|three|four|\d+)\s+years?\s+(?:of\s+)?high[\s-]+school\b[^,;()]*/gi,
    (description) => {
      reviewDescriptions.push(
        `High-school coursework requirement: ${description.trim()}`
      );
      return " RELEVANT_BACKGROUND_REVIEW ";
    }
  );

  // Biological science background requirements.
  prerequisiteText = prerequisiteText.replace(
    /\bone semester of biological science\b/gi,
    () => {
      reviewDescriptions.push(
        "One semester of biological science"
      );
      return " RELEVANT_BACKGROUND_REVIEW ";
    }
  );

  // Other qualitative background requirements.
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

  // Credit-standing requirements cannot be verified by checking
  // individual prerequisite courses.
  prerequisiteText = prerequisiteText.replace(
    /\b\d+\s+or\s+more\s+credits?\b/gi,
    (description) => {
      reviewDescriptions.push(
        `Credit-standing requirement: ${description.trim()}`
      );
      return " RELEVANT_BACKGROUND_REVIEW ";
    }
  );

  // Special program designations such as "COMG GTA".
  prerequisiteText = prerequisiteText.replace(
    /\b([A-Za-z]{2,6})\s+GTA\b/gi,
    (_fullMatch, subject: string) => {
      reviewDescriptions.push(
        `${subject.toUpperCase()} GTA program requirement`
      );
      return " RELEVANT_BACKGROUND_REVIEW ";
    }
  );

  // Departmental approval cannot be verified from transcript history.
  prerequisiteText = prerequisiteText.replace(
    /\bdepartmental\s+approval\b/gi,
    (description) => {
      reviewDescriptions.push(
        `Departmental approval requirement: ${description.trim()}`
      );
      return " RELEVANT_BACKGROUND_REVIEW ";
    }
  );

  // Knowledge requirements cannot be verified from course history.
  prerequisiteText = prerequisiteText.replace(
    /\bknowledge\s+of\s+[^,;.]*(?:\s+desirable)?/gi,
    (description) => {
      reviewDescriptions.push(
        `Knowledge requirement: ${description.trim()}`
      );
      return " RELEVANT_BACKGROUND_REVIEW ";
    }
  );

  // Placement tests cannot be verified from course history.
  prerequisiteText = prerequisiteText.replace(
    /\bplacement\s+test\b/gi,
    (description) => {
      reviewDescriptions.push(
        `Placement requirement: ${description.trim()}`
      );
      return " RELEVANT_BACKGROUND_REVIEW ";
    }
  );

  // Specialized requirements such as "643 for (B) and (E)".
  if (/^\s*\d+\s+for\s+\([^)]+\)/i.test(prerequisiteText)) {
    reviewDescriptions.push(
      `Specialized prerequisite requirement: ${prerequisiteText.trim()}`
    );
    prerequisiteText = " RELEVANT_BACKGROUND_REVIEW ";
  }

  // Requirements for completing core courses.
  prerequisiteText = prerequisiteText.replace(
    /\b(?:all\s+(?:of\s+the\s+)?)?(?:(?:MBA\s+)?core\s+courses?)\s+(?:(?:completed|taken\s+concurrently)(?:\s+or\s+)?)*(?:completed|taken\s+concurrently)?/gi,
    (description) => {
      reviewDescriptions.push(
        `Core-course requirement: ${description.trim()}`
      );
      return " RELEVANT_BACKGROUND_REVIEW ";
    }
  );

  // Requirements for a specific number of elective credits.
  prerequisiteText = prerequisiteText.replace(
    /\bat\s+least\s+\d+\s+credits?\s+of\s+(?:MBA\s+)?electives?\b/gi,
    (description) => {
      reviewDescriptions.push(
        `Elective-credit requirement: ${description.trim()}`
      );
      return " RELEVANT_BACKGROUND_REVIEW ";
    }
  );

  // Student status or enrollment in a particular program.
  prerequisiteText = prerequisiteText.replace(
    /\bstudent\s+status\s+in\s+[^,;()]+/gi,
    (description) => {
      reviewDescriptions.push(
        `Student or program status requirement: ${description.trim()}`
      );
      return " RELEVANT_BACKGROUND_REVIEW ";
    }
  );

  // Handle aggregate requirements with instructor consent.
  prerequisiteText = prerequisiteText.replace(
    /\bat\s+least\s+one\s+course\s+in\s+([A-Za-z]+(?:\s+or\s+[A-Za-z]+)*)\s+or\s+consent\s+by\s+instructor\b/gi,
    (_fullMatch, subjects: string) => {
      aggregateDescriptions.push(
        `At least one course in ${subjects
          .split(/\s+or\s+/i)
          .map((subject) => subject.toUpperCase())
          .join(" OR ")}`
      );
      return " AGGREGATE_REQUIREMENT OR CONSENT ";
    }
  );

  // Handle aggregate requirements without instructor consent.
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

  // Handle requirements such as "at least two 300-level ICS courses".
  prerequisiteText = prerequisiteText.replace(
    /\b(?:at\s+least\s+)?two\s+(\d{3})[- ]level\s+([A-Za-z]+)\s+(?:classes|courses)\b/gi,
    (_fullMatch, level: string, subject: string) => {
      aggregateDescriptions.push(
        `At least two ${level}-level ${subject.toUpperCase()} classes`
      );
      return " AGGREGATE_REQUIREMENT ";
    }
  );

  // Handle requirements such as "two of 215 AND 217 AND 218".
  prerequisiteText = prerequisiteText.replace(
    /\btwo\s+of\s+((?:(?:[A-Za-z]+\s+)?\d+[A-Za-z]?\s+and\s+)*(?:[A-Za-z]+\s+)?\d+[A-Za-z]?)\b/gi,
    (_fullMatch, courses: string) => {
      aggregateDescriptions.push(
        `Two of the following courses: ${courses.trim()}`
      );
      return " AGGREGATE_REQUIREMENT ";
    }
  );

  // Handle "one of" followed by a comma-separated course list.
  prerequisiteText = prerequisiteText.replace(
    /\bone\s+of\s+((?:(?:[A-Za-z]+\s+)?\d+[A-Za-z]?\s*,\s*)+(?:[A-Za-z]+\s+)?\d+[A-Za-z]?)/gi,
    (_fullMatch, courses: string) => {
      const alternatives = courses
        .split(/\s*,\s*/)
        .map((item) => item.trim());
      return `( ${alternatives.join(" OR ")} )`;
    }
  );

  // Handle course-level designation requirements.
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

  // Remove articles left before review markers.
  prerequisiteText = prerequisiteText.replace(
    /\b(?:a|an|the)\s+(?=RELEVANT_BACKGROUND_REVIEW\b)/gi,
    ""
  );

  // Handle GPA requirements.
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

  // Handle AFROTC Field Training.
  prerequisiteText = prerequisiteText.replace(
    /\bAFROTC\s+Field\s+Training\b/gi,
    () => {
      reviewDescriptions.push(
        "Completion of AFROTC Field Training"
      );
      return " AFROTC_FIELD_TRAINING_REVIEW ";
    }
  );

  // Handle external training requirements.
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

  // Handle professional or specialized experience requirements.
  prerequisiteText = prerequisiteText.replace(
    /\b(?:relevant|previous|prior|professional|related)\s+experience(?:\s+in\s+[^,;()]+)?/gi,
    (description) => {
      reviewDescriptions.push(
        `Experience requirement: ${description.trim()}`
      );
      return " EXPERIENCE_REVIEW ";
    }
  );

  // Handle major requirements in the prerequisite section.
  prerequisiteText = prerequisiteText.replace(
    /\b([A-Za-z][A-Za-z0-9&'-]*)\s+majors?\s+only\b/gi,
    (_fullMatch, major: string) => {
      reviewDescriptions.push(
        `${major.trim()} major requirement`
      );
      return " MAJOR_REVIEW ";
    }
  );

  prerequisiteText = prerequisiteText.replace(
    /\b([A-Za-z][A-Za-z0-9&'-]*)\s+major\b/gi,
    (_fullMatch, major: string) => {
      reviewDescriptions.push(
        `${major.trim()} major requirement`
      );
      return " MAJOR_REVIEW ";
    }
  );

  // Handle assessment exams.
  prerequisiteText = prerequisiteText.replace(
    /\b[A-Za-z]+\s+assessment\s+exam\b/gi,
    (description) => {
      reviewDescriptions.push(
        `Assessment requirement: ${description.trim()}`
      );
      return " ASSESSMENT_REVIEW ";
    }
  );

  // Handle project proposal requirements.
  prerequisiteText = prerequisiteText.replace(
    /\bproject\s+proposals?\b/gi,
    (description) => {
      reviewDescriptions.push(
        `Project proposal requirement: ${description.trim()}`
      );
      return " PROJECT_REVIEW ";
    }
  );

  // Handle academic standing or field-of-study requirements.
  prerequisiteText = prerequisiteText.replace(
    /\b(?:junior\s+or\s+senior|junior|senior)\s+(?:standing\s+)?(?:in\s+)?field\s+of\s+study\b/gi,
    (description) => {
      reviewDescriptions.push(
        `Academic standing or field-of-study requirement: ${description.trim()}`
      );
      return " STANDING_REVIEW ";
    }
  );

  // Field-of-study wording by itself needs review.
  prerequisiteText = prerequisiteText.replace(
    /\bfield\s+of\s+study\b/gi,
    () => {
      reviewDescriptions.push("Field-of-study requirement");
      return " AND MAJOR_REVIEW ";
    }
  );

  // Remove "must have completed" without removing the course.
  prerequisiteText = prerequisiteText.replace(
    /\bmust\s+have\s+completed\b/gi,
    " "
  );

  // Equivalency cannot be determined automatically.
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

  // Handle course restrictions such as "RE 300 for (R) only".
  prerequisiteText = prerequisiteText.replace(
    /\bfor\s+\(([A-Za-z])\)\s+only\b/gi,
    (_fullMatch, restriction: string) => {
      reviewDescriptions.push(
        `Course restriction (${restriction.toUpperCase()} only) needs verification`
      );
      return " AND RELEVANT_BACKGROUND_REVIEW ";
    }
  );

  // Remove brackets by converting them to parentheses.
  prerequisiteText = prerequisiteText
    .replace(/\[/g, "(")
    .replace(/\]/g, ")");

  // Normalize special course descriptions.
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

  // "Any 215" means a course at that level from any department.
  prerequisiteText = prerequisiteText.replace(
    /\bany\s+(\d{3})\b/gi,
    (_fullMatch, level: string) => {
      reviewDescriptions.push(
        `Any-department ${level}-level course requirement`
      );
      return " RELEVANT_BACKGROUND_REVIEW ";
    }
  );

  // Remove introductory minimum-grade wording while retaining course numbers.
  prerequisiteText = prerequisiteText.replace(
    /\b[A-F][+-]?\s*\(\s*not\s+[A-F][+-]?\s*\)\s+or\s+better\s+in\s+/gi,
    ""
  );

  prerequisiteText = prerequisiteText.replace(
    /\b[A-F][+-]?\s+or\s+better\s+in\s+/gi,
    ""
  );

  // Expand abbreviated course alternatives such as "MATH 242 or 252A".
  prerequisiteText = prerequisiteText.replace(
    /\b([A-Za-z]{2,6})\s+(\d+[A-Za-z]?)\s+or\s+(\d+[A-Za-z]?)\b/gi,
    "($1 $2 OR $1 $3)"
  );

  // Remove parentheses around optional "or" groups.
  prerequisiteText = prerequisiteText.replace(
    /\(\s*or\s+([^()]*)\)/gi,
    " OR $1"
  );

  // Remove "in" when it directly precedes a course number.
  prerequisiteText = prerequisiteText.replace(
    /\bin\s+(?=\d+[A-Za-z]?\b)/gi,
    ""
  );

  // Handle "or concurrent", "(or concurrent)", and incomplete parentheses.
  prerequisiteText = prerequisiteText.replace(
    /\(?\s*or\s+concurrent\s*\)?/gi,
    " CONCURRENT "
  );

  // Normalize academic standing.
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

  // Normalize instructor, department head, and department permission.
  prerequisiteText = prerequisiteText.replace(
    /\b(?:instructor(?:'s)?\s+(?:approval|permission|consent)|consent\s+(?:by|of)\s+instructor|department\s+head(?:'s)?\s+(?:approval|permission|consent)|head\s+of\s+department(?:'s)?\s+(?:approval|permission|consent)|approval\s+(?:by|of)\s+(?:the\s+)?(?:department\s+head|head\s+of\s+department)|consent\s+DP)\b/gi,
    " CONSENT "
  );

  // Handle DH or DL requirements.
  prerequisiteText = prerequisiteText.replace(
    /\bone\s+DH\s+or\s+DL\s+course\b/gi,
    () => {
      reviewDescriptions.push(
        "At least one DH or DL designated course"
      );
      return " DH_OR_DL_REVIEW ";
    }
  );

  // Remove minimum-grade descriptions.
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

  // Handle "and either X or Y" as a grouped OR requirement.
  prerequisiteText = prerequisiteText.replace(
    /\band\s+either\s+((?:[A-Za-z]+\s+)?\d+[A-Za-z]?)\s+or\s+((?:[A-Za-z]+\s+)?\d+[A-Za-z]?)/gi,
    " AND ($1 OR $2)"
  );

  prerequisiteText = prerequisiteText.replace(
    /\beither\b/gi,
    " "
  );

  // Convert paired course numbers into AND requirements.
  prerequisiteText = prerequisiteText.replace(
    /\b([A-Za-z]+)\s+(\d+[A-Za-z]?)\/(\d+[A-Za-z]?)\b/g,
    "$1 $2 AND $1 $3"
  );

  // Normalize course numbers written with /L.
  prerequisiteText = prerequisiteText.replace(
    /\b([A-Za-z]+\s+\d+)\/L\b/gi,
    "$1L"
  );

  // Handle cross-listed courses where the first course omits its subject.
  prerequisiteText = prerequisiteText.replace(
    /\b(\d+[A-Za-z]?)(\s*\/\s*[A-Za-z]+\s+\d+[A-Za-z]?)+/gi,
    (crossListedCourses) => {
      const courses = crossListedCourses.split(/\s*\/\s*/);
      return `(${courses.join(" OR ")})`;
    }
  );

  // Convert slash-separated subject alternatives into OR requirements.
  prerequisiteText = prerequisiteText.replace(
    /\b([A-Za-z]+)\s*\/\s*([A-Za-z]+)\s+(\d+[A-Za-z]?)\b/gi,
    "($1 $3 OR $2 $3)"
  );

  // Expand a subject followed by a parenthesized course list.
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

  // Handle "credit for 465L".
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

  // Normalize commas and semicolons.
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

  // Remove "(any alpha)" qualifiers from course numbers.
  prerequisiteText = prerequisiteText.replace(
    /\(\s*any\s+alpha\s*\)/gi,
    ""
  );

  // Handle descriptions of courses that aren't identified by a course number.
  prerequisiteText = prerequisiteText.replace(
    /\ba\s+course\s+in\s+introduction\s+to\s+qualitative\s+research\s+methods\b/gi,
    (description) => {
      reviewDescriptions.push(
        `Course subject requirement: ${description.trim()}`
      );
      return " RELEVANT_BACKGROUND_REVIEW ";
    }
  );

  // Handle classified doctoral student requirements.
  prerequisiteText = prerequisiteText.replace(
    /\bclassified\s+doctoral\s+student\b/gi,
    (description) => {
      reviewDescriptions.push(
        `Academic standing requirement: ${description.trim()}`
      );
      return " RELEVANT_BACKGROUND_REVIEW ";
    }
  );

  // Remove parenthetical minimum-grade descriptions.
  prerequisiteText = prerequisiteText.replace(
    /\(\s*with\s+a\s+grade\s+of\s+[A-F][+-]?\s*\)/gi,
    ""
  );

  // Remove unmatched closing parentheses left behind by text normalization.
  while (
    (prerequisiteText.match(/\)/g)?.length ?? 0) >
    (prerequisiteText.match(/\(/g)?.length ?? 0)
  ) {
    prerequisiteText = prerequisiteText.replace(/\)(?![\s\S]*\))/g, "");
  }

  // Teaching experience and specialization requirements need human review.
  if (/^\s*teaching\s+experience\b/i.test(prerequisiteText)) {
    reviewDescriptions.push(
      `Teaching experience and specialization requirement: ${prerequisiteText.trim()}`
    );
    prerequisiteText = "RELEVANT_BACKGROUND_REVIEW";
  }

  // Handle labeled requirements such as audition requirements.
  if (/\([A-Z]\)\s*audition\b/i.test(prerequisiteText)) {
    reviewDescriptions.push(
      `Audition requirement: ${prerequisiteText.trim()}`
    );
    prerequisiteText = "RELEVANT_BACKGROUND_REVIEW";
  }

  // Close the group introduced by "one of the following:".
  if (hasFollowingGroup && prerequisiteText.includes("(")) {
    prerequisiteText = `${prerequisiteText} )`;
  }

  if (!prerequisiteText) {
    return prefixRequirements.length > 0
      ? combine("AND", prefixRequirements)
      : { type: "NO_REQUIREMENT" };
  }

  // Peggy parses the normalized expression into the prerequisite AST.
  try {
    const parsedRequirement = parsePeggy(prerequisiteText);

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

    let reviewIndex = 0;
    let aggregateIndex = 0;

    function finalize(
      node: Prerequisite,
      inheritedSubject: string
    ): Prerequisite {
      switch (node.type) {
        case "COURSE": {
          const subject = node.subject
            ? node.subject.toUpperCase()
            : inheritedSubject;

          return {
            ...node,
            subject,
            courseNumber: node.courseNumber.toUpperCase(),
          };
        }

        case "AND":
        case "OR": {
          let currentSubject = inheritedSubject;

          const requirements = node.requirements.map((requirement) => {
            if (requirement.type === "COURSE") {
              const finalizedCourse = finalize(
                requirement,
                currentSubject
              );

              if (finalizedCourse.type === "COURSE") {
                currentSubject = finalizedCourse.subject;
              }

              return finalizedCourse;
            }

            return finalize(requirement, currentSubject);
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
      description: `Unable to automatically interpret prerequisite: ${prerequisiteText}`,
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
