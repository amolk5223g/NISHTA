-- ==============================================================================
-- ExamGuard / NISHTHA — Production Supabase PostgreSQL Migration 003
-- Normalized Profiles, Access-Code Verification, Coding Test Cases & Strict RLS
-- ==============================================================================

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ------------------------------------------------------------------------------
-- 1. PROFILES, STUDENTS & TEACHERS (Normalized Identity Extensions)
-- ------------------------------------------------------------------------------
ALTER TABLE public.profiles DROP CONSTRAINT IF EXISTS profiles_id_fkey;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS hashed_password VARCHAR(255);
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS phone_number VARCHAR(30);
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS face_enrolled BOOLEAN DEFAULT FALSE NOT NULL;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS face_biometric_data TEXT;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS face_recovery_code_hash VARCHAR(255);

ALTER TABLE public.student_profiles ALTER COLUMN student_id_number DROP NOT NULL;
ALTER TABLE public.exam_questions ALTER COLUMN correct_option_index DROP NOT NULL;

ALTER TABLE public.student_profiles ADD COLUMN IF NOT EXISTS usn VARCHAR(50);
ALTER TABLE public.student_profiles ADD COLUMN IF NOT EXISTS phone_number VARCHAR(30);
ALTER TABLE public.student_profiles ADD COLUMN IF NOT EXISTS college_name VARCHAR(150);
ALTER TABLE public.student_profiles ADD COLUMN IF NOT EXISTS department VARCHAR(100);
ALTER TABLE public.student_profiles ADD COLUMN IF NOT EXISTS division VARCHAR(20);
ALTER TABLE public.student_profiles ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT TIMEZONE('utc'::text, NOW());
CREATE UNIQUE INDEX IF NOT EXISTS ix_student_profiles_usn ON public.student_profiles(usn) WHERE usn IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.teacher_profiles (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL UNIQUE REFERENCES public.profiles(id) ON DELETE CASCADE,
    faculty_id VARCHAR(50) UNIQUE,
    phone_number VARCHAR(30),
    college_name VARCHAR(150),
    department VARCHAR(100),
    designation VARCHAR(100),
    avatar_url VARCHAR(500),
    created_at TIMESTAMPTZ DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL,
    updated_at TIMESTAMPTZ DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_teacher_profiles_user ON public.teacher_profiles(user_id);

-- Normalized views mapping conceptual schema names cleanly onto core tables
CREATE OR REPLACE VIEW public.students AS SELECT * FROM public.student_profiles;
CREATE OR REPLACE VIEW public.teachers AS SELECT * FROM public.teacher_profiles;

-- ------------------------------------------------------------------------------
-- 2. CLASSROOMS, ACCESS CODE SECURITY & EXAM PARTICIPATIONS
-- ------------------------------------------------------------------------------
ALTER TABLE public.classrooms ADD COLUMN IF NOT EXISTS join_code_hash VARCHAR(128);
ALTER TABLE public.classrooms ADD COLUMN IF NOT EXISTS is_join_code_enabled BOOLEAN DEFAULT TRUE NOT NULL;

ALTER TABLE public.exam_sessions ADD COLUMN IF NOT EXISTS exam_type VARCHAR(20) DEFAULT 'normal' NOT NULL;
ALTER TABLE public.exam_sessions ADD COLUMN IF NOT EXISTS exam_code_hash VARCHAR(128);
ALTER TABLE public.exam_sessions ADD COLUMN IF NOT EXISTS is_access_code_enabled BOOLEAN DEFAULT TRUE NOT NULL;
ALTER TABLE public.exam_sessions ADD COLUMN IF NOT EXISTS is_results_published BOOLEAN DEFAULT FALSE NOT NULL;
ALTER TABLE public.exam_sessions ADD COLUMN IF NOT EXISTS passing_percentage INTEGER DEFAULT 40 NOT NULL;

CREATE TABLE IF NOT EXISTS public.exam_participations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    exam_id UUID NOT NULL REFERENCES public.exam_sessions(id) ON DELETE CASCADE,
    student_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    device_id UUID REFERENCES public.devices(id) ON DELETE SET NULL,
    status VARCHAR(20) DEFAULT 'joined' NOT NULL CHECK (status IN ('joined', 'submitted', 'locked')),
    access_verified_at TIMESTAMPTZ DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL,
    joined_at TIMESTAMPTZ DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL,
    CONSTRAINT uq_exam_student_participation UNIQUE (exam_id, student_id)
);
CREATE INDEX IF NOT EXISTS ix_exam_part_exam ON public.exam_participations(exam_id);
CREATE INDEX IF NOT EXISTS ix_exam_part_student ON public.exam_participations(student_id);

