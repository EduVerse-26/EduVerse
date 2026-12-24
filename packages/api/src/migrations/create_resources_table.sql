-- ============================================================
-- EduVerse: Resources Table for Learning Materials & Handouts
-- Run this in your Supabase SQL Editor (Dashboard -> SQL Editor)
-- ============================================================

CREATE TABLE IF NOT EXISTS public.resources (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title TEXT NOT NULL,
  description TEXT,
  course_id TEXT,
  course_name TEXT,
  course_code TEXT,
  type TEXT DEFAULT 'document',
  file_url TEXT,
  file_name TEXT,
  file_size BIGINT,
  file_key TEXT,
  storage_provider TEXT DEFAULT 'cloudflare-r2',
  uploaded_by TEXT,
  uploaded_by_name TEXT,
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now()
);

-- Enable Row Level Security. No policies are created on purpose: the browser (anon key) can
-- neither read nor write this table. The app reads and writes it only from server code
-- (apps/web/src/app/api/resources) with the service role key, which bypasses row security.
ALTER TABLE public.resources ENABLE ROW LEVEL SECURITY;

-- Remove the old open policies if this script is re-run on an existing database
DROP POLICY IF EXISTS "Allow select for all" ON public.resources;
DROP POLICY IF EXISTS "Allow insert for all" ON public.resources;
DROP POLICY IF EXISTS "Allow update for all" ON public.resources;
DROP POLICY IF EXISTS "Allow delete for all" ON public.resources;

-- Indexes for fast filtering
CREATE INDEX IF NOT EXISTS idx_resources_course_id ON public.resources(course_id);
CREATE INDEX IF NOT EXISTS idx_resources_uploaded_by ON public.resources(uploaded_by);
CREATE INDEX IF NOT EXISTS idx_resources_created_at ON public.resources(created_at DESC);
