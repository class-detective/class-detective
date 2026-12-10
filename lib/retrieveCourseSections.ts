import { fetchUhRecords, fetchSectionCounts, selectSections, getCrn, getString, numberOrNull, catalogCredits, type ApiRecord } from "./uhCourseData";

function formatTime(time: string): string {
  if (!time) return "";

  const normalized = time.padStart(4, "0");
  const hours = Number(normalized.slice(0, 2));
  const minutes = normalized.slice(2, 4);

  const period = hours >= 12 ? "PM" : "AM";
  const displayHours = hours % 12 || 12;

  return `${displayHours}:${minutes} ${period}`;
}

function getDays(meeting: ApiRecord): string {
  return [
    meeting.monDay,
    meeting.tueDay,
    meeting.wedDay,
    meeting.thuDay,
    meeting.friDay,
    meeting.satDay,
    meeting.sunDay,
  ]
    .filter(Boolean)
    .map(String)
    .join("");
}

export async function retrieveCourseSectionSnapshot(query: { termCode: string; subjectCode: string; campusCode: string }) {
  const [counts, courseData, descriptionData, instructorData, meetingData, attributeData] = await Promise.all([
    fetchSectionCounts(query),
    fetchUhRecords("courses", query),
    fetchUhRecords("course-desc", query),
    fetchUhRecords("base-section", query),
    fetchUhRecords("meetings", query),
    fetchUhRecords("section-attrib", query),
  ]);
  const { sections: sectionData, fallback } = selectSections(counts, instructorData, courseData);

  // Create lookup maps for information that belongs to one section.
  const courseMap = new Map<string, ApiRecord>();
  const descriptionMap = new Map<string, ApiRecord>();

  for (const item of courseData) {
    const crn = getCrn(item);
    if (crn) courseMap.set(crn, item);
  }

  for (const item of descriptionData) {
    const crn = getCrn(item);
    if (crn) descriptionMap.set(crn, item);
  }

  // Group instructors by CRN.
  const instructorMap = new Map<string, {
    firstName: string;
    lastName: string;
    email: string | null;
  }[]>();

  for (const item of instructorData) {
    const crn = getCrn(item);
    if (!crn) continue;

    const firstName = getString(item, "spridenFirstName");
    const lastName = getString(item, "spridenLastName");

    if (!firstName && !lastName) continue;

    const instructor = {
      firstName,
      lastName,
      email: getString(item, "goremalEmailAddress") || null,
    };

    const existing = instructorMap.get(crn) || [];

    const alreadyExists = existing.some(
      (person) =>
        person.firstName === firstName &&
        person.lastName === lastName
    );

    if (!alreadyExists) {
      existing.push(instructor);
    }

    instructorMap.set(crn, existing);
  }

  // Group attributes by CRN.
  const attributeMap = new Map<string, {
    code: string;
    description: string;
  }[]>();

  for (const item of attributeData) {
    const crn = getCrn(item);
    if (!crn) continue;

    const code = getString(item, "attrCode", "code");
    const description = getString(item, "desc");

    const existing = attributeMap.get(crn) || [];

    if (
      code &&
      !existing.some((attribute) => attribute.code === code)
    ) {
      existing.push({ code, description });
    }

    attributeMap.set(crn, existing);
  }

  // Group meetings by CRN.
  const meetingMap = new Map<string, {
    days: string;
    startTime: string;
    endTime: string;
    startDate: string;
    endDate: string;
    building: string;
    room: string;
    meetingType: string;
  }[]>();

  for (const item of meetingData) {
    const crn = getCrn(item);
    if (!crn) continue;

    const meeting = {
      days: getDays(item),
      startTime: formatTime(getString(item, "beginTime")),
      endTime: formatTime(getString(item, "endTime")),
      startDate: getString(item, "startDate"),
      endDate: getString(item, "endDate"),
      building: getString(item, "bldgCode"),
      room: getString(item, "roomCode"),
      meetingType: getString(item, "mtypCode"),
    };

    const existing = meetingMap.get(crn) || [];
    existing.push(meeting);
    meetingMap.set(crn, existing);
  }

  // Combine everything into one record per section.
  const combinedCourses = sectionData.map((section) => {
    const crn = getCrn(section);

    const course = courseMap.get(crn) || {};
    const description = descriptionMap.get(crn) || {};

    const enrolled = Number(section.enrl);
    const totalCredits = Number(section.totCreditHrs);

    const inferredCredits =
      section.creditHrs == null &&
      enrolled > 0 &&
      Number.isFinite(totalCredits)
        ? totalCredits / enrolled
        : null;

    const credits =
      section.creditHrs ??
      (inferredCredits !== null &&
      Number.isInteger(inferredCredits) &&
      inferredCredits >= 1 &&
      inferredCredits <= 6
        ? inferredCredits
        : null);

    return {
      subject: getString(section, "subjCode", "ssbsectSubjCode"),
      courseNumber: getString(section, "crseNumb", "ssbsectCrseNumb"),
      title: getString(course, "title"),
      description: getString(description, "textNarrative"),

      crn,
      section: getString(section, "seqNumb", "ssbsectSeqNumb"),

      credits: fallback ? catalogCredits(course) : credits,

      attributes: attributeMap.get(crn) || [],
      instructors: instructorMap.get(crn) || [],
      meetings: meetingMap.get(crn) || [],

      seatsAvailable: numberOrNull(section.seatsAvail),
      enrollment: numberOrNull(section.enrl),
      maximumEnrollment: numberOrNull(section.maxEnrl),
      waitlistAvailable: numberOrNull(section.waitAvail),
      waitlistCount: numberOrNull(section.waitCount),
    };
  });

  // A meeting row with blank days/times is valid for asynchronous or TBA sections.
  // No meeting row at all is ambiguous: the upstream response may be truncated.
  const hasRequiredRecords = combinedCourses.every((section) =>
    courseMap.has(section.crn) && descriptionMap.has(section.crn) && meetingMap.has(section.crn)
  );
  const sectionIds = new Set(combinedCourses.map((section) => section.crn));
  // An orphan CRN in another section dataset is evidence that the enrollment
  // response may be incomplete, even if every returned section has its details.
  const allSectionsRepresented = [instructorData, courseData, descriptionData, meetingData].every((records) =>
    records.every((record) => {
      const crn = getCrn(record);
      return Boolean(crn) && sectionIds.has(crn);
    })
  );
  const cacheable = hasRequiredRecords && allSectionsRepresented && sectionIds.size === combinedCourses.length;
  // Do not report partial details as authoritative or replace a known-good cache.
  return { data: combinedCourses, complete: !fallback && cacheable, cacheable };
}

export type RetrievedSection = Awaited<ReturnType<typeof retrieveCourseSectionSnapshot>>["data"][number];

export async function retrieveCourseSections(query: { termCode: string; subjectCode: string; campusCode: string }) {
  return (await retrieveCourseSectionSnapshot(query)).data;
}
