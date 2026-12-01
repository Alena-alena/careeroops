ALTER TABLE "profile" ADD COLUMN "fit_version" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
-- Assessments and resumes keep the version they were made at: the new
-- counter starts where the old one is, so nothing changes state today
UPDATE "profile" SET "fit_version" = "version";
