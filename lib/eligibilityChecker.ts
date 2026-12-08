
import type { Prerequisite } from "./prerequisiteParser";

export type EligibilityStatus =
  | "eligible"
  | "not_eligible"
  | "pending"
  | "needs_review"
  | "need_approval";

export interface TranscriptCourse {
  subject: string;
  courseNumber: string;
  grade: string | null;
  status: string;
}

export interface EligibilityResult {
  status: EligibilityStatus;
  reasons: string[];
}

export interface CourseCatalogEntry {
  subject: string;
  courseNumber: string;
  description?: string | null;
}

const passingGrades = new Set([
  "A+",
  "A",
  "A-",
  "B+",
  "B",
  "B-",
  "C+",
  "C",
]);

function normalizeSubject(subject: string): string {
  return subject.trim().toUpperCase();
}

function normalizeCourseNumber(courseNumber: string): string {
  return courseNumber.trim().toUpperCase();
}

function normalizeStatus(status: string): string {
  return status.trim().toLowerCase().replace(/[\s-]+/g, "_");
}

function uniqueReasons(reasons: string[]): string[] {
  return [...new Set(reasons)];
}

export function hasPassedCourse(
  subject: string,
  courseNumber: string,
  transcript: TranscriptCourse[]
): boolean {
  return transcript.some(
    (course) =>
      normalizeSubject(course.subject) === normalizeSubject(subject) &&
      normalizeCourseNumber(course.courseNumber) ===
        normalizeCourseNumber(courseNumber) &&
      normalizeStatus(course.status) === "completed" &&
      course.grade !== null &&
      passingGrades.has(course.grade.trim().toUpperCase())
  );
}

function checkCourse(
  subject: string,
  courseNumber: string,
  transcript: TranscriptCourse[]
): EligibilityResult {
  const matchingCourses = transcript.filter(
    (course) =>
      normalizeSubject(course.subject) === normalizeSubject(subject) &&
      normalizeCourseNumber(course.courseNumber) ===
        normalizeCourseNumber(courseNumber)
  );

  if (matchingCourses.length === 0) {
    return {
      status: "not_eligible",
      reasons: [`Missing ${subject} ${courseNumber}`],
    };
  }

  if (hasPassedCourse(subject, courseNumber, matchingCourses)) {
    return {
      status: "eligible",
      reasons: [`Completed ${subject} ${courseNumber} with a passing grade`],
    };
  }

  const inProgress = matchingCourses.some(
    (course) => normalizeStatus(course.status) === "in_progress"
  );

  if (inProgress) {
    return {
      status: "pending",
      reasons: [`${subject} ${courseNumber} is currently in progress`],
    };
  }

  const unsuccessful = matchingCourses.some(
    (course) =>
      normalizeStatus(course.status) === "completed" &&
      course.grade !== null &&
      !passingGrades.has(course.grade.trim().toUpperCase())
  );

  if (unsuccessful) {
    return {
      status: "not_eligible",
      reasons: [
        `${subject} ${courseNumber} does not have a passing grade of C or better`,
      ],
    };
  }

  return {
    status: "needs_review",
    reasons: [
      `${subject} ${courseNumber} has an unrecognized transcript status or grade`,
    ],
  };
}

function combineAnd(results: EligibilityResult[]): EligibilityResult {
  const unresolvedResults = results.filter(
    (result) => result.status !== "eligible"
  );

  if (results.some((result) => result.status === "not_eligible")) {
    return {
      status: "not_eligible",
      reasons: uniqueReasons(
        unresolvedResults.flatMap((result) => result.reasons)
      ),
    };
  }

  if (results.some((result) => result.status === "needs_review")) {
    return {
      status: "needs_review",
      reasons: uniqueReasons(
        unresolvedResults.flatMap((result) => result.reasons)
      ),
    };
  }

  if (results.some((result) => result.status === "pending")) {
    return {
      status: "pending",
      reasons: uniqueReasons(
        unresolvedResults.flatMap((result) => result.reasons)
      ),
    };
  }

  if (results.some((result) => result.status === "need_approval")) {
    return {
      status: "need_approval",
      reasons: uniqueReasons(
        unresolvedResults.flatMap((result) => result.reasons)
      ),
    };
  }

  return {
    status: "eligible",
    reasons: ["All required courses have been completed successfully"],
  };
}

