import Link from "next/link";
import type { ReactNode } from "react";
import { courseHref } from "@/lib/courseInfo";
import { parsePrerequisites, type Prerequisite } from "@/lib/prerequisiteParser";
import { checkEligibility } from "@/lib/eligibilityChecker";
import type { EligibilityHistory } from "@/lib/eligibilityService";

type Course = Parameters<typeof parsePrerequisites>[0];
type CourseNavigation = { termCode: string; campusCode: string; semesterLabel: string };
type RequirementProps = { requirement: Prerequisite; history?: EligibilityHistory };
type RequirementNodeProps = RequirementProps & { navigation: CourseNavigation };

function CourseLink({ subject, courseNumber, navigation, children }: { subject: string; courseNumber: string; navigation: CourseNavigation; children: ReactNode }) {
  const query = new URLSearchParams({ termCode: navigation.termCode, campusCode: navigation.campusCode, semester: navigation.semesterLabel });
  return (
    <Link
      href={`${courseHref(subject, courseNumber)}?${query.toString()}`}
      prefetch={false}
      className="rounded-sm font-bold text-[#236a3c] underline decoration-[#86a995] underline-offset-2 hover:text-[#102e25] hover:decoration-current focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#278447]"
    >
      {children}
    </Link>
  );
}

export default function CourseRequirements({ course, history, navigation }: { course: Course; history?: EligibilityHistory; navigation: CourseNavigation }) {
  const disclaimer = (
    <p className="text-xs leading-relaxed text-[#557166]">
      Eligibility is an estimate based on available course information and academic history, not official enrollment approval. Always verify official enrollment requirements before registering.
    </p>
  );
  if (!course.description.trim()) {
    return (
      <div className="space-y-3">
        <p className="text-sm text-[#557166]">Course requirements are unavailable.</p>
        {disclaimer}
      </div>
    );
  }

  const requirement = parsePrerequisites(course);

  return (
    <div className="space-y-3 text-sm leading-relaxed text-[#21443a]">
      {requirement ? (
        <RequirementNode requirement={requirement} history={history} navigation={navigation} />
      ) : (
        <p>Course requirements could not be automatically interpreted.</p>
      )}
      <details className="rounded-lg border border-[#dbe6df] bg-[#f7fbf8] px-3 py-2">
        <summary className="cursor-pointer font-semibold text-[#278447]">Original catalog description</summary>
        <p className="mt-2 whitespace-pre-line break-words">{course.description}</p>
      </details>
      <p className="text-xs text-[#557166]">Automatically interpreted from the catalog. Check the original wording for additional restrictions.</p>
      {disclaimer}
    </div>
  );
}

function groupRequirements(type: "AND" | "OR", requirements: Prerequisite[]): Prerequisite[] {
  return requirements.flatMap((item) => {
    if (item.type === type) return groupRequirements(type, item.requirements);
    if (type === "AND" && item.type === "NO_REQUIREMENT") return [];
    return [item];
  });
}

function requirementAppearance(requirement: Prerequisite, history?: EligibilityHistory) {
  if (!history || history.source === "unavailable") return null;
  const result = checkEligibility(requirement, history.courses);
  const isCourse = requirement.type === "COURSE";

  switch (result.status) {
    case "eligible":
      return { label: isCourse ? "Completed" : "Met", symbol: "✓", color: "text-[#236a3c]", background: "bg-[#edf7ee] border-[#c9e3ce]", reasons: result.reasons };
    case "pending":
      return { label: "In progress", symbol: "~", color: "text-[#80590d]", background: "bg-[#fff8e7] border-[#e7d8ab]", reasons: result.reasons };
    case "not_eligible":
      if (isCourse && !result.reasons.some((reason) => reason.startsWith("Missing "))) {
        return { label: "Grade too low", symbol: "×", color: "text-[#a33d3d]", background: "bg-[#fdf3f3] border-[#e9d0d0]", reasons: result.reasons };
      }
      return { label: isCourse ? "Not taken" : "Not met", symbol: "○", color: "text-[#52665c]", background: "bg-white border-[#dbe6df]", reasons: result.reasons };
    case "need_approval":
      return { label: "Approval needed", symbol: "!", color: "text-[#80590d]", background: "bg-[#fff8e7] border-[#e7d8ab]", reasons: result.reasons };
    case "needs_review":
      return { label: "Review required", symbol: "!", color: "text-[#80590d]", background: "bg-[#fff8e7] border-[#e7d8ab]", reasons: result.reasons };
  }
}

function RequirementStatus({ requirement, history }: RequirementProps) {
  const appearance = requirementAppearance(requirement, history);
  if (!appearance) return null;

  return (
    <span className={`inline-flex items-center gap-1 text-xs font-semibold ${appearance.color}`} title={appearance.reasons.join(". ")}>
      <span aria-hidden="true">{appearance.symbol}</span>
      <span>{appearance.label}</span>
    </span>
  );
}

