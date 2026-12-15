-- Apply to local DB only; review before running against production.
BEGIN;

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS tier VARCHAR(20) NOT NULL DEFAULT 'free';

COMMIT;
