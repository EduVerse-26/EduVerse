-- ============================================================
-- EduVerse: Quizzes & Coding Exams
-- Run this in your Supabase SQL Editor (Dashboard -> SQL Editor)
-- ============================================================

-- ---------- Quizzes ----------
CREATE TABLE IF NOT EXISTS public.quizzes (
  id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  title TEXT NOT NULL,
  description TEXT,
  course_id TEXT,
  course_name TEXT,
  course_code TEXT,
  faculty_id TEXT,
  faculty_name TEXT,
  duration INTEGER NOT NULL DEFAULT 30,
  start_time TIMESTAMPTZ,
  end_time TIMESTAMPTZ,
  questions JSONB NOT NULL DEFAULT '[]'::jsonb,
  total_points INTEGER NOT NULL DEFAULT 0,
  batch TEXT,
  section TEXT,
  is_published BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.quiz_attempts (
  id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  quiz_id TEXT NOT NULL REFERENCES public.quizzes(id) ON DELETE CASCADE,
  student_id TEXT NOT NULL,
  student_name TEXT,
  answers JSONB NOT NULL DEFAULT '{}'::jsonb,
  score INTEGER,
  total_points INTEGER,
  percentage INTEGER,
  started_at TIMESTAMPTZ DEFAULT now(),
  submitted_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS quiz_attempts_quiz_id_idx ON public.quiz_attempts(quiz_id);

-- ---------- Coding Exams ----------
CREATE TABLE IF NOT EXISTS public.coding_exams (
  id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  title TEXT NOT NULL,
  description TEXT,
  course_id TEXT,
  course_name TEXT,
  course_code TEXT,
  faculty_id TEXT,
  faculty_name TEXT,
  duration INTEGER NOT NULL DEFAULT 120,
  start_time TIMESTAMPTZ,
  end_time TIMESTAMPTZ,
  problems JSONB NOT NULL DEFAULT '[]'::jsonb,
  total_points INTEGER NOT NULL DEFAULT 0,
  batch TEXT,
  section TEXT,
  allowed_languages TEXT[] NOT NULL DEFAULT ARRAY['python','java','cpp'],
  is_published BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.code_submissions (
  id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  exam_id TEXT NOT NULL REFERENCES public.coding_exams(id) ON DELETE CASCADE,
  problem_id TEXT NOT NULL,
  student_id TEXT NOT NULL,
  student_name TEXT,
  language TEXT NOT NULL,
  code TEXT NOT NULL,
  verdict TEXT NOT NULL DEFAULT 'pending',
  score INTEGER NOT NULL DEFAULT 0,
  max_score INTEGER NOT NULL DEFAULT 0,
  execution_time DOUBLE PRECISION,
  memory_used DOUBLE PRECISION,
  test_case_results JSONB NOT NULL DEFAULT '[]'::jsonb,
  submitted_at TIMESTAMPTZ DEFAULT now()
);
CREATE INDEX IF NOT EXISTS code_submissions_exam_id_idx ON public.code_submissions(exam_id);

-- ---------- Row Level Security ----------
-- All reads/writes go through server actions using the service-role key,
-- so RLS is enabled with no public policies (service role bypasses RLS).
ALTER TABLE public.quizzes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.quiz_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.coding_exams ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.code_submissions ENABLE ROW LEVEL SECURITY;