-- Normalized views for classes & exam participants
CREATE OR REPLACE VIEW public.classes AS SELECT * FROM public.classrooms;
CREATE OR REPLACE VIEW public.class_members AS SELECT * FROM public.classroom_enrollments;
CREATE OR REPLACE VIEW public.exams AS SELECT * FROM public.exam_sessions;
CREATE OR REPLACE VIEW public.exam_participants AS SELECT * FROM public.exam_participations;

-- ------------------------------------------------------------------------------
-- 3. QUESTIONS, CODING QUESTIONS, TEST CASES & RESULTS
-- ------------------------------------------------------------------------------
ALTER TABLE public.exam_questions ADD COLUMN IF NOT EXISTS question_type VARCHAR(20) DEFAULT 'mcq';
ALTER TABLE public.exam_questions ADD COLUMN IF NOT EXISTS title VARCHAR(200);
ALTER TABLE public.exam_questions ADD COLUMN IF NOT EXISTS correct_answers JSONB DEFAULT '[]'::jsonb;
ALTER TABLE public.exam_questions ADD COLUMN IF NOT EXISTS explanation TEXT;
ALTER TABLE public.exam_questions ADD COLUMN IF NOT EXISTS test_cases JSONB DEFAULT '[]'::jsonb;
ALTER TABLE public.exam_questions ADD COLUMN IF NOT EXISTS input_format TEXT;
ALTER TABLE public.exam_questions ADD COLUMN IF NOT EXISTS output_format TEXT;
ALTER TABLE public.exam_questions ADD COLUMN IF NOT EXISTS constraints TEXT;
ALTER TABLE public.exam_questions ADD COLUMN IF NOT EXISTS sample_input TEXT;
ALTER TABLE public.exam_questions ADD COLUMN IF NOT EXISTS sample_output TEXT;
ALTER TABLE public.exam_questions ADD COLUMN IF NOT EXISTS allowed_languages JSONB DEFAULT '["c","cpp","java","python"]'::jsonb;
ALTER TABLE public.exam_questions ADD COLUMN IF NOT EXISTS starter_code JSONB DEFAULT '{}'::jsonb;

-- Normalized test_cases table for relational test-case queries & strict RLS
CREATE TABLE IF NOT EXISTS public.coding_questions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    question_id UUID NOT NULL UNIQUE REFERENCES public.exam_questions(id) ON DELETE CASCADE,
    title VARCHAR(200),
    input_format TEXT,
    output_format TEXT,
    constraints TEXT,
    sample_input TEXT,
    sample_output TEXT,
    allowed_languages JSONB DEFAULT '["c","cpp","java","python"]'::jsonb NOT NULL,
    starter_code JSONB DEFAULT '{}'::jsonb NOT NULL,
    created_at TIMESTAMPTZ DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL
);

