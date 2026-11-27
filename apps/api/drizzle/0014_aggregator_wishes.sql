CREATE TYPE "public"."aggregator_wish_kind" AS ENUM('known', 'request');--> statement-breakpoint
CREATE TABLE "aggregator_wishes" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "aggregator_wishes_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"kind" "aggregator_wish_kind" NOT NULL,
	"name" text NOT NULL,
	"why" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "aggregator_wishes_name_unique" ON "aggregator_wishes" USING btree (lower("name"));