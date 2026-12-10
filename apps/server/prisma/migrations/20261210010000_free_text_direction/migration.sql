-- Cardinal direction becomes free text typed by the user. The old enum column stays (nullable) for zero-downtime deploys.
ALTER TABLE "InstallationRow" ADD COLUMN "directionText" TEXT;

UPDATE "InstallationRow"
SET "directionText" = CASE "direction"
  WHEN 'N' THEN 'North'
  WHEN 'E' THEN 'East'
  WHEN 'S' THEN 'South'
  WHEN 'W' THEN 'West'
END
WHERE "directionText" IS NULL;

ALTER TABLE "InstallationRow" ALTER COLUMN "direction" DROP NOT NULL;
