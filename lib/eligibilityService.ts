
import {
  checkEligibility,
  hasPassedCourse,
  type CourseCatalogEntry,
  type TranscriptCourse,
} from "./eligibilityChecker";
import { parsePrerequisites } from "./prerequisiteParser";

export type EligibilityStatus =
  | "unchecked"
  | "completed"
  | "eligible"
  | "ineligible"
  | "projected"
  | "review_required"
  | "approval_required";

export type EligibilityResult = {
  status: EligibilityStatus;
  messages: string[];
};

export type EligibilityHistory =
  | { source: "unavailable" }
  | { source: "preview" | "account"; courses: TranscriptCourse[] };

export type EligibilityCourse = CourseCatalogEntry;

export const unavailableHistory: EligibilityHistory = {
  source: "unavailable",
};

const statusMap = {
  eligible: "eligible",
  not_eligible: "ineligible",
  pending: "projected",
  needs_review: "review_required",
  need_approval: "approval_required",
} as const;

export function evaluateCourseEligibility(
  course: EligibilityCourse,
  history: EligibilityHistory,
  courseCatalog: EligibilityCourse[] = []
): EligibilityResult {
  if (history.source === "unavailable") {
    return {
      status: "unchecked",
      messages: ["Academic history is not available yet."],
    };
  }

  const normalized = {
    subject: course.subject.trim().toUpperCase(),
    courseNumber: course.courseNumber.trim().toUpperCase(),
    description: course.description?.trim() ?? "",
  };

  if (
    hasPassedCourse(
      normalized.subject,
      normalized.courseNumber,
      history.courses
    )
  ) {
    return {
      status: "completed",
      messages: [
        "This course has already been completed with a qualifying grade.",
      ],
    };
  }

  if (!normalized.description) {
    return {
      status: "review_required",
      messages: [
        "The course description is unavailable. Prerequisites cannot be verified.",
      ],
    };
  }

  const prerequisite = parsePrerequisites(normalized);

  if (!prerequisite) {
    if (
      /\b(?:pre(?:requisites?)?|corequisites?)\s*:|\b(?:consent|permission|placement|restricted to|must have|minimum grade)\b/i.test(
        normalized.description
      )
    ) {
      return {
        status: "review_required",
        messages: [
          "The listed requirements need manual verification.",
        ],
      };
    }

    return {
      status: "eligible",
      messages: [
        "No required prerequisites were found in the course description.",
      ],
    };
  }

  const result = checkEligibility(
    prerequisite,
    history.courses,
    courseCatalog
  );

  return {
    status: statusMap[result.status],
    messages: result.reasons,
  };
}

export function evaluatePlannedCourseEligibility(
  course: {
    code: string;
    description?: string | null;
  },
  history: EligibilityHistory,
  courseCatalog: EligibilityCourse[] = []
): EligibilityResult {
  const match = /^(.+?)\s+(\d+[A-Z]?)$/i.exec(course.code.trim());

  if (!match) {
    return {
      status: "review_required",
      messages: ["The course code could not be interpreted."],
    };
  }

  return evaluateCourseEligibility(
    {
      subject: match[1],
      courseNumber: match[2],
      description: course.description,
    },
    history,
    courseCatalog
  );
}
