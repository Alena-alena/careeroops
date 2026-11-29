CREATE TABLE "exchange_rates" (
	"currency" text PRIMARY KEY NOT NULL,
	"per_eur" numeric(18, 6) NOT NULL,
	"rate_date" date NOT NULL,
	"fetched_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "job_matches" ADD COLUMN "salary" jsonb;--> statement-breakpoint
ALTER TABLE "job_matches" ADD COLUMN "extracted_at" timestamp with time zone;