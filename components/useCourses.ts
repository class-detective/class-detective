
"use client";

import { useEffect, useState } from "react";
import { cachedAtFromHeaders } from "@/lib/courseSnapshot";
import { normalizeCourseNumber } from "@/lib/courseInfo";

interface Instructor {
  firstName: string;
  lastName: string;
  email: string | null;
}

interface Attribute {
  code: string;
  description: string;
}

interface Meeting {
  days: string;
  startTime: string;
  endTime: string;
  startDate: string;
  endDate: string;
  building: string;
  room: string;
  meetingType: string;
}

interface Course {
  subject: string;
  courseNumber: string;
  title: string;
  description: string;
  crn: string;
  section: string;
  credits: number | string | null;
  attributes: Attribute[];
  instructors: Instructor[];
  meetings: Meeting[];
  seatsAvailable: number | null;
  enrollment: number | null;
  maximumEnrollment: number | null;
  waitlistAvailable: number | null;
  waitlistCount: number | null;
}

export default function useCourses(
  subjectCode: string,
  termCode: string,
  campusCode: string
) {
  const [courses, setCourses] = useState<Course[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [cachedAt, setCachedAt] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();

    async function getCourses() {
      setLoading(true);
      setError("");
      setCachedAt(null);

      try {
        const params = new URLSearchParams({
          termCode,
          campusCode,
          subjectCode,
        });

        const response = await fetch(
          `/api/courses?${params.toString()}`,
          { signal: controller.signal }
        );

        if (!response.ok) {
          throw new Error(`Request failed: ${response.status}`);
        }

        const data: Course[] = await response.json();

        const courseList = data.map((course) => ({
          ...course,
          courseNumber: normalizeCourseNumber(course.courseNumber),
          attributes: course.attributes ?? [],
          instructors: course.instructors ?? [],
          meetings: course.meetings ?? [],
        }));

        courseList.sort((a, b) =>
          `${a.subject} ${a.courseNumber}`.localeCompare(
            `${b.subject} ${b.courseNumber}`,
            undefined,
            { numeric: true }
          )
        );

        if (controller.signal.aborted) return;
        setCourses(courseList);
        setCachedAt(cachedAtFromHeaders(response.headers));
      } catch (err) {
        if (controller.signal.aborted || (err instanceof Error && err.name === "AbortError")) {
          return;
        }

        setError(
          err instanceof Error
            ? err.message
            : "Something went wrong."
        );

        setCourses([]);
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    }

    getCourses();

    return () => controller.abort();
  }, [subjectCode, termCode, campusCode]);

  return { courses, loading, error, cachedAt };
}
