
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

function parsePrerequisiteDescription(
  course: CourseInfo
): Prerequisite | null {
  const description = course.description ?? "";

  if (
    /\bno\s+prerequisites?\s+(?:are\s+)?listed\b/i.test(description)
  ) {
    return { type: "NO_REQUIREMENT" };
  }

  if (!description.trim()) {
    return { type: "NO_REQUIREMENT" };
  }

  const match = description.match(
    /\b(?:Pre|Prerequisites?):\s*([\s\S]*?)(?=\.\s|\.?$)/i
  );

  const textBeforePrerequisites = match
    ? description.slice(0, match.index ?? 0)
    : description;

  const prefixRequirements: Prerequisite[] = [];

  if (
    /\binstructor\s+consent\s+required\b|\bconsent\s+required\b|\binstructor(?:'s)?\s+(?:approval|permission)\s+required\b/i.test(
      textBeforePrerequisites
    )
  ) {
    prefixRequirements.push({ type: "CONSENT" });
  }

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
    return prefixRequirements.length > 0
      ? combine("AND", prefixRequirements)
      : { type: "NO_REQUIREMENT" };
  }

  let prerequisiteText = match[1].trim();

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
    /^(?:none|no prerequisites?|no prerequisite requirements?|not applicable|n\/a|na|none required|no requirements?)\.?$/i.test(
      prerequisiteText
    )
  ) {
    return prefixRequirements.length > 0
      ? combine("AND", prefixRequirements)
      : { type: "NO_REQUIREMENT" };
  }

  prerequisiteText = prerequisiteText.replace(
    /\.?\s*\(?\s*Cross-listed\s+as\b[\s\S]*$/i,
    ""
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
    /\bdepartmental\s+approval\b/gi,
    (description) => {
      reviewDescriptions.push(
        `Departmental approval requirement: ${description.trim()}`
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
      return " AGGREGATE_REQUIREMENT OR CONSENT ";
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
      reviewDescriptions.push("Field-of-study requirement");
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

  prerequisiteText = prerequisiteText.replace(
    /\b(?:instructor(?:'s)?\s+(?:approval|permission|consent)|consent\s+(?:by|of)\s+instructor|department\s+head(?:'s)?\s+(?:approval|permission|consent)|head\s+of\s+department(?:'s)?\s+(?:approval|permission|consent)|approval\s+(?:by|of)\s+(?:the\s+)?(?:department\s+head|head\s+of\s+department)|consent\s+DP)\b/gi,
    " CONSENT "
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
    return prefixRequirements.length > 0
      ? combine("AND", prefixRequirements)
      : { type: "NO_REQUIREMENT" };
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
