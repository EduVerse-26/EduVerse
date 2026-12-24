-- ============================================================
-- EduVerse: new internal marks scheme (out of 40)
--   Faculty enter: Mid 1 (20), Mid 2 (20), Assignment 1 (10), Assignment 2 (10), Pedagogy (5).
--   Calculated by the app: Mid (20), Assignment (10), Attendance (5) and Total (40).
-- Run this in your Supabase SQL Editor (after create_internal_marks.sql).
-- ============================================================
ALTER TABLE public.internal_marks ADD COLUMN IF NOT EXISTS mid1 NUMERIC(5,2);
ALTER TABLE public.internal_marks ADD COLUMN IF NOT EXISTS mid2 NUMERIC(5,2);
ALTER TABLE public.internal_marks ADD COLUMN IF NOT EXISTS assignment1 NUMERIC(5,2);
ALTER TABLE public.internal_marks ADD COLUMN IF NOT EXISTS assignment2 NUMERIC(5,2);
ALTER TABLE public.internal_marks ADD COLUMN IF NOT EXISTS pedagogy NUMERIC(5,2);

NOTIFY pgrst, 'reload schema';
