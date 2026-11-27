CREATE TABLE "job_snapshots" (
	"job_id" integer PRIMARY KEY NOT NULL,
	"title" text NOT NULL,
	"location_raw" text,
	"description_text" text,
	"apply_url" text NOT NULL,
	"content_hash" text NOT NULL,
	"saved_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "jobs" ADD COLUMN "content_changed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "job_snapshots" ADD CONSTRAINT "job_snapshots_job_id_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."jobs"("id") ON DELETE cascade ON UPDATE no action;