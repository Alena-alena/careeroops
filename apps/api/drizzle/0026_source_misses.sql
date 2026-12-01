CREATE TYPE "public"."source_miss_status" AS ENUM('not_found', 'unsupported', 'unavailable', 'aggregator');--> statement-breakpoint
CREATE TABLE "source_misses" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "source_misses_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"input" text NOT NULL,
	"input_key" text NOT NULL,
	"status" "source_miss_status" NOT NULL,
	"provider" "source_provider",
	"board_id" text,
	"detail" text,
	"times" integer DEFAULT 1 NOT NULL,
	"first_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_checked_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "source_misses_input_key_unique" UNIQUE("input_key")
);
