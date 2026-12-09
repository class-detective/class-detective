import { parsePrerequisites, type Prerequisite } from "@/lib/prerequisiteParser";

type Course = Parameters<typeof parsePrerequisites>[0];

export default function CourseRequirements({ course }: { course: Course }) {
  if (!course.description.trim()) {
    return <p className="text-sm text-[#557166]">Course requirements are unavailable.</p>;
  }

  const requirement = parsePrerequisites(course);

  return (
    <div className="space-y-3 text-sm leading-relaxed text-[#21443a]">
      <p className="text-xs text-[#557166]">Automatically interpreted from the course catalog.</p>
      {requirement ? (
        <RequirementNode requirement={requirement} />
      ) : (
        <p>Course requirements could not be automatically interpreted.</p>
      )}
      <details className="rounded-lg border border-[#dbe6df] bg-[#f7fbf8] px-3 py-2">
        <summary className="cursor-pointer font-semibold text-[#278447]">Original catalog description</summary>
        <p className="mt-2 whitespace-pre-line break-words">{course.description}</p>
      </details>
      <p className="text-xs text-[#557166]">Check the original catalog description for additional restrictions or requirements.</p>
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

function RequirementNode({ requirement }: { requirement: Prerequisite }) {
  switch (requirement.type) {
    case "AND":
    case "OR": {
      const requirements = groupRequirements(requirement.type, requirement.requirements);
      if (requirements.length === 0) return <RequirementNode requirement={{ type: "NO_REQUIREMENT" }} />;
      if (requirements.length === 1) return <RequirementNode requirement={requirements[0]} />;
      return (
        <div className="rounded-lg border border-[#dbe6df] bg-[#f7fbf8] p-3">
          <p className="font-bold text-[#102e25]">
            {requirement.type === "AND" ? "All of the following" : "At least one of the following"}
          </p>
          <ul className="mt-2 space-y-2 border-l-2 border-[#cfddd4] pl-3">
            {requirements.map((item, index) => (
              <li key={index}>
                <RequirementNode requirement={item} />
              </li>
            ))}
          </ul>
        </div>
      );
    }
    case "COURSE":
      return (
        <div className="rounded-lg border border-[#dbe6df] bg-white px-3 py-2">
          <p className="font-bold text-[#102e25]">{requirement.subject} {requirement.courseNumber}</p>
          {requirement.minimumGrade && (
            <p className="text-xs text-[#557166]">Minimum grade: {requirement.minimumGrade}</p>
          )}
        </div>
      );
    case "CONCURRENT":
      return (
        <div className="space-y-2">
          <p className="font-semibold">May be taken concurrently</p>
          <RequirementNode requirement={requirement.requirement} />
        </div>
      );
    case "COREQUISITE":
      return (
        <div className="rounded-lg border border-[#dbe6df] bg-white px-3 py-2">
          <p className="font-bold text-[#102e25]">Corequisite</p>
          <p className="mt-1 break-words">{requirement.description}</p>
        </div>
      );
    case "CONSENT":
      return <p>Instructor or department consent</p>;
    case "STANDING":
      return <p className="capitalize">{requirement.level.toLowerCase()} standing</p>;
    case "REVIEW":
      return (
        <div className="rounded-lg border border-[#e6d9b9] bg-[#fffaf0] px-3 py-2 text-[#80590d]">
          <p className="font-semibold">Manual review needed</p>
          <p className="mt-1 break-words">{requirement.description.startsWith("Unable to automatically interpret prerequisite:")
            ? "This requirement could not be interpreted. See the original catalog description."
            : requirement.description}</p>
        </div>
      );
    case "NO_REQUIREMENT":
      return <p className="text-[#557166]">No mandatory prerequisites were identified.</p>;
  }
}
