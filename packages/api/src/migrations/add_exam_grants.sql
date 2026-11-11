-- ============================================================
-- EduVerse: Faculty-granted re-attempts / late attempts for quizzes & coding exams
-- Run this in your Supabase SQL Editor (after RUN_ALL_assessments.sql)
-- ============================================================

-- A grant gives one student a personal attempt window for one quiz / coding exam.
CREATE TABLE IF NOT EXISTS public.exam_grants (
  id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  kind TEXT NOT NULL CHECK (kind IN ('quiz', 'coding')),
  exam_id TEXT NOT NULL,
  student_id TEXT NOT NULL,
  student_name TEXT,
  granted_by TEXT NOT NULL,
  granted_by_name TEXT,
  reason TEXT,
  available_until TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ,              -- set when the student submits (quiz)
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT now()
);
CREATE INDEX IF NOT EXISTS exam_grants_lookup_idx ON public.exam_grants (kind, exam_id, student_id);

-- Earlier quiz attempts are archived here when a re-attempt is granted (nothing is lost).
CREATE TABLE IF NOT EXISTS public.quiz_attempt_history (
  id TEXT PRIMARY KEY,
  quiz_id TEXT NOT NULL REFERENCES public.quizzes(id) ON DELETE CASCADE,
  student_id TEXT NOT NULL,
  student_name TEXT,
  answers JSONB NOT NULL DEFAULT '{}'::jsonb,
  score INTEGER,
  total_points INTEGER,
  percentage INTEGER,
  started_at TIMESTAMPTZ,
  submitted_at TIMESTAMPTZ,
  violations INTEGER,
  terminated BOOLEAN,
  archived_at TIMESTAMPTZ DEFAULT now(),
  archived_by TEXT,
  reason TEXT
);
CREATE INDEX IF NOT EXISTS quiz_attempt_history_quiz_idx ON public.quiz_attempt_history (quiz_id, student_id);

ALTER TABLE public.exam_grants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.quiz_attempt_history ENABLE ROW LEVEL SECURITY;

NOTIFY pgrst, 'reload schema';
