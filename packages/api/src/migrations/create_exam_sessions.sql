-- ============================================================
-- EduVerse: Exam mode (proctoring) sessions for quizzes & coding exams
-- Run this in your Supabase SQL Editor
-- ============================================================

CREATE TABLE IF NOT EXISTS public.exam_sessions (
  id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  kind TEXT NOT NULL CHECK (kind IN ('quiz', 'coding')),
  exam_id TEXT NOT NULL,
  student_id TEXT NOT NULL,
  student_name TEXT,
  violations INTEGER NOT NULL DEFAULT 0,
  events JSONB NOT NULL DEFAULT '[]'::jsonb,     -- [{type, at}]
  terminated BOOLEAN NOT NULL DEFAULT false,
  terminated_at TIMESTAMPTZ,
  started_at TIMESTAMPTZ DEFAULT now(),
  UNIQUE (kind, exam_id, student_id)
);
CREATE INDEX IF NOT EXISTS exam_sessions_exam_idx ON public.exam_sessions (kind, exam_id);

ALTER TABLE public.exam_sessions ENABLE ROW LEVEL SECURITY;
