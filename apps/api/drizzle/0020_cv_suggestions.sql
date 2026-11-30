CREATE TYPE "public"."suggestion_kind" AS ENUM('fact', 'skill', 'role');--> statement-breakpoint
CREATE TYPE "public"."suggestion_status" AS ENUM('pending', 'accepted', 'rejected');--> statement-breakpoint
CREATE TABLE "cv_suggestions" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "cv_suggestions_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"cv_id" integer,
	"kind" "suggestion_kind" NOT NULL,
	"data" jsonb NOT NULL,
	"key" text NOT NULL,
	"status" "suggestion_status" DEFAULT 'pending' NOT NULL,
	"llm_call_id" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"decided_at" timestamp with time zone,
	CONSTRAINT "cv_suggestions_kind_key_unique" UNIQUE("kind","key")
);
--> statement-breakpoint
ALTER TABLE "cv_suggestions" ADD CONSTRAINT "cv_suggestions_cv_id_cv_files_id_fk" FOREIGN KEY ("cv_id") REFERENCES "public"."cv_files"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cv_suggestions" ADD CONSTRAINT "cv_suggestions_llm_call_id_llm_calls_id_fk" FOREIGN KEY ("llm_call_id") REFERENCES "public"."llm_calls"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "cv_suggestions_cv_id_index" ON "cv_suggestions" USING btree ("cv_id");