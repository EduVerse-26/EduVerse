-- ============================================================
-- EduVerse: file attachments on announcements
-- Run this in your Supabase SQL Editor.
-- [{key, name, size}] - files live in the private "announcements" storage bucket
-- ============================================================
ALTER TABLE public.announcements ADD COLUMN IF NOT EXISTS attachments JSONB NOT NULL DEFAULT '[]'::jsonb;

NOTIFY pgrst, 'reload schema';
