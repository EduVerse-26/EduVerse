-- ============================================================
-- EduVerse: saved timetable + class attendance
-- Run this in your Supabase SQL Editor.
-- ============================================================

-- Weekly timetable, one row per class period (edited by the HOD)
CREATE TABLE IF NOT EXISTS public.timetable_slots (
  id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  department_id TEXT,
  academic_year INTEGER NOT NULL CHECK (academic_year BETWEEN 1 AND 4),
  batch TEXT,
  section TEXT NOT NULL,
  day TEXT NOT NULL CHECK (day IN ('monday','tuesday','wednesday','thursday','friday','saturday','sunday')),
  period INTEGER NOT NULL,
  start_time TEXT NOT NULL,          -- 'HH:MM', campus local time (IST)
  end_time TEXT NOT NULL,
  type TEXT NOT NULL DEFAULT 'lecture',
  course_id TEXT,
  course_name TEXT,
  course_code TEXT,
  faculty_id TEXT,
  faculty_name TEXT,
  room TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS timetable_class_idx ON public.timetable_slots (department_id, academic_year, section);
CREATE INDEX IF NOT EXISTS timetable_faculty_idx ON public.timetable_slots (faculty_id, day);

-- One attendance session per class period per date
CREATE TABLE IF NOT EXISTS public.attendance_sessions (
  id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  slot_id TEXT NOT NULL,
  date DATE NOT NULL,                -- campus local date (IST)
  department_id TEXT,
  academic_year INTEGER NOT NULL,
  section TEXT NOT NULL,
  period INTEGER,
  start_time TEXT NOT NULL,
  end_time TEXT,
  course_id TEXT,
  course_name TEXT,
  course_code TEXT,
  faculty_id TEXT NOT NULL,          -- timetable owner of the class
  faculty_name TEXT,
  delegated_to TEXT,                 -- faculty asked to post instead ("Assign")
  delegated_to_name TEXT,
  posted_by TEXT,
  posted_by_name TEXT,
  posted_at TIMESTAMPTZ,
  total_students INTEGER NOT NULL DEFAULT 0,
  present_count INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (slot_id, date)
);
CREATE INDEX IF NOT EXISTS attendance_sessions_faculty_idx ON public.attendance_sessions (faculty_id, date DESC);
CREATE INDEX IF NOT EXISTS attendance_sessions_class_idx ON public.attendance_sessions (department_id, academic_year, section, course_id, date);

CREATE TABLE IF NOT EXISTS public.attendance_records (
  id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  session_id TEXT NOT NULL REFERENCES public.attendance_sessions(id) ON DELETE CASCADE,
  student_id TEXT NOT NULL,
  student_name TEXT,
  roll_number TEXT,
  status TEXT NOT NULL CHECK (status IN ('present', 'absent')),
  marked_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (session_id, student_id)
);
CREATE INDEX IF NOT EXISTS attendance_records_student_idx ON public.attendance_records (student_id);

-- One reminder per class per date
CREATE TABLE IF NOT EXISTS public.attendance_reminders (
  slot_id TEXT NOT NULL,
  date DATE NOT NULL,
  sent_to TEXT,
  sent_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (slot_id, date)
);

-- All access goes through server code, which checks roles, departments and the attendance window.
ALTER TABLE public.timetable_slots ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attendance_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attendance_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attendance_reminders ENABLE ROW LEVEL SECURITY;

NOTIFY pgrst, 'reload schema';
