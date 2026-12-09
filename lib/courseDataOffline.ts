export function assertCourseDataOnline(termCode: string) {
  if (process.env.NODE_ENV === "development" && (process.env.COURSE_DATA_OFFLINE === "1" || process.env.COURSE_DATA_OFFLINE_TERM === termCode)) {
    throw new Error("Simulated UH course data outage");
  }
}
