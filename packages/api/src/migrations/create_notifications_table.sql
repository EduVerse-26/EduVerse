-- ============================================================
-- EduVerse: per-user notifications (the header bell, all roles)
-- Run this in your Supabase SQL Editor.
-- ============================================================

CREATE TABLE IF NOT EXISTS public.notifications (
  id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  user_id TEXT NOT NULL,
  title TEXT NOT NULL,
  message TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL DEFAULT 'general',
  link TEXT,
  -- What this notification is about, e.g. 'quiz:<id>'. One row per user per subject.
  dedupe_key TEXT NOT NULL,
  read_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, dedupe_key)
);
CREATE INDEX IF NOT EXISTS notifications_user_idx ON public.notifications (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS notifications_key_idx ON public.notifications (dedupe_key);

-- All access goes through server code, which only ever returns the signed-in user's rows.
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;

NOTIFY pgrst, 'reload schema';
