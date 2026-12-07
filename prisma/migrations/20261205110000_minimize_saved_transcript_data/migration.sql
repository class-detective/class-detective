DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM "Transcript"
        WHERE "data"->>'schemaVersion' IS DISTINCT FROM '1.0'
           OR jsonb_typeof("data"->'courses') IS DISTINCT FROM 'array'
    ) THEN
        RAISE EXCEPTION 'Unexpected saved transcript format; inspect records before applying privacy migration.';
    END IF;

    UPDATE "Transcript" AS t
    SET "fileName" = 'transcript.' || t."sourceType",
        "data" = jsonb_build_object(
            'schemaVersion', t."data"->'schemaVersion',
            'courses', COALESCE((
                SELECT jsonb_agg(jsonb_build_object(
                    'term', course->'term',
                    'subject', course->'subject',
                    'courseNumber', course->'courseNumber',
                    'title', course->'title',
                    'level', course->'level',
                    'credits', course->'credits',
                    'grade', course->'grade',
                    'status', course->'status'
                ) ORDER BY ordinal)
                FROM jsonb_array_elements(t."data"->'courses') WITH ORDINALITY AS items(course, ordinal)
            ), '[]'::jsonb)
        );
END;
$$;
