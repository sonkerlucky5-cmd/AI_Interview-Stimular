-- Apply to local DB only; review before running against production.
BEGIN;

ALTER TABLE answer_evaluations
  ADD COLUMN IF NOT EXISTS evaluation_source VARCHAR(32) DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS evaluation_status VARCHAR(32) DEFAULT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_answer_evaluations_source'
  ) THEN
    ALTER TABLE answer_evaluations
      ADD CONSTRAINT chk_answer_evaluations_source
      CHECK (evaluation_source IS NULL OR evaluation_source IN ('ai', 'practice_estimate'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_answer_evaluations_status'
  ) THEN
    ALTER TABLE answer_evaluations
      ADD CONSTRAINT chk_answer_evaluations_status
      CHECK (evaluation_status IS NULL OR evaluation_status IN ('completed', 'unavailable'));
  END IF;
END $$;

COMMIT;
