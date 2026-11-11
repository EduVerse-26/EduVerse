-- ============================================================
-- EduVerse: internal (continuous assessment) marks entered by faculty
-- Midterm out of 30, assignment out of 10, quiz out of 10 (total 50).
-- Run this in your Supabase SQL Editor.
-- ============================================================
CREATE TABLE IF NOT EXISTS public.internal_marks (
  id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  course_id TEXT NOT NULL,
  course_code TEXT,
  course_name TEXT,
  department_id TEXT,
  academic_year INTEGER NOT NULL,
  section TEXT NOT NULL,
  student_id TEXT NOT NULL,
  student_name TEXT,
  roll_number TEXT,
  midterm NUMERIC(5,2),
  assignment NUMERIC(5,2),
  quiz NUMERIC(5,2),
  updated_by TEXT,
  updated_by_name TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (course_id, student_id)
);
CREATE INDEX IF NOT EXISTS internal_marks_class_idx ON public.internal_marks (course_id, academic_year, section);
CREATE INDEX IF NOT EXISTS internal_marks_student_idx ON public.internal_marks (student_id);
-- All access goes through server code, which checks the faculty teaches the class.
ALTER TABLE public.internal_marks ENABLE ROW LEVEL SECURITY;

NOTIFY pgrst, 'reload schema';
