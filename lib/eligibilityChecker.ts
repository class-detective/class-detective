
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

const gradeValues: Record<string, number> = {
  "A+": 13,
  A: 12,
  "A-": 11,
  "B+": 10,
  B: 9,
  "B-": 8,
  "C+": 7,
  C: 6,
  "C-": 5,
  "D+": 4,
  D: 3,
  "D-": 2,
  F: 1,
};

function normalizeSubject(subject: string): string {
  return subject.trim().toUpperCase();
}

function normalizeCourseNumber(courseNumber: string): string {
  return courseNumber.trim().toUpperCase();
}

function normalizeStatus(status: string): string {
  return status.trim().toLowerCase().replace(/[\s-]+/g, "_");
}

function normalizeGrade(grade: string): string {
  return grade.trim().toUpperCase();
}

function meetsMinimumGrade(
  grade: string | null,
  minimumGrade: string
): boolean {
  if (!grade) {
    return false;
  }

  const actualValue = gradeValues[normalizeGrade(grade)];
  const requiredValue = gradeValues[normalizeGrade(minimumGrade)];

  return (
    actualValue !== undefined &&
    requiredValue !== undefined &&
    actualValue >= requiredValue
  );
}

function uniqueReasons(reasons: string[]): string[] {
  return [...new Set(reasons)];
}

export function hasPassedCourse(
  subject: string,
  courseNumber: string,
  transcript: TranscriptCourse[],
  minimumGrade = "C"
): boolean {
  return transcript.some(
    (course) =>
      normalizeSubject(course.subject) === normalizeSubject(subject) &&
      normalizeCourseNumber(course.courseNumber) ===
        normalizeCourseNumber(courseNumber) &&
      normalizeStatus(course.status) === "completed" &&
      meetsMinimumGrade(course.grade, minimumGrade)
  );
}

function checkCourse(
  subject: string,
  courseNumber: string,
  transcript: TranscriptCourse[],
  minimumGrade = "C"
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

  if (
    hasPassedCourse(
      subject,
      courseNumber,
      matchingCourses,
      minimumGrade
    )
  ) {
    return {
      status: "eligible",
      reasons: [
        `Completed ${subject} ${courseNumber} with a grade of ${minimumGrade} or better`,
      ],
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
      gradeValues[normalizeGrade(course.grade)] !== undefined &&
      !meetsMinimumGrade(course.grade, minimumGrade)
  );

  if (unsuccessful) {
    return {
      status: "not_eligible",
      reasons: [
        `${subject} ${courseNumber} requires a grade of ${minimumGrade} or better`,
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

  if (results.some((result) => result.status === "need_approval")) {
    return {
      status: "need_approval",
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

  const approvalAlternatives = results.filter(
    (result) => result.status === "need_approval"
  );
  if (approvalAlternatives.length > 0) {
    return {
      status: "need_approval",
      reasons: uniqueReasons([
        "No prerequisite alternative has been fully satisfied. An approval alternative may be available; verify its remaining requirements.",
        ...approvalAlternatives.flatMap((result) => result.reasons),
      ]),
    };
  }

  const failed = results.some((result) =>
    result.reasons.some((reason) =>
      reason.includes("requires a grade of")
    )
  );

  return {
    status: "not_eligible",
    reasons: [
      failed
        ? "None of the alternative prerequisite courses have been satisfied with the required minimum grade."
        : "None of the alternative prerequisite courses have been satisfied.",
    ],
  };
}

function evaluateConcurrent(
  requirement: Prerequisite,
  transcript: TranscriptCourse[]
): EligibilityResult {
  const result = evaluatePrerequisite(requirement, transcript);

  if (result.status === "eligible") {
    return result;
  }

  if (result.status === "pending") {
    return {
      status: "eligible",
      reasons: [
        ...result.reasons,
        "This prerequisite may be taken concurrently with the requested course",
      ],
    };
  }

  if (result.status === "not_eligible") {
    const failed = result.reasons.some(
      (reason) =>
        reason.includes("requires a grade of") ||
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
        transcript,
        prerequisite.minimumGrade ?? "C"
      );

    case "CONSENT":
      return {
        status: "need_approval",
        reasons: [prerequisite.description
          ? `Approval must be verified: ${prerequisite.description}`
          : "Instructor or department consent is required"],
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
  transcript: TranscriptCourse[]
): EligibilityResult {

  const result = evaluatePrerequisite(prerequisite, transcript);

  return result;
}
