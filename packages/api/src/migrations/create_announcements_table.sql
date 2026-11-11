-- ============================================================
-- EduVerse: Role-based announcements (Admin / HOD / Faculty)
-- Run this in your Supabase SQL Editor.
-- ============================================================

CREATE TABLE IF NOT EXISTS public.announcements (
  id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  title TEXT NOT NULL,
  content TEXT NOT NULL,
  priority TEXT NOT NULL DEFAULT 'normal' CHECK (priority IN ('low', 'normal', 'high', 'urgent')),
  sender_id TEXT NOT NULL,
  sender_name TEXT,
  sender_role TEXT NOT NULL CHECK (sender_role IN ('admin', 'hod', 'faculty')),
  -- 'all', 'hod', 'faculty', 'student' or 'multiple' (e.g. HODs + Students)
  recipient_type TEXT NOT NULL,
  -- The roles that actually receive it, e.g. {faculty,student}
  recipient_roles TEXT[] NOT NULL,
  -- NULL = every department (Admin only)
  department_id TEXT,
  department_name TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS announcements_sender_idx ON public.announcements (sender_id, created_at DESC);
CREATE INDEX IF NOT EXISTS announcements_audience_idx ON public.announcements USING GIN (recipient_roles);

-- All access goes through server code, which enforces who may post and who may read.
-- RLS with no policies blocks direct browser access to this table.
ALTER TABLE public.announcements ENABLE ROW LEVEL SECURITY;

NOTIFY pgrst, 'reload schema';
