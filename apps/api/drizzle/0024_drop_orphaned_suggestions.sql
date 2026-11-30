-- Suggestions a deleted CV's read left pending (cv_id went null). Deleting a
-- CV now takes them along; these are the ones from before that. Accepted
-- and rejected rows stay: they keep an item from being suggested again.
DELETE FROM "cv_suggestions" WHERE "cv_id" IS NULL AND "status" = 'pending';
