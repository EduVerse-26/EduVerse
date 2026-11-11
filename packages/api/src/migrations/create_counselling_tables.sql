-- ============================================================
-- EduVerse: Counselling - staff choose their students and chat one-to-one
-- Run this in your Supabase SQL Editor.
-- ============================================================

-- Who counsels whom. UNIQUE(student_id): each student has exactly one counsellor.
CREATE TABLE IF NOT EXISTS public.counselling_assignments (
  id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  counsellor_id TEXT NOT NULL,
  counsellor_name TEXT,
  counsellor_role TEXT NOT NULL CHECK (counsellor_role IN ('hod', 'faculty')),
  student_id TEXT NOT NULL UNIQUE,
  department_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS counselling_assignments_counsellor_idx ON public.counselling_assignments (counsellor_id);

CREATE TABLE IF NOT EXISTS public.counselling_messages (
  id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  student_id TEXT NOT NULL,
  counsellor_id TEXT NOT NULL,
  sender_id TEXT NOT NULL,
  sender_role TEXT NOT NULL,
  content TEXT NOT NULL,
  read_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS counselling_messages_thread_idx ON public.counselling_messages (student_id, counsellor_id, created_at DESC);

-- All access goes through server code, which checks the counsellor-student link.
-- RLS with no policies blocks direct browser access to these private chats.
ALTER TABLE public.counselling_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.counselling_messages ENABLE ROW LEVEL SECURITY;

NOTIFY pgrst, 'reload schema';
