-- ============================================================
-- EduVerse: ALL assessment / exam / resource-targeting migrations in order.
-- Paste this whole file into Supabase Dashboard -> SQL Editor -> New query -> Run.
-- Safe to run more than once (IF NOT EXISTS everywhere).
-- ============================================================


-- >>>>>>>>>> create_assessments_tables.sql <<<<<<<<<<
-- ============================================================
-- EduVerse: Quizzes & Coding Exams
-- Run this in your Supabase SQL Editor (Dashboard -> SQL Editor)
-- ============================================================

-- ---------- Quizzes ----------
CREATE TABLE IF NOT EXISTS public.quizzes (
  id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  title TEXT NOT NULL,
  description TEXT,
  course_id TEXT,
  course_name TEXT,
  course_code TEXT,
  faculty_id TEXT,
  faculty_name TEXT,
  duration INTEGER NOT NULL DEFAULT 30,
  start_time TIMESTAMPTZ,
  end_time TIMESTAMPTZ,
  questions JSONB NOT NULL DEFAULT '[]'::jsonb,
  total_points INTEGER NOT NULL DEFAULT 0,
  batch TEXT,
  section TEXT,
  is_published BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.quiz_attempts (
  id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  quiz_id TEXT NOT NULL REFERENCES public.quizzes(id) ON DELETE CASCADE,
  student_id TEXT NOT NULL,
  student_name TEXT,
  answers JSONB NOT NULL DEFAULT '{}'::jsonb,
  score INTEGER,
  total_points INTEGER,
  percentage INTEGER,
  started_at TIMESTAMPTZ DEFAULT now(),
  submitted_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS quiz_attempts_quiz_id_idx ON public.quiz_attempts(quiz_id);

-- ---------- Coding Exams ----------
CREATE TABLE IF NOT EXISTS public.coding_exams (
  id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  title TEXT NOT NULL,
  description TEXT,
  course_id TEXT,
  course_name TEXT,
  course_code TEXT,
  faculty_id TEXT,
  faculty_name TEXT,
  duration INTEGER NOT NULL DEFAULT 120,
  start_time TIMESTAMPTZ,
  end_time TIMESTAMPTZ,
  problems JSONB NOT NULL DEFAULT '[]'::jsonb,
  total_points INTEGER NOT NULL DEFAULT 0,
  batch TEXT,
  section TEXT,
  allowed_languages TEXT[] NOT NULL DEFAULT ARRAY['python','java','cpp'],
  is_published BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.code_submissions (
  id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  exam_id TEXT NOT NULL REFERENCES public.coding_exams(id) ON DELETE CASCADE,
  problem_id TEXT NOT NULL,
  student_id TEXT NOT NULL,
  student_name TEXT,
  language TEXT NOT NULL,
  code TEXT NOT NULL,
  verdict TEXT NOT NULL DEFAULT 'pending',
  score INTEGER NOT NULL DEFAULT 0,
  max_score INTEGER NOT NULL DEFAULT 0,
  execution_time DOUBLE PRECISION,
  memory_used DOUBLE PRECISION,
  test_case_results JSONB NOT NULL DEFAULT '[]'::jsonb,
  submitted_at TIMESTAMPTZ DEFAULT now()
);
CREATE INDEX IF NOT EXISTS code_submissions_exam_id_idx ON public.code_submissions(exam_id);

-- ---------- Row Level Security ----------
-- All reads/writes go through server actions using the service-role key,
-- so RLS is enabled with no public policies (service role bypasses RLS).
ALTER TABLE public.quizzes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.quiz_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.coding_exams ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.code_submissions ENABLE ROW LEVEL SECURITY;


-- >>>>>>>>>> add_assessment_audience_and_assignments.sql <<<<<<<<<<
-- ============================================================
-- EduVerse: Year/Section targeting for quizzes & coding exams, and Assignments
-- Run this in your Supabase SQL Editor AFTER create_assessments_tables.sql
-- ============================================================

-- academic_year: 1-4 | sections: {A,B} (empty = all sections) | department_id: owner's department
ALTER TABLE public.quizzes ADD COLUMN IF NOT EXISTS academic_year INTEGER;
ALTER TABLE public.quizzes ADD COLUMN IF NOT EXISTS sections TEXT[] NOT NULL DEFAULT '{}';
ALTER TABLE public.quizzes ADD COLUMN IF NOT EXISTS department_id TEXT;

ALTER TABLE public.coding_exams ADD COLUMN IF NOT EXISTS academic_year INTEGER;
ALTER TABLE public.coding_exams ADD COLUMN IF NOT EXISTS sections TEXT[] NOT NULL DEFAULT '{}';
ALTER TABLE public.coding_exams ADD COLUMN IF NOT EXISTS department_id TEXT;

-- One attempt per student per quiz
CREATE UNIQUE INDEX IF NOT EXISTS quiz_attempts_one_per_student ON public.quiz_attempts (quiz_id, student_id);

-- ---------- Assignments ----------
CREATE TABLE IF NOT EXISTS public.assignments (
  id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  course_id TEXT,
  course_name TEXT,
  course_code TEXT,
  faculty_id TEXT,
  faculty_name TEXT,
  deadline TIMESTAMPTZ NOT NULL,
  max_marks INTEGER NOT NULL DEFAULT 100,
  allow_late BOOLEAN NOT NULL DEFAULT true,
  reference_file_key TEXT,
  reference_file_name TEXT,
  academic_year INTEGER,
  sections TEXT[] NOT NULL DEFAULT '{}',
  department_id TEXT,
  is_published BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.assignment_submissions (
  id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  assignment_id TEXT NOT NULL REFERENCES public.assignments(id) ON DELETE CASCADE,
  student_id TEXT NOT NULL,
  student_name TEXT,
  roll_number TEXT,
  section TEXT,
  text_content TEXT,
  file_key TEXT,
  file_name TEXT,
  file_size BIGINT,
  status TEXT NOT NULL DEFAULT 'submitted',   -- submitted | late | evaluated
  marks INTEGER,
  feedback TEXT,
  evaluated_at TIMESTAMPTZ,
  evaluated_by TEXT,
  submitted_at TIMESTAMPTZ DEFAULT now(),
  UNIQUE (assignment_id, student_id)
);
CREATE INDEX IF NOT EXISTS assignment_submissions_assignment_idx ON public.assignment_submissions (assignment_id);

-- All access goes through server code with the service-role key
ALTER TABLE public.assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.assignment_submissions ENABLE ROW LEVEL SECURITY;


-- >>>>>>>>>> create_exam_sessions.sql <<<<<<<<<<
-- ============================================================
-- EduVerse: Exam mode (proctoring) sessions for quizzes & coding exams
-- Run this in your Supabase SQL Editor
-- ============================================================

CREATE TABLE IF NOT EXISTS public.exam_sessions (
  id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  kind TEXT NOT NULL CHECK (kind IN ('quiz', 'coding')),
  exam_id TEXT NOT NULL,
  student_id TEXT NOT NULL,
  student_name TEXT,
  violations INTEGER NOT NULL DEFAULT 0,
  events JSONB NOT NULL DEFAULT '[]'::jsonb,     -- [{type, at}]
  terminated BOOLEAN NOT NULL DEFAULT false,
  terminated_at TIMESTAMPTZ,
  started_at TIMESTAMPTZ DEFAULT now(),
  UNIQUE (kind, exam_id, student_id)
);
CREATE INDEX IF NOT EXISTS exam_sessions_exam_idx ON public.exam_sessions (kind, exam_id);

ALTER TABLE public.exam_sessions ENABLE ROW LEVEL SECURITY;


-- >>>>>>>>>> add_resource_audience.sql <<<<<<<<<<
-- ============================================================
-- EduVerse: Year / Section targeting for Learning Resources
-- Run this in your Supabase SQL Editor (Dashboard -> SQL Editor)
-- after create_resources_table.sql
-- ============================================================

-- academic_year: 1-4 (NULL = visible to all years, used by resources uploaded before this change)
-- sections:      e.g. {A,B}; empty array = all sections of that year
-- department_id: uploader's department (NULL = all departments)
ALTER TABLE public.resources ADD COLUMN IF NOT EXISTS academic_year INTEGER;
ALTER TABLE public.resources ADD COLUMN IF NOT EXISTS sections TEXT[] NOT NULL DEFAULT '{}';
ALTER TABLE public.resources ADD COLUMN IF NOT EXISTS department_id TEXT;

CREATE INDEX IF NOT EXISTS resources_audience_idx ON public.resources (department_id, academic_year);


-- Refresh the API schema cache so the new tables are visible immediately
NOTIFY pgrst, 'reload schema';

-- >>>>>>>>>> add_exam_grants.sql <<<<<<<<<<
-- ============================================================
-- EduVerse: Faculty-granted re-attempts / late attempts for quizzes & coding exams
-- Run this in your Supabase SQL Editor (after RUN_ALL_assessments.sql)
-- ============================================================

-- A grant gives one student a personal attempt window for one quiz / coding exam.
CREATE TABLE IF NOT EXISTS public.exam_grants (
  id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  kind TEXT NOT NULL CHECK (kind IN ('quiz', 'coding')),
  exam_id TEXT NOT NULL,
  student_id TEXT NOT NULL,
  student_name TEXT,
  granted_by TEXT NOT NULL,
  granted_by_name TEXT,
  reason TEXT,
  available_until TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ,              -- set when the student submits (quiz)
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT now()
);
CREATE INDEX IF NOT EXISTS exam_grants_lookup_idx ON public.exam_grants (kind, exam_id, student_id);

-- Earlier quiz attempts are archived here when a re-attempt is granted (nothing is lost).
CREATE TABLE IF NOT EXISTS public.quiz_attempt_history (
  id TEXT PRIMARY KEY,
  quiz_id TEXT NOT NULL REFERENCES public.quizzes(id) ON DELETE CASCADE,
  student_id TEXT NOT NULL,
  student_name TEXT,
  answers JSONB NOT NULL DEFAULT '{}'::jsonb,
  score INTEGER,
  total_points INTEGER,
  percentage INTEGER,
  started_at TIMESTAMPTZ,
  submitted_at TIMESTAMPTZ,
  violations INTEGER,
  terminated BOOLEAN,
  archived_at TIMESTAMPTZ DEFAULT now(),
  archived_by TEXT,
  reason TEXT
);
CREATE INDEX IF NOT EXISTS quiz_attempt_history_quiz_idx ON public.quiz_attempt_history (quiz_id, student_id);

ALTER TABLE public.exam_grants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.quiz_attempt_history ENABLE ROW LEVEL SECURITY;

NOTIFY pgrst, 'reload schema';

-- >>>>>>>>>> add_exam_session_finished.sql <<<<<<<<<<
-- ============================================================
-- EduVerse: remember when a student finishes a quiz / coding exam,
-- so the exam can't be started again (unless faculty grants a re-attempt).
-- Run this in your Supabase SQL Editor.
-- ============================================================
ALTER TABLE public.exam_sessions ADD COLUMN IF NOT EXISTS finished_at TIMESTAMPTZ;

NOTIFY pgrst, 'reload schema';

-- >>>>>>>>>> create_announcements_table.sql <<<<<<<<<<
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

-- >>>>>>>>>> add_announcement_attachments.sql <<<<<<<<<<
-- ============================================================
-- EduVerse: file attachments on announcements
-- Run this in your Supabase SQL Editor.
-- [{key, name, size}] - files live in the private "announcements" storage bucket
-- ============================================================
ALTER TABLE public.announcements ADD COLUMN IF NOT EXISTS attachments JSONB NOT NULL DEFAULT '[]'::jsonb;

NOTIFY pgrst, 'reload schema';

-- >>>>>>>>>> create_counselling_tables.sql <<<<<<<<<<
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

-- >>>>>>>>>> create_notifications_table.sql <<<<<<<<<<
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

-- >>>>>>>>>> create_meetings_table.sql <<<<<<<<<<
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


-- ===== create_timetable_and_attendance.sql =====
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


-- ===== add_timetable_settings.sql =====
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


-- ===== create_internal_marks.sql =====
-- ============================================================
-- EduVerse: internal (continuous assessment) marks entered by faculty
-- Midterm out of 30, assignment out of 10, quiz out of 10 (total 50).
-- Run this in your Supabase SQL Editor.
-- ============================================================
CREATE TABLE IF NOT EXISTS public.internal_marks (
  id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  course_id TEXT NOT NULL,
  course_code TEXT,
  course_name TEXT,
  department_id TEXT,
  academic_year INTEGER NOT NULL,
  section TEXT NOT NULL,
  student_id TEXT NOT NULL,
  student_name TEXT,
  roll_number TEXT,
  midterm NUMERIC(5,2),
  assignment NUMERIC(5,2),
  quiz NUMERIC(5,2),
  updated_by TEXT,
  updated_by_name TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (course_id, student_id)
);
CREATE INDEX IF NOT EXISTS internal_marks_class_idx ON public.internal_marks (course_id, academic_year, section);
CREATE INDEX IF NOT EXISTS internal_marks_student_idx ON public.internal_marks (student_id);
-- All access goes through server code, which checks the faculty teaches the class.
ALTER TABLE public.internal_marks ENABLE ROW LEVEL SECURITY;

NOTIFY pgrst, 'reload schema';

-- ===== create_meeting_attendance.sql =====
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

-- ===== update_internal_marks_scheme.sql =====
-- ============================================================
-- EduVerse: new internal marks scheme (out of 40)
--   Faculty enter: Mid 1 (20), Mid 2 (20), Assignment 1 (10), Assignment 2 (10), Pedagogy (5).
--   Calculated by the app: Mid (20), Assignment (10), Attendance (5) and Total (40).
-- Run this in your Supabase SQL Editor (after create_internal_marks.sql).
-- ============================================================
ALTER TABLE public.internal_marks ADD COLUMN IF NOT EXISTS mid1 NUMERIC(5,2);
ALTER TABLE public.internal_marks ADD COLUMN IF NOT EXISTS mid2 NUMERIC(5,2);
ALTER TABLE public.internal_marks ADD COLUMN IF NOT EXISTS assignment1 NUMERIC(5,2);
ALTER TABLE public.internal_marks ADD COLUMN IF NOT EXISTS assignment2 NUMERIC(5,2);
ALTER TABLE public.internal_marks ADD COLUMN IF NOT EXISTS pedagogy NUMERIC(5,2);

NOTIFY pgrst, 'reload schema';

-- ============================================================
-- close_resources_table.sql
-- ============================================================
DROP POLICY IF EXISTS "Allow select for all" ON public.resources;
DROP POLICY IF EXISTS "Allow insert for all" ON public.resources;
DROP POLICY IF EXISTS "Allow update for all" ON public.resources;
DROP POLICY IF EXISTS "Allow delete for all" ON public.resources;

ALTER TABLE public.resources ENABLE ROW LEVEL SECURITY;

-- Check: this should return no rows
-- SELECT policyname FROM pg_policies WHERE schemaname = 'public' AND tablename = 'resources';
