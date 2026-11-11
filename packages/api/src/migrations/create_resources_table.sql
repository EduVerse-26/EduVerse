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

-- Enable Row Level Security
ALTER TABLE public.resources ENABLE ROW LEVEL SECURITY;

-- Drop existing policies if re-running
DROP POLICY IF EXISTS "Allow select for all" ON public.resources;
DROP POLICY IF EXISTS "Allow insert for all" ON public.resources;
DROP POLICY IF EXISTS "Allow update for all" ON public.resources;
DROP POLICY IF EXISTS "Allow delete for all" ON public.resources;

-- Policies allowing access
CREATE POLICY "Allow select for all" ON public.resources
  FOR SELECT USING (true);

CREATE POLICY "Allow insert for all" ON public.resources
  FOR INSERT WITH CHECK (true);

CREATE POLICY "Allow update for all" ON public.resources
  FOR UPDATE USING (true);

CREATE POLICY "Allow delete for all" ON public.resources
  FOR DELETE USING (true);

-- Indexes for fast filtering
CREATE INDEX IF NOT EXISTS idx_resources_course_id ON public.resources(course_id);
CREATE INDEX IF NOT EXISTS idx_resources_uploaded_by ON public.resources(uploaded_by);
CREATE INDEX IF NOT EXISTS idx_resources_created_at ON public.resources(created_at DESC);
