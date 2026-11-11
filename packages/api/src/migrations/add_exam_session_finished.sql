-- ============================================================
-- EduVerse: remember when a student finishes a quiz / coding exam,
-- so the exam can't be started again (unless faculty grants a re-attempt).
-- Run this in your Supabase SQL Editor.
-- ============================================================
ALTER TABLE public.exam_sessions ADD COLUMN IF NOT EXISTS finished_at TIMESTAMPTZ;

NOTIFY pgrst, 'reload schema';
