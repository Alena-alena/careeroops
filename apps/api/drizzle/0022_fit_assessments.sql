CREATE TYPE "public"."fit_verdict" AS ENUM('ready', 'stretch', 'not_yet');--> statement-breakpoint
CREATE TABLE "fit_assessments" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "fit_assessments_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"job_id" integer NOT NULL,
	"profile_version" integer NOT NULL,
	"content_hash" text NOT NULL,
	"verdict" "fit_verdict" NOT NULL,
	"summary" text NOT NULL,
	"coverage" numeric(3, 2),
	"requirements" jsonb NOT NULL,
	"model" text NOT NULL,
	"prompt_version" text NOT NULL,
	"llm_call_id" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "fit_assessments" ADD CONSTRAINT "fit_assessments_job_id_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."jobs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fit_assessments" ADD CONSTRAINT "fit_assessments_llm_call_id_llm_calls_id_fk" FOREIGN KEY ("llm_call_id") REFERENCES "public"."llm_calls"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "fit_assessments_job_id_created_at_index" ON "fit_assessments" USING btree ("job_id","created_at" DESC NULLS LAST);