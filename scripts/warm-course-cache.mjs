const [origin, termCode = "202730", campusCode = "MAN", ...requestedSubjects] = process.argv.slice(2);
if (!origin || !/^\d{4}(10|13|30|33|40|43)$/.test(termCode) || !/^(HAW|HON|KAP|KAU|LEE|HIL|MAN|MAU|WOA|WIN)$/.test(campusCode)) {
  console.error("Usage: node scripts/warm-course-cache.mjs <app-origin> <termCode> <campusCode> [subjectCode ...]");
  process.exit(1);
}
const base = new URL(origin);
if (!["http:", "https:"].includes(base.protocol) || base.username || base.password || base.pathname !== "/" || base.search || base.hash) {
  throw new Error("Provide only the application's origin, without credentials or a path.");
}
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function request(path, subjectCode) {
  const url = new URL(path, base);
  url.searchParams.set("termCode", termCode);
  url.searchParams.set("campusCode", campusCode);
  if (subjectCode) url.searchParams.set("subjectCode", subjectCode);
  const response = await fetch(url, { signal: AbortSignal.timeout(30000), cache: "no-store" });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const data = await response.json();
  if (!Array.isArray(data)) throw new Error("Unexpected response");
  return { data, source: response.headers.get("X-Course-Data-Source"), completeness: response.headers.get("X-Course-Data-Completeness"), status: response.headers.get("X-Course-Cache-Status") };
}

console.log(`Warming ${base.origin} for ${termCode} ${campusCode}`);
const subjectsResult = await request("/api/subjects");
if (!["saved", "retained"].includes(subjectsResult.status)) throw new Error("Department snapshot was not saved. Check the migration and database logs before warming courses.");
if (subjectsResult.source !== "live") console.warn("Using the saved department list; UH may still be unavailable.");
const subjects = [...new Set(requestedSubjects.length ? requestedSubjects.map((subject) => subject.toUpperCase()) : subjectsResult.data)].sort();
if (!subjects.every((subject) => typeof subject === "string" && /^[A-Z][A-Z0-9]{0,9}$/.test(subject))) throw new Error("Invalid subject code");
let complete = 0;
let partial = 0;
let cached = 0;
let failed = 0;
let retained = 0;
let retainedComplete = 0;
let empty = 0;
let consecutiveFailures = 0;
for (const [index, subject] of subjects.entries()) {
  try {
    const result = await request("/api/courses", subject);
    if (result.source === "live" && result.data.length === 0) {
      empty++;
      consecutiveFailures++;
      console.log(`${index + 1}/${subjects.length} ${subject}: empty response; not cached`);
    } else if (result.source === "cached" && result.status === "retained") {
      cached++;
      consecutiveFailures++;
      console.log(`${index + 1}/${subjects.length} ${subject}: already cached (${result.data.length} sections); not refreshed`);
    } else if (result.source === "live" && result.status === "retained") {
      retained++;
      if (result.completeness === "complete") retainedComplete++;
      consecutiveFailures = 0;
      console.log(`${index + 1}/${subjects.length} ${subject}: existing snapshot retained; not refreshed (${result.completeness} live response)`);
    } else if (result.source === "live" && result.status === "saved" && result.completeness === "complete") {
      complete++;
      consecutiveFailures = 0;
      console.log(`${index + 1}/${subjects.length} ${subject}: complete (${result.data.length} sections)`);
    } else if (result.source === "live" && result.status === "saved" && result.completeness === "partial") {
      partial++;
      consecutiveFailures = 0;
      console.log(`${index + 1}/${subjects.length} ${subject}: partial (${result.data.length} sections); saved`);
    } else {
      throw new Error("Snapshot was not saved or returned unexpected cache metadata");
    }
  } catch (error) {
    failed++;
    consecutiveFailures++;
    console.error(`${index + 1}/${subjects.length} ${subject}: ${error.message}`);
  }
  if (consecutiveFailures >= 5) {
    console.warn("Stopping after five consecutive failures or cached responses to avoid adding load to UH.");
    break;
  }
  if (index < subjects.length - 1) await wait(1000);
}
console.log(`Complete: ${complete}; partial: ${partial}; already cached: ${cached}; retained: ${retained}; empty: ${empty}; failed: ${failed}; not attempted: ${subjects.length - complete - partial - cached - retained - empty - failed}`);
if (complete + retainedComplete !== subjects.length) process.exitCode = 1;
