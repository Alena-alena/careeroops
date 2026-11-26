-- Runs still marked running come from tests or a stopped API and will never
-- finish. Two of them for one source would make the index below fail to build.
UPDATE "ingest_runs" SET "status" = 'failed', "finished_at" = now(), "error" = 'Interrupted: the API stopped during the sync' WHERE "status" = 'running';--> statement-breakpoint
CREATE UNIQUE INDEX "ingest_runs_one_running_per_source" ON "ingest_runs" USING btree ("source_id") WHERE "ingest_runs"."status" = 'running';
