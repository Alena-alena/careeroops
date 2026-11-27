ALTER TABLE "companies" ADD COLUMN "name_key" text GENERATED ALWAYS AS (regexp_replace(btrim(regexp_replace(lower(name), '[^[:alnum:]]+', ' ', 'g')), '( (inc|llc|ltd|limited|gmbh|ag|sa|sas|bv|oy|ab|plc|corp|corporation|co|sp z o o))+$', '')) STORED;--> statement-breakpoint
ALTER TABLE "jobs" ADD COLUMN "title_key" text GENERATED ALWAYS AS (btrim(regexp_replace(lower(title), '[^[:alnum:]]+', ' ', 'g'))) STORED;--> statement-breakpoint
ALTER TABLE "jobs" ADD COLUMN "duplicate_of_id" integer;--> statement-breakpoint
ALTER TABLE "jobs" ADD CONSTRAINT "jobs_duplicate_of_id_jobs_id_fk" FOREIGN KEY ("duplicate_of_id") REFERENCES "public"."jobs"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "companies_name_key_index" ON "companies" USING btree ("name_key");--> statement-breakpoint
CREATE INDEX "jobs_title_key_index" ON "jobs" USING btree ("title_key");--> statement-breakpoint
CREATE INDEX "jobs_duplicate_of_id_index" ON "jobs" USING btree ("duplicate_of_id");