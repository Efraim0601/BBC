-- QR codes never carry learner information. They contain an opaque token that
-- resolves to this durable, school-scoped verification record instead.
CREATE TABLE report_card_verification (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    school_id UUID NOT NULL REFERENCES school(id) ON DELETE CASCADE,
    verification_token UUID NOT NULL UNIQUE,
    snapshot_id UUID REFERENCES bulletin_version(id) ON DELETE SET NULL,
    student_id UUID NOT NULL REFERENCES student(id) ON DELETE RESTRICT,
    programme_class_id UUID REFERENCES school_class(id) ON DELETE SET NULL,
    reporting_period_id UUID NOT NULL REFERENCES academic_reporting_period(id) ON DELETE RESTRICT,
    locale VARCHAR(8) NOT NULL,
    snapshot_hash CHAR(64) NOT NULL,
    document_state VARCHAR(32) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (school_id, snapshot_hash, locale)
);

CREATE INDEX idx_report_card_verification_school_student
    ON report_card_verification(school_id, student_id, reporting_period_id);
