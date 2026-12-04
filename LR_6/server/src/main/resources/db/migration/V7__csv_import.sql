ALTER TABLE students ADD COLUMN row_version BIGINT NOT NULL DEFAULT 0;

CREATE TABLE student_import_receipts (
    operation_id UUID PRIMARY KEY,
    actor TEXT NOT NULL,
    action TEXT NOT NULL CHECK (action IN ('created', 'updated'))
);
