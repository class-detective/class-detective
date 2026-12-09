import { NextResponse } from "next/server";
import { RMP_CAMPUSES } from "@/lib/rmpCampuses";

type JsonRecord = Record<string, unknown>;

type ProfessorRating = {
  name: string;
  rating: number | null;
  numRatings: number | null;
  profileUrl: string;
};

const teacherSearchQuery = `
  query TeacherSearchResultsPageQuery($query: TeacherSearchQuery!) {
    newSearch {
      teachers(query: $query) {
        edges {
          node {
            legacyId
            firstName
            lastName
            avgRating
            numRatings
            school { id }
          }
        }
      }
    }
  }
`;

const ratingCache = new Map<string, { rating: ProfessorRating | null; expiresAt: number }>();
const cacheDuration = 30 * 60 * 1000;

function record(value: unknown): JsonRecord | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? value as JsonRecord
    : null;
}

function normalizeName(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function asNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function isInstructorName(name: unknown): name is string {
  return typeof name === "string" && name.trim().length > 0 && name.length <= 120;
}

async function lookupProfessor(
  name: string,
  schoolId: string,
  schoolGlobalId: string,
  searchUrl: string,
): Promise<ProfessorRating | null> {
  const cacheKey = `${schoolId}:${normalizeName(name)}`;
  const cached = ratingCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) return cached.rating;

  const response = await fetch("https://www.ratemyprofessors.com/graphql", {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
      Origin: "https://www.ratemyprofessors.com",
      Referer: "https://www.ratemyprofessors.com/",
      "User-Agent": "Mozilla/5.0",
    },
    body: JSON.stringify({
      query: teacherSearchQuery,
      variables: {
        query: {
          text: name,
          schoolID: schoolGlobalId,
          fallback: true,
        },
      },
    }),
    cache: "no-store",
    signal: AbortSignal.timeout(10000),
  });

  if (!response.ok) {
    throw new Error(`Rate My Professors lookup failed with status ${response.status}.`);
  }

  const payload = record(await response.json());
  if (!payload || (Array.isArray(payload.errors) && payload.errors.length > 0)) {
    throw new Error("Rate My Professors returned an invalid response.");
  }

  const data = record(payload.data);
  const search = record(data?.newSearch);
  const teachers = record(search?.teachers);
  const edges = Array.isArray(teachers?.edges) ? teachers.edges : [];
  const wantedName = normalizeName(name);
  const inputParts = name.trim().split(/\s+/);
  const hyphenatedFirstName = inputParts[0]?.includes("-") ? inputParts[0].split("-")[0] : "";
  const abbreviatedName = hyphenatedFirstName
    ? normalizeName([hyphenatedFirstName, ...inputParts.slice(1)].join(" "))
    : "";
  const matches = edges.flatMap((edge) => {
    const node = record(record(edge)?.node);
    if (!node) return [];

    const firstName = typeof node.firstName === "string" ? node.firstName : "";
    const lastName = typeof node.lastName === "string" ? node.lastName : "";
    const candidateName = normalizeName(`${firstName} ${lastName}`);
    const school = record(node.school);
    if (school?.id !== schoolGlobalId) return [];
    if (candidateName === wantedName) return [{ node, exact: true }];
    if (abbreviatedName && candidateName === abbreviatedName) return [{ node, exact: false }];
    return [];
  });

  const exactMatches = matches.filter((match) => match.exact);
  const abbreviatedMatches = matches.filter((match) => !match.exact);
  const matchingTeachers = exactMatches.length > 0
    ? exactMatches.map((match) => match.node)
    : abbreviatedMatches.length === 1 ? [abbreviatedMatches[0].node] : [];

  const match = matchingTeachers.sort(
    (a, b) => (asNumber(b.numRatings) ?? 0) - (asNumber(a.numRatings) ?? 0),
  )[0];
  const legacyId = match?.legacyId;
  const profileId = typeof legacyId === "number" || typeof legacyId === "string"
    ? String(legacyId)
    : "";
  const rawRating = asNumber(match?.avgRating);
  const rawNumRatings = asNumber(match?.numRatings);
  const numRatings = rawNumRatings !== null && Number.isInteger(rawNumRatings) && rawNumRatings >= 0
    ? rawNumRatings
    : null;
  const rating = rawRating !== null && rawRating > 0 && rawRating <= 5 && numRatings !== 0
    ? rawRating
    : null;

  const result = match
    ? {
        name,
        rating,
        numRatings,
        profileUrl: /^\d+$/.test(profileId)
          ? `https://www.ratemyprofessors.com/professor/${profileId}`
          : searchUrl,
      }
    : null;

  ratingCache.set(cacheKey, { rating: result, expiresAt: Date.now() + cacheDuration });
  if (ratingCache.size > 500) {
    const oldestKey = ratingCache.keys().next().value;
    if (oldestKey !== undefined) ratingCache.delete(oldestKey);
  }
  return result;
}

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400 });
  }

  const input = record(body);
  const campusCode = input?.campusCode;
  const instructorNames = input?.instructors;
  if (typeof campusCode !== "string" || !Array.isArray(instructorNames) ||
      instructorNames.length === 0 || instructorNames.length > 20 ||
      !instructorNames.every(isInstructorName)) {
    return NextResponse.json({ error: "Provide a campus code and up to 20 instructor names." }, { status: 400 });
  }

  const campus = RMP_CAMPUSES.find((item) => item.code === campusCode);
  if (!campus) {
    return NextResponse.json({ error: "Unsupported campus code." }, { status: 400 });
  }

  const names = [...new Set(instructorNames.map((name) => name.trim()))];
  const schoolGlobalId = Buffer.from(`School-${campus.rmpSchoolId}`).toString("base64");
  const ratings = await Promise.all(names.map(async (name) => {
    const searchUrl = `https://www.ratemyprofessors.com/search/professors/${campus.rmpSchoolId}?q=${encodeURIComponent(name)}`;
    return await lookupProfessor(name, campus.rmpSchoolId, schoolGlobalId, searchUrl) ?? {
      name,
      rating: null,
      numRatings: null,
      profileUrl: searchUrl,
    };
  })).catch((error: unknown) => {
    console.error("Rate My Professors lookup error:", error);
    return null;
  });

  if (!ratings) {
    return NextResponse.json({ error: "Unable to retrieve Rate My Professors ratings." }, { status: 502 });
  }

  return NextResponse.json({ ratings });
}
