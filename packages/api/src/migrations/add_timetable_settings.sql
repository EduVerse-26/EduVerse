-- ============================================================
-- EduVerse: saved period timings per department and year (HOD → Timetable → Configure Times)
-- Run this in your Supabase SQL Editor.
-- ============================================================
CREATE TABLE IF NOT EXISTS public.timetable_settings (
  department_id TEXT NOT NULL DEFAULT '',
  academic_year INTEGER NOT NULL CHECK (academic_year BETWEEN 1 AND 4),
  periods JSONB NOT NULL,            -- [{ "period": 1, "startTime": "09:00", "endTime": "09:50", "isBreak": false }]
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (department_id, academic_year)
);
-- All access goes through server code, which checks the HOD's department.
ALTER TABLE public.timetable_settings ENABLE ROW LEVEL SECURITY;

NOTIFY pgrst, 'reload schema';
