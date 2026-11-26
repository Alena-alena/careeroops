CREATE TYPE "public"."application_status" AS ENUM('interested', 'not_interested', 'applied', 'interview');--> statement-breakpoint
CREATE TABLE "applications" (
	"job_id" integer PRIMARY KEY NOT NULL,
	"status" "application_status",
	"note" text,
	"applied_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "applications" ADD CONSTRAINT "applications_job_id_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."jobs"("id") ON DELETE restrict ON UPDATE no action;