function combineOr(results: EligibilityResult[]): EligibilityResult {
  const eligible = results.find(
    (result) => result.status === "eligible"
  );

  if (eligible) {
    return eligible;
  }

  const needsReview = results.filter(
    (result) => result.status === "needs_review"
  );

  if (needsReview.length > 0) {
    return {
      status: "needs_review",
      reasons: uniqueReasons(
        needsReview.flatMap((result) => result.reasons)
      ),
    };
  }

  const pending = results.filter(
    (result) => result.status === "pending"
  );

  if (pending.length > 0) {
    return {
      status: "pending",
      reasons: uniqueReasons(
        pending.flatMap((result) => result.reasons)
      ),
    };
  }

  if (results.some((result) => result.status === "need_approval")) {
    return {
      status: "need_approval",
      reasons: [
        "The other prerequisite alternatives have not been satisfied. Instructor or department consent can be used instead.",
      ],
    };
  }

  const failed = results.some((result) =>
    result.reasons.some((reason) =>
      reason.includes("does not have a passing grade")
    )
  );

  return {
    status: "not_eligible",
    reasons: [
      failed
        ? "None of the alternative prerequisite courses have been satisfied with a passing grade."
        : "None of the alternative prerequisite courses have been satisfied.",
    ],
  };
}

function hasMandatoryReview(prerequisite: Prerequisite): boolean {
  switch (prerequisite.type) {
    case "STANDING":
    case "REVIEW":
    case "COREQUISITE":
      return true;

    case "AND":
      return prerequisite.requirements.some(hasMandatoryReview);

    case "OR":
      return prerequisite.requirements.every(hasMandatoryReview);

    case "CONCURRENT":
      return hasMandatoryReview(prerequisite.requirement);

    default:
      return false;
  }
}

function evaluateConcurrent(
  requirement: Prerequisite,
  transcript: TranscriptCourse[]
): EligibilityResult {
  const result = evaluatePrerequisite(requirement, transcript);

  if (result.status === "eligible") {
    return result;
  }

  if (result.status === "not_eligible") {
    const failed = result.reasons.some((reason) =>
      reason.includes("does not have a passing grade")
    );

    if (failed) {
      return result;
    }

    return {
      status: "needs_review",
      reasons: [
        ...result.reasons,
        "This course may need to be taken concurrently with the requested course",
      ],
    };
  }

  if (result.status === "pending") {
    return {
      status: "needs_review",
      reasons: [
        ...result.reasons,
        "This prerequisite is currently in progress and may need to be taken concurrently with the requested course",
      ],
    };
  }

  return result;
}

function evaluatePrerequisite(
  prerequisite: Prerequisite,
  transcript: TranscriptCourse[]
): EligibilityResult {
  switch (prerequisite.type) {
    case "COURSE":
      return checkCourse(
        prerequisite.subject,
        prerequisite.courseNumber,
        transcript
      );

    case "CONSENT":
      return {
        status: "need_approval",
        reasons: ["Instructor or department consent is required"],
      };

    case "NO_REQUIREMENT":
      return {
        status: "eligible",
        reasons: ["No required prerequisite listed"],
      };

    case "STANDING":
      return {
        status: "needs_review",
        reasons: [
          `${prerequisite.level.toLowerCase()} standing must be verified`,
        ],
      };

    case "REVIEW":
      return {
        status: "needs_review",
        reasons: [
          `Prerequisite requires manual review: ${prerequisite.description}`,
        ],
      };

    case "COREQUISITE":
      return {
        status: "needs_review",
        reasons: [
          `Corequisite requires verification: ${prerequisite.description}`,
        ],
      };

    case "CONCURRENT":
      return evaluateConcurrent(
        prerequisite.requirement,
        transcript
      );

    case "AND": {
      const corequisites = prerequisite.requirements.filter(
        (requirement) => requirement.type === "COREQUISITE"
      );

      const otherRequirements = prerequisite.requirements.filter(
        (requirement) => requirement.type !== "COREQUISITE"
      );

      if (corequisites.length > 0) {
        const prerequisiteResult =
          otherRequirements.length > 0
            ? combineAnd(
                otherRequirements.map((requirement) =>
                  evaluatePrerequisite(requirement, transcript)
                )
              )
            : {
                status: "eligible" as const,
                reasons: ["No other prerequisites to evaluate"],
              };

        if (prerequisiteResult.status !== "eligible") {
          return prerequisiteResult;
        }

        return {
          status: "needs_review",
          reasons: uniqueReasons(
            corequisites.flatMap((corequisite) =>
              evaluatePrerequisite(corequisite, transcript).reasons
            )
          ),
        };
      }

      return combineAnd(
        prerequisite.requirements.map((requirement) =>
          evaluatePrerequisite(requirement, transcript)
        )
      );
    }

    case "OR":
      return combineOr(
        prerequisite.requirements.map((requirement) =>
          evaluatePrerequisite(requirement, transcript)
        )
      );
  }
}

export function checkEligibility(
  prerequisite: Prerequisite,
  transcript: TranscriptCourse[],
  _courseCatalog: CourseCatalogEntry[] = []
): EligibilityResult {
  return evaluatePrerequisite(prerequisite, transcript);
}
