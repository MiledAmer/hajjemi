-- Public URL slug for barber profiles, backfilled from businessName.
ALTER TABLE "barber_profiles" ADD COLUMN "slug" TEXT;

UPDATE "barber_profiles"
SET "slug" = trim(both '-' from regexp_replace(
  translate(lower("businessName"), 'àáâäãéèêëîïíìôöóòõùûüúçñ', 'aaaaaeeeeiiiiooooouuuucn'),
  '[^a-z0-9]+', '-', 'g'));

UPDATE "barber_profiles" SET "slug" = 'barber' WHERE "slug" = '';

-- Duplicates: keep the oldest as-is, suffix the rest with the end of their id.
UPDATE "barber_profiles" b
SET "slug" = b."slug" || '-' || right(b."id", 6)
FROM (
  SELECT "id", row_number() OVER (PARTITION BY "slug" ORDER BY "createdAt") AS rn
  FROM "barber_profiles"
) d
WHERE d."id" = b."id" AND d.rn > 1;

ALTER TABLE "barber_profiles" ALTER COLUMN "slug" SET NOT NULL;

CREATE UNIQUE INDEX "barber_profiles_slug_key" ON "barber_profiles"("slug");
