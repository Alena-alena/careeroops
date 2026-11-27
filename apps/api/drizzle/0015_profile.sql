CREATE TYPE "public"."fact_kind" AS ENUM('role', 'project', 'achievement', 'education', 'certification', 'language');--> statement-breakpoint
CREATE TYPE "public"."salary_currency" AS ENUM('EUR', 'USD');--> statement-breakpoint
CREATE TYPE "public"."skill_level" AS ENUM('strong', 'some', 'learning');--> statement-breakpoint
CREATE TYPE "public"."work_mode" AS ENUM('remote', 'hybrid', 'office');--> statement-breakpoint
CREATE TABLE "profile" (
	"id" integer PRIMARY KEY DEFAULT 1 NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"currency" "salary_currency" DEFAULT 'EUR' NOT NULL,
	"work_modes" "work_mode"[] DEFAULT '{}' NOT NULL,
	"countries" text[] DEFAULT '{}' NOT NULL,
	"language" text DEFAULT 'English' NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "profile_facts" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "profile_facts_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"kind" "fact_kind" NOT NULL,
	"text" text NOT NULL,
	"skills" text[] DEFAULT '{}' NOT NULL,
	"position" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "profile_skills" (
	"name" text PRIMARY KEY NOT NULL,
	"level" "skill_level" NOT NULL
);
--> statement-breakpoint
CREATE TABLE "target_roles" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "target_roles_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"title" text NOT NULL,
	"level" text NOT NULL,
	"min_salary" integer,
	"target_salary" integer,
	"note" text,
	"position" integer NOT NULL
);
