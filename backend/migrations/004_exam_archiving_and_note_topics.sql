-- ==============================================================================
-- Migration 004: Exam Archiving/Deletion, Study Material Topics & Query Indexes
-- Run cleanly on Supabase PostgreSQL SQL Editor (idempotent)
-- ==============================================================================

ALTER TABLE public.exam_sessions
    ADD COLUMN IF NOT EXISTS is_archived BOOLEAN DEFAULT FALSE NOT NULL,
    ADD COLUMN IF NOT EXISTS archived_at TIMESTAMPTZ;

ALTER TABLE public.class_notes
    ADD COLUMN IF NOT EXISTS topic VARCHAR(150);

-- Performance composite indexes for live classrooms, exams, proctoring & notes
CREATE INDEX IF NOT EXISTS ix_exam_sessions_archived_status
    ON public.exam_sessions (is_archived, status, teacher_id);

CREATE INDEX IF NOT EXISTS ix_exam_part_exam_stu
    ON public.exam_participations (exam_id, student_id);

CREATE INDEX IF NOT EXISTS ix_stu_ans_exam_stu
    ON public.student_answers (exam_id, student_id);

CREATE INDEX IF NOT EXISTS ix_alerts_sess_created
    ON public.alerts (session_id, created_at);

CREATE INDEX IF NOT EXISTS ix_act_ev_sess_stu_type
    ON public.activity_events (session_id, student_id, event_type);

CREATE INDEX IF NOT EXISTS ix_notes_cls_pub_created
    ON public.class_notes (classroom_id, is_published, created_at DESC);

-- Widen exam_submissions.status constraint to support auto-terminated and manual review states
ALTER TABLE public.exam_submissions DROP CONSTRAINT IF EXISTS exam_submissions_status_check;
ALTER TABLE public.exam_submissions ADD CONSTRAINT exam_submissions_status_check
    CHECK (status IN ('in_progress', 'submitted', 'auto_graded', 'reviewed', 'graded', 'terminated'));

-- Refresh exams compatibility view to project new columns cleanly
CREATE OR REPLACE VIEW public.exams AS SELECT * FROM public.exam_sessions;
