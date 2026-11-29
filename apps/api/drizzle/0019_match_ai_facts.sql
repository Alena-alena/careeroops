ALTER TABLE "job_matches" ADD COLUMN "salary" jsonb;--> statement-breakpoint
ALTER TABLE "job_matches" ADD COLUMN "below_min" boolean;--> statement-breakpoint
ALTER TABLE "job_matches" ADD COLUMN "extracted_at" timestamp with time zone;