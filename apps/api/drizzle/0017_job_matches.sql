CREATE TYPE "public"."location_fit" AS ENUM('fits', 'no', 'unclear');--> statement-breakpoint
CREATE TYPE "public"."match_filter" AS ENUM('location', 'role');--> statement-breakpoint
CREATE TABLE "job_matches" (
	"job_id" integer PRIMARY KEY NOT NULL,
	"profile_version" integer NOT NULL,
	"content_hash" text NOT NULL,
	"matcher_version" integer NOT NULL,
	"score" integer NOT NULL,
	"location" "location_fit",
	"work_mode" "work_mode",
	"skills" jsonb NOT NULL,
	"role" text,
	"filtered_by" "match_filter",
	"computed_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "job_matches" ADD CONSTRAINT "job_matches_job_id_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."jobs"("id") ON DELETE cascade ON UPDATE no action;