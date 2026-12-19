-- ============================================================
-- EduVerse: meeting attendance (who joined each meeting, and for how long)
-- Run this in your Supabase SQL Editor.
-- ============================================================

CREATE TABLE IF NOT EXISTS public.meeting_attendance (
  meeting_id TEXT NOT NULL REFERENCES public.meetings(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL,
  user_name TEXT,
  user_role TEXT,
  first_joined_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  total_seconds INTEGER NOT NULL DEFAULT 0,
  join_count INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY (meeting_id, user_id)
);
CREATE INDEX IF NOT EXISTS meeting_attendance_user_idx ON public.meeting_attendance (user_id);

-- Set once the "you missed this meeting" alerts have been sent
ALTER TABLE public.meetings ADD COLUMN IF NOT EXISTS missed_alerts_sent_at TIMESTAMPTZ;

-- All access goes through server code, which checks who may see each meeting's attendance.
ALTER TABLE public.meeting_attendance ENABLE ROW LEVEL SECURITY;

NOTIFY pgrst, 'reload schema';
