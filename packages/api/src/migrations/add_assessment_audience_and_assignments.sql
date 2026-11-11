-- ============================================================
-- EduVerse: Year/Section targeting for quizzes & coding exams, and Assignments
-- Run this in your Supabase SQL Editor AFTER create_assessments_tables.sql
-- ============================================================

-- academic_year: 1-4 | sections: {A,B} (empty = all sections) | department_id: owner's department
ALTER TABLE public.quizzes ADD COLUMN IF NOT EXISTS academic_year INTEGER;
ALTER TABLE public.quizzes ADD COLUMN IF NOT EXISTS sections TEXT[] NOT NULL DEFAULT '{}';
ALTER TABLE public.quizzes ADD COLUMN IF NOT EXISTS department_id TEXT;

ALTER TABLE public.coding_exams ADD COLUMN IF NOT EXISTS academic_year INTEGER;
ALTER TABLE public.coding_exams ADD COLUMN IF NOT EXISTS sections TEXT[] NOT NULL DEFAULT '{}';
ALTER TABLE public.coding_exams ADD COLUMN IF NOT EXISTS department_id TEXT;

-- One attempt per student per quiz
CREATE UNIQUE INDEX IF NOT EXISTS quiz_attempts_one_per_student ON public.quiz_attempts (quiz_id, student_id);

-- ---------- Assignments ----------
CREATE TABLE IF NOT EXISTS public.assignments (
  id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  course_id TEXT,
  course_name TEXT,
  course_code TEXT,
  faculty_id TEXT,
  faculty_name TEXT,
  deadline TIMESTAMPTZ NOT NULL,
  max_marks INTEGER NOT NULL DEFAULT 100,
  allow_late BOOLEAN NOT NULL DEFAULT true,
  reference_file_key TEXT,
  reference_file_name TEXT,
  academic_year INTEGER,
  sections TEXT[] NOT NULL DEFAULT '{}',
  department_id TEXT,
  is_published BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.assignment_submissions (
  id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  assignment_id TEXT NOT NULL REFERENCES public.assignments(id) ON DELETE CASCADE,
  student_id TEXT NOT NULL,
  student_name TEXT,
  roll_number TEXT,
  section TEXT,
  text_content TEXT,
  file_key TEXT,
  file_name TEXT,
  file_size BIGINT,
  status TEXT NOT NULL DEFAULT 'submitted',   -- submitted | late | evaluated
  marks INTEGER,
  feedback TEXT,
  evaluated_at TIMESTAMPTZ,
  evaluated_by TEXT,
  submitted_at TIMESTAMPTZ DEFAULT now(),
  UNIQUE (assignment_id, student_id)
);
CREATE INDEX IF NOT EXISTS assignment_submissions_assignment_idx ON public.assignment_submissions (assignment_id);

-- All access goes through server code with the service-role key
ALTER TABLE public.assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.assignment_submissions ENABLE ROW LEVEL SECURITY;
