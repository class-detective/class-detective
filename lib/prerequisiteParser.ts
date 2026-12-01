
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

function tokenize(text: string): string[] {
  const pattern =
    /\b(?:and|or|consent)\b|ANY_110_ALPHA|AGGREGATE_REQUIREMENT|RELEVANT_BACKGROUND_REVIEW|WAVEGUIDE_FAMILIARITY_REVIEW|AFROTC_FIELD_TRAINING_REVIEW|DH_OR_DL_REVIEW|SOPHOMORE_STANDING|JUNIOR_STANDING|SENIOR_STANDING|GRADUATE_STANDING|CONCURRENT|[A-Za-z]+\s*\d+[A-Za-z]?|\d+[A-Za-z]?|[A-Za-z_]+|[()]/gi;

  return (text.match(pattern) || []).map((token) => token.trim());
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

function removeUnmatchedClosingParentheses(text: string): string {
  let result = "";
  let openCount = 0;

  for (const character of text) {
    if (character === "(") {
      openCount++;
      result += character;
    } else if (character === ")") {
      if (openCount > 0) {
        openCount--;
        result += character;
      }
    } else {
      result += character;
    }
  }

  return result;
}

export function parsePrerequisites(
  course: CourseInfo
): Prerequisite | null {
  const description = course.description;

  if (!description?.trim()) {
    return null;
  }

  // Extract the prerequisite section.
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

    let level: "SOPHOMORE" | "JUNIOR" | "SENIOR" | "GRADUATE";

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
    return prefixRequirements.length > 0
      ? combine("AND", prefixRequirements)
      : null;
  }

  let prerequisiteText = match[1].trim();

  // Remove trailing logical operators with no requirement after them.
  // Example: "graduate standing, or" becomes "graduate standing".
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

  // Handle a list of courses that are recommended but not required.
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

  // Handle aggregate requirements with instructor consent.
  prerequisiteText = prerequisiteText.replace(
    /\bat\s+least\s+one\s+course\s+in\s+([A-Za-z]+(?:\s+or\s+[A-Za-z]+)*?)\s+or\s+consent\s+by\s+instructor\b/gi,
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

  // Remove descriptive wording that does not change prerequisite logic.
  prerequisiteText = prerequisiteText.replace(
    /\bmust\s+have\s+completed\b/gi,
    " "
  );

  // Remove "(or equivalent)" because it qualifies the preceding course.
  prerequisiteText = prerequisiteText.replace(
    /\(\s*or\s+equivalent\s*\)/gi,
    " "
  );

  // Normalize square brackets into parentheses.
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

  // Handle "or concurrent" wording.
  prerequisiteText = prerequisiteText.replace(
    /\(\s*or\s+concurrent\s*\)/gi,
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

  // Remove department qualifiers attached to standing.
  prerequisiteText = prerequisiteText.replace(
    /\b((?:SOPHOMORE|JUNIOR|SENIOR|GRADUATE)_STANDING)\s+in\s+[A-Za-z]+\b/gi,
    "$1"
  );

  // Normalize instructor approval and consent phrases.
  prerequisiteText = prerequisiteText.replace(
    /\b(?:instructor(?:'s)?\s+(?:approval|permission|consent)|consent\s+(?:by|of)\s+instructor)\b/gi,
    " CONSENT "
  );

  // Handle qualitative background requirements.
  prerequisiteText = prerequisiteText.replace(
    /\brelevant\s+background\s+in\s+anthropology\s+or\s+related\s+field\b/gi,
    " RELEVANT_BACKGROUND_REVIEW "
  );

  // Handle qualitative waveguide familiarity requirements.
  prerequisiteText = prerequisiteText.replace(
    /\bfamiliarity\s+with\s+waveguides?\s+or\s+waveguide\s+theory\b/gi,
    " WAVEGUIDE_FAMILIARITY_REVIEW "
  );

  // Handle AFROTC Field Training.
  prerequisiteText = prerequisiteText.replace(
    /\bAFROTC\s+Field\s+Training\b/gi,
    " AFROTC_FIELD_TRAINING_REVIEW "
  );

  // Handle DH or DL course attribute requirements.
  prerequisiteText = prerequisiteText.replace(
    /\bone\s+DH\s+or\s+DL\s+course\b/gi,
    " DH_OR_DL_REVIEW "
  );

  // Remove minimum-grade descriptions.
  prerequisiteText = prerequisiteText.replace(
    /\s*\(?\s*with\s+a\s+minimum\s+grade\s+of\s+[A-F][+-]?\s*\)?/gi,
    " "
  );

  // Correct malformed course-number formatting.
  prerequisiteText = prerequisiteText.replace(
    /\b2\(\s*00\b/gi,
    "200"
  );

  // Remove "or higher" qualifiers.
  prerequisiteText = prerequisiteText.replace(
    /\s+or\s+higher\b/gi,
    ""
  );

  // Handle "and either X or Y" as a grouped OR requirement.
  prerequisiteText = prerequisiteText.replace(
    /\band\s+either\s+((?:[A-Za-z]+\s+)?\d+[A-Za-z]?)\s+or\s+((?:[A-Za-z]+\s+)?\d+[A-Za-z]?)/gi,
    " AND ($1 OR $2)"
  );

  // Remove any remaining standalone "either" wording.
  prerequisiteText = prerequisiteText.replace(
    /\beither\b/gi,
    " "
  );

  // Convert paired course numbers into AND requirements.
  prerequisiteText = prerequisiteText.replace(
    /\b([A-Za-z]+)\s+(\d+[A-Za-z]?)\/(\d+[A-Za-z]?)\b/gi,
    "$1 $2 AND $1 $3"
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

  // Normalize commas and semicolons carefully.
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

  // Remove duplicated adjacent logical operators.
  prerequisiteText = prerequisiteText.replace(
    /\b(and|or)\s+\1\b/gi,
    "$1"
  );

  // Normalize whitespace.
  prerequisiteText = prerequisiteText.replace(/\s+/g, " ").trim();

  // Remove unmatched closing parentheses from malformed source text.
  prerequisiteText =
    removeUnmatchedClosingParentheses(prerequisiteText);

  // Remove a dangling operator again after punctuation normalization.
  // This also catches cases such as "graduate standing, or".
  prerequisiteText = prerequisiteText.replace(
    /\s+\b(?:and|or)\b\s*$/i,
    ""
  );

  const tokens = tokenize(prerequisiteText);

  if (tokens.length === 0) {
    return prefixRequirements.length > 0
      ? combine("AND", prefixRequirements)
      : { type: "NO_REQUIREMENT" };
  }

  let position = 0;
  let lastSubject = course.subject.toUpperCase();
  let aggregateIndex = 0;

  function parsePrimary(): Prerequisite {
    const token = tokens[position];

    if (!token) {
      throw new Error("Unexpected end of prerequisite.");
    }

    let result: Prerequisite;

    if (token === "(") {
      position++;

      const previousSubject = lastSubject;

      result = parseExpression();

      if (tokens[position] !== ")") {
        console.error("Parenthesis parsing details:", {
          course: `${course.subject} ${course.courseNumber}`,
          tokens,
          position,
          currentToken: tokens[position],
          remainingTokens: tokens.slice(position),
          prerequisiteText,
        });

        throw new Error(
          `Expected closing parenthesis, found "${
            tokens[position] ?? "end of input"
          }"`
        );
      }

      position++;

      lastSubject = previousSubject;
    } else {
      position++;

      const lowerToken = token.toLowerCase();

      if (lowerToken === "consent") {
        result = { type: "CONSENT" };
      } else if (lowerToken === "sophomore_standing") {
        result = {
          type: "STANDING",
          level: "SOPHOMORE",
        };
      } else if (lowerToken === "junior_standing") {
        result = {
          type: "STANDING",
          level: "JUNIOR",
        };
      } else if (lowerToken === "senior_standing") {
        result = {
          type: "STANDING",
          level: "SENIOR",
        };
      } else if (lowerToken === "graduate_standing") {
        result = {
          type: "STANDING",
          level: "GRADUATE",
        };
      } else if (lowerToken === "any_110_alpha") {
        result = {
          type: "REVIEW",
          description: "Any 110 (Alpha) course",
        };
      } else if (lowerToken === "aggregate_requirement") {
        result = {
          type: "REVIEW",
          description:
            aggregateDescriptions[aggregateIndex++] ??
            "Aggregate course requirement",
        };
      } else if (lowerToken === "relevant_background_review") {
        result = {
          type: "REVIEW",
          description:
            "Relevant background in anthropology or a related field",
        };
      } else if (lowerToken === "waveguide_familiarity_review") {
        result = {
          type: "REVIEW",
          description:
            "Familiarity with waveguides or waveguide theory",
        };
      } else if (lowerToken === "afrotc_field_training_review") {
        result = {
          type: "REVIEW",
          description: "Completion of AFROTC Field Training",
        };
      } else if (lowerToken === "dh_or_dl_review") {
        result = {
          type: "REVIEW",
          description: "At least one DH or DL designated course",
        };
      } else {
        const courseMatch = token.match(
          /^([A-Za-z]+)\s*(\d+[A-Za-z]?)$/i
        );

        const numberOnlyMatch = token.match(
          /^(\d+[A-Za-z]?)$/i
        );

        if (courseMatch) {
          lastSubject = courseMatch[1].toUpperCase();

          result = {
            type: "COURSE",
            subject: lastSubject,
            courseNumber: courseMatch[2].toUpperCase(),
          };
        } else if (numberOnlyMatch) {
          result = {
            type: "COURSE",
            subject: lastSubject,
            courseNumber: numberOnlyMatch[1].toUpperCase(),
          };
        } else {
          result = {
            type: "REVIEW",
            description: token,
          };
        }
      }
    }

    // CONCURRENT applies to the immediately preceding requirement.
    if (tokens[position]?.toLowerCase() === "concurrent") {
      position++;

      result = {
        type: "CONCURRENT",
        requirement: result,
      };
    }

    return result;
  }

  // AND has higher precedence than OR.
  function parseAnd(): Prerequisite {
    const requirements: Prerequisite[] = [parsePrimary()];

    while (tokens[position]?.toLowerCase() === "and") {
      position++;
      requirements.push(parsePrimary());
    }

    return combine("AND", requirements);
  }

  function parseExpression(): Prerequisite {
    const requirements: Prerequisite[] = [parseAnd()];

    while (tokens[position]?.toLowerCase() === "or") {
      position++;
      requirements.push(parseAnd());
    }

    return combine("OR", requirements);
  }

  try {
    const parsedRequirement: Prerequisite = parseExpression();

    // Do not silently accept unparsed tokens.
    if (position !== tokens.length) {
      console.error("Unparsed prerequisite tokens:", {
        course: `${course.subject} ${course.courseNumber}`,
        tokens,
        position,
        remainingTokens: tokens.slice(position),
        prerequisiteText,
      });

      return {
        type: "REVIEW",
        description: prerequisiteText,
      };
    }

    if (prefixRequirements.length > 0) {
      return combine("AND", [
        ...prefixRequirements,
        parsedRequirement,
      ]);
    }

    return parsedRequirement;
  } catch (error) {
    console.error(
      `Prerequisite parsing error for ${course.subject} ${course.courseNumber}:`,
      error
    );

    return {
      type: "REVIEW",
      description: prerequisiteText,
    };
  }
}