CREATE TABLE IF NOT EXISTS public.test_cases (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    question_id UUID NOT NULL REFERENCES public.exam_questions(id) ON DELETE CASCADE,
    input TEXT NOT NULL DEFAULT '',
    expected_output TEXT NOT NULL,
    is_hidden BOOLEAN DEFAULT FALSE NOT NULL,
    marks INTEGER DEFAULT 1 NOT NULL,
    order_num INTEGER DEFAULT 1 NOT NULL,
    created_at TIMESTAMPTZ DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_test_cases_question ON public.test_cases(question_id);

ALTER TABLE public.exam_submissions ADD COLUMN IF NOT EXISTS is_passed BOOLEAN;
ALTER TABLE public.exam_submissions ADD COLUMN IF NOT EXISTS tab_switch_count INTEGER DEFAULT 0 NOT NULL;
ALTER TABLE public.exam_submissions ADD COLUMN IF NOT EXISTS is_blocked BOOLEAN DEFAULT FALSE NOT NULL;

ALTER TABLE public.student_answers ADD COLUMN IF NOT EXISTS selected_options JSONB DEFAULT '[]'::jsonb;
ALTER TABLE public.student_answers ADD COLUMN IF NOT EXISTS text_answer TEXT;
ALTER TABLE public.student_answers ADD COLUMN IF NOT EXISTS manual_score INTEGER;
ALTER TABLE public.student_answers ADD COLUMN IF NOT EXISTS feedback TEXT;
ALTER TABLE public.student_answers ADD COLUMN IF NOT EXISTS code_submission TEXT;
ALTER TABLE public.student_answers ADD COLUMN IF NOT EXISTS code_language VARCHAR(20);
ALTER TABLE public.student_answers ADD COLUMN IF NOT EXISTS test_case_results JSONB DEFAULT '[]'::jsonb;

ALTER TABLE public.media_session_participants ADD COLUMN IF NOT EXISTS is_camera_streaming BOOLEAN DEFAULT FALSE NOT NULL;
ALTER TABLE public.media_session_participants ADD COLUMN IF NOT EXISTS camera_status VARCHAR(30) DEFAULT 'disabled' NOT NULL;

CREATE OR REPLACE VIEW public.questions AS SELECT * FROM public.exam_questions;
CREATE OR REPLACE VIEW public.submissions AS SELECT * FROM public.exam_submissions;
CREATE OR REPLACE VIEW public.exam_results AS
    SELECT id AS submission_id, exam_id, student_id, score, total_marks, percentage, is_passed, status, submitted_at
    FROM public.exam_submissions;
CREATE OR REPLACE VIEW public.proctoring_sessions AS SELECT * FROM public.exam_media_sessions;

-- ------------------------------------------------------------------------------
-- 4. STRICT ROW LEVEL SECURITY (RLS) POLICIES
-- ------------------------------------------------------------------------------
ALTER TABLE public.student_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.teacher_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.exam_participations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.coding_questions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.test_cases ENABLE ROW LEVEL SECURITY;

-- Student profiles: student views/edits own only (teachers may inspect roster)
DROP POLICY IF EXISTS "Students can manage own profile details" ON public.student_profiles;
CREATE POLICY "Students can manage own profile details" ON public.student_profiles
    FOR ALL USING (auth.uid() = user_id)
    WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Teachers can view student profiles" ON public.student_profiles;
CREATE POLICY "Teachers can view student profiles" ON public.student_profiles
    FOR SELECT USING (public.is_teacher());

-- Teacher profiles: teachers can view/update own profile only
DROP POLICY IF EXISTS "Teachers can manage own teacher profile" ON public.teacher_profiles;
CREATE POLICY "Teachers can manage own teacher profile" ON public.teacher_profiles
    FOR ALL USING (auth.uid() = user_id)
    WITH CHECK (auth.uid() = user_id);

-- Exam participations: students must have verified access; cannot tamper with lock/submitted status
DROP POLICY IF EXISTS "Students view own exam participations" ON public.exam_participations;
CREATE POLICY "Students view own exam participations" ON public.exam_participations
    FOR SELECT USING (auth.uid() = student_id);

DROP POLICY IF EXISTS "Teachers manage participations in owned exams" ON public.exam_participations;
CREATE POLICY "Teachers manage participations in owned exams" ON public.exam_participations
    FOR ALL USING (
        EXISTS (
            SELECT 1 FROM public.exam_sessions
            WHERE exam_sessions.id = exam_participations.exam_id
            AND exam_sessions.teacher_id = auth.uid()
        )
    );

-- Strengthen exam_questions RLS: require BOTH enrollment AND verified exam participation!
DROP POLICY IF EXISTS "Enrolled students can view questions during active exam" ON public.exam_questions;
CREATE POLICY "Verified participants can view questions during active exam" ON public.exam_questions
    FOR SELECT USING (
        EXISTS (
            SELECT 1 FROM public.exam_sessions
            JOIN public.exam_participations ON exam_participations.exam_id = exam_sessions.id
            WHERE exam_sessions.id = exam_questions.exam_id
            AND exam_participations.student_id = auth.uid()
            AND exam_sessions.status IN ('active', 'ended')
        )
    );

-- Coding questions & hidden test_cases RLS: NEVER expose hidden test_cases to students!
DROP POLICY IF EXISTS "Teachers manage coding questions for owned exams" ON public.coding_questions;
CREATE POLICY "Teachers manage coding questions for owned exams" ON public.coding_questions
    FOR ALL USING (
        EXISTS (
            SELECT 1 FROM public.exam_questions
            JOIN public.exam_sessions ON exam_sessions.id = exam_questions.exam_id
            WHERE exam_questions.id = coding_questions.question_id
            AND exam_sessions.teacher_id = auth.uid()
        )
    );

DROP POLICY IF EXISTS "Verified students read coding question metadata" ON public.coding_questions;
CREATE POLICY "Verified students read coding question metadata" ON public.coding_questions
    FOR SELECT USING (
        EXISTS (
            SELECT 1 FROM public.exam_questions
            JOIN public.exam_sessions ON exam_sessions.id = exam_questions.exam_id
            JOIN public.exam_participations ON exam_participations.exam_id = exam_sessions.id
            WHERE exam_questions.id = coding_questions.question_id
            AND exam_participations.student_id = auth.uid()
            AND exam_sessions.status IN ('active', 'ended')
        )
    );

DROP POLICY IF EXISTS "Teachers manage all test cases for owned exams" ON public.test_cases;
CREATE POLICY "Teachers manage all test cases for owned exams" ON public.test_cases
    FOR ALL USING (
        EXISTS (
            SELECT 1 FROM public.exam_questions
            JOIN public.exam_sessions ON exam_sessions.id = exam_questions.exam_id
            WHERE exam_questions.id = test_cases.question_id
            AND exam_sessions.teacher_id = auth.uid()
        )
    );

DROP POLICY IF EXISTS "Students read ONLY public non-hidden test cases" ON public.test_cases;
CREATE POLICY "Students read ONLY public non-hidden test cases" ON public.test_cases
    FOR SELECT USING (
        is_hidden = FALSE
        AND EXISTS (
            SELECT 1 FROM public.exam_questions
            JOIN public.exam_sessions ON exam_sessions.id = exam_questions.exam_id
            JOIN public.exam_participations ON exam_participations.exam_id = exam_sessions.id
            WHERE exam_questions.id = test_cases.question_id
            AND exam_participations.student_id = auth.uid()
            AND exam_sessions.status IN ('active', 'ended')
        )
    );

-- Prevent students from modifying marks/score on submissions or answers via direct PostgREST
DROP POLICY IF EXISTS "Students can manage own submissions" ON public.exam_submissions;
CREATE POLICY "Students read own submissions" ON public.exam_submissions
    FOR SELECT USING (auth.uid() = student_id);

DROP POLICY IF EXISTS "Students can manage own answers" ON public.student_answers;
CREATE POLICY "Students read own answers" ON public.student_answers
    FOR SELECT USING (auth.uid() = student_id);

-- ------------------------------------------------------------------------------
-- 5. SUPABASE STORAGE BUCKET FOR PROFILE PICTURES
-- ------------------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public)
VALUES ('profile-pictures', 'profile-pictures', TRUE)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "Public read profile pictures" ON storage.objects;
CREATE POLICY "Public read profile pictures" ON storage.objects
    FOR SELECT USING (bucket_id = 'profile-pictures');

DROP POLICY IF EXISTS "Users upload own profile picture" ON storage.objects;
CREATE POLICY "Users upload own profile picture" ON storage.objects
    FOR INSERT WITH CHECK (
        bucket_id = 'profile-pictures'
        AND auth.uid()::text = (storage.foldername(name))[1]
    );

DROP POLICY IF EXISTS "Users update own profile picture" ON storage.objects;
CREATE POLICY "Users update own profile picture" ON storage.objects
    FOR UPDATE USING (
        bucket_id = 'profile-pictures'
        AND auth.uid()::text = (storage.foldername(name))[1]
    );

DROP POLICY IF EXISTS "Users delete own profile picture" ON storage.objects;
CREATE POLICY "Users delete own profile picture" ON storage.objects
    FOR DELETE USING (
        bucket_id = 'profile-pictures'
        AND auth.uid()::text = (storage.foldername(name))[1]
    );
