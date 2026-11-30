CREATE TABLE "fit_feedback" (
	"assessment_id" integer PRIMARY KEY NOT NULL,
	"agree" boolean NOT NULL,
	"my_verdict" "fit_verdict",
	"comment" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "fit_feedback_verdict_when_disagreeing" CHECK ("fit_feedback"."agree" = ("fit_feedback"."my_verdict" is null))
);
--> statement-breakpoint
ALTER TABLE "fit_feedback" ADD CONSTRAINT "fit_feedback_assessment_id_fit_assessments_id_fk" FOREIGN KEY ("assessment_id") REFERENCES "public"."fit_assessments"("id") ON DELETE cascade ON UPDATE no action;