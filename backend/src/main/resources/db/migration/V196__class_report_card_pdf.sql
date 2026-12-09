-- A class printout is one multipage PDF, in addition to the archive of
-- individual files retained for filing and individual reprints.
ALTER TABLE bulletin_batch_job
    ADD COLUMN IF NOT EXISTS class_pdf_storage_key VARCHAR(500),
    ADD COLUMN IF NOT EXISTS class_pdf_sha256 CHAR(64),
    ADD COLUMN IF NOT EXISTS class_pdf_size_bytes BIGINT;