function CourseTile({ requirement, history, navigation }: { requirement: Extract<Prerequisite, { type: "COURSE" }>; history?: EligibilityHistory; navigation: CourseNavigation }) {
  const appearance = requirementAppearance(requirement, history);

  return (
    <div className={`flex min-w-0 flex-col items-start gap-0.5 rounded-lg border px-3 py-2 ${appearance?.background ?? "bg-white border-[#dbe6df]"}`}>
      <CourseLink subject={requirement.subject} courseNumber={requirement.courseNumber} navigation={navigation}>{requirement.subject} {requirement.courseNumber}</CourseLink>
      {requirement.minimumGrade && <span className="text-xs text-[#557166]">Minimum grade: {requirement.minimumGrade}</span>}
      <RequirementStatus requirement={requirement} history={history} />
    </div>
  );
}

function RequirementNode({ requirement, history, navigation }: RequirementNodeProps) {
  switch (requirement.type) {
    case "AND":
    case "OR": {
      const requirements = groupRequirements(requirement.type, requirement.requirements);
      if (requirements.length === 0) return <RequirementNode requirement={{ type: "NO_REQUIREMENT" }} history={history} navigation={navigation} />;
      if (requirements.length === 1) return <RequirementNode requirement={requirements[0]} history={history} navigation={navigation} />;
      const isOr = requirement.type === "OR";
      const allCourses = requirements.every((item) => item.type === "COURSE");

      if (isOr && allCourses) {
        return (
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-baseline justify-between gap-x-2">
              <p className="font-semibold text-[#102e25]">Choose one course</p>
              <RequirementStatus requirement={requirement} history={history} />
            </div>
            <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,7.5rem),1fr))] gap-1.5">
              {requirements.map((item, index) => <RequirementNode key={index} requirement={item} history={history} navigation={navigation} />)}
            </div>
          </div>
        );
      }

      if (isOr) {
        return (
          <div className="space-y-2">
            <p className="font-semibold text-[#102e25]">Complete any one of these options</p>
            {requirements.map((item, index) => (
              <div key={index}>
                {index > 0 && <p className="py-1 text-center text-xs font-bold uppercase tracking-wide text-[#557166]">or</p>}
                <div className="space-y-2 rounded-lg border border-[#dbe6df] bg-[#f7fbf8] p-3">
                  <div className="flex flex-wrap items-baseline justify-between gap-x-2">
                    <p className="font-bold text-[#102e25]">Option {index + 1}</p>
                    {item.type !== "COURSE" && <RequirementStatus requirement={item} history={history} />}
                  </div>
                  <RequirementNode requirement={item} history={history} navigation={navigation} />
                </div>
              </div>
            ))}
          </div>
        );
      }

      const met = history && history.source !== "unavailable"
        ? requirements.filter((item) => checkEligibility(item, history.courses).status === "eligible").length
        : null;

      return (
        <div className="space-y-2">
          <div className="flex flex-wrap items-baseline justify-between gap-x-2">
            <p className="font-semibold text-[#102e25]">Complete all {requirements.length} requirements</p>
            {met !== null && <span className="text-xs font-semibold text-[#557166]">{met} of {requirements.length} met</span>}
          </div>
          {allCourses ? (
            <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,7.5rem),1fr))] gap-1.5">
              {requirements.map((item, index) => <RequirementNode key={index} requirement={item} history={history} navigation={navigation} />)}
            </div>
          ) : (
            <ol className="space-y-2">
              {requirements.map((item, index) => (
                <li key={index} className="flex items-start gap-2">
                  <span className="mt-1 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-[#dbe6df] bg-white text-xs font-semibold text-[#557166]" aria-hidden="true">{index + 1}</span>
                  <div className="min-w-0 flex-1">
                    <RequirementNode requirement={item} history={history} navigation={navigation} />
                  </div>
                </li>
              ))}
            </ol>
          )}
        </div>
      );
    }
    case "COURSE":
      return <CourseTile requirement={requirement} history={history} navigation={navigation} />;
    case "CONCURRENT":
      return (
        <div className="space-y-1.5">
          <p className="font-semibold text-[#102e25]">May be taken concurrently</p>
          <RequirementNode requirement={requirement.requirement} history={history} navigation={navigation} />
        </div>
      );
    case "COREQUISITE":
      return (
        <div>
          <p className="font-semibold text-[#102e25]">Corequisite</p>
          <p className="break-words">{requirement.description.split(/(\b[A-Z]{2,5} \d{3}[A-Z]?0?\b)/g).map((part, index) => {
            const match = part.match(/^([A-Z]{2,5}) (\d{3}[A-Z]?0?)$/);
            return match ? <CourseLink key={index} subject={match[1]} courseNumber={match[2]} navigation={navigation}>{part}</CourseLink> : part;
          })}</p>
        </div>
      );
    case "CONSENT":
      return <p>{requirement.description ?? "Instructor or department consent"}</p>;
    case "STANDING":
      return <p className="capitalize">{requirement.level.toLowerCase()} standing</p>;
    case "REVIEW":
      return (
        <div className="rounded-md bg-[#fffaf0] px-2 py-1 text-[#80590d]">
          <p className="font-semibold">Manual review needed</p>
          <p className="break-words">{requirement.description.startsWith("Unable to automatically interpret prerequisite:")
            ? "This requirement could not be interpreted. See the original catalog description."
            : requirement.description}</p>
        </div>
      );
    case "NO_REQUIREMENT":
      return <p className="text-[#557166]">No mandatory prerequisites were identified.</p>;
  }
}
