ALTER TABLE "resume_emails" ALTER COLUMN "email" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "resume_contact" ADD COLUMN "full_names" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "resume_emails" ADD COLUMN "full_name" text;--> statement-breakpoint
-- The one name I had becomes the first of my list
UPDATE "resume_contact" SET "full_names" = ARRAY["full_name"] WHERE "full_name" <> '';
