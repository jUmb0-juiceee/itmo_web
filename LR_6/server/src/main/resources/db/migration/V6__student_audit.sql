CREATE TABLE student_event_outbox (
    event_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    payload JSONB NOT NULL
);

CREATE SCHEMA student_audit;

CREATE TABLE student_audit.events (
    event_id BIGINT PRIMARY KEY,
    payload JSONB NOT NULL
);
