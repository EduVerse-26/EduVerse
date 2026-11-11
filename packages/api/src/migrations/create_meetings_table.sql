-- ============================================================
-- EduVerse: video meetings (HOD and Faculty host; invitees join)
-- Run this in your Supabase SQL Editor.
-- ============================================================

CREATE TABLE IF NOT EXISTS public.meetings (
  id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  title TEXT NOT NULL,
  description TEXT,
  host_id TEXT NOT NULL,
  host_name TEXT,
  host_role TEXT NOT NULL CHECK (host_role IN ('hod', 'faculty')),
  department_id TEXT,
  starts_at TIMESTAMPTZ NOT NULL,
  ends_at TIMESTAMPTZ NOT NULL,
  -- Faculty invitees (HOD meetings only): 'none' | 'all' (whole department) | 'selected'
  invite_faculty TEXT NOT NULL DEFAULT 'none' CHECK (invite_faculty IN ('none', 'all', 'selected')),
  faculty_ids TEXT[] NOT NULL DEFAULT '{}',
  -- Student invitees: year (NULL = every year) and sections ({} = every section)
  include_students BOOLEAN NOT NULL DEFAULT false,
  academic_year INTEGER,
  sections TEXT[] NOT NULL DEFAULT '{}',
  ended_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS meetings_host_idx ON public.meetings (host_id, starts_at DESC);
CREATE INDEX IF NOT EXISTS meetings_department_idx ON public.meetings (department_id, starts_at DESC);

-- All access goes through server code, which checks who may see and join each meeting.
ALTER TABLE public.meetings ENABLE ROW LEVEL SECURITY;

NOTIFY pgrst, 'reload schema';
