-- ============================================================
-- EduVerse: close the resources table to the browser
-- Run once in the Supabase SQL Editor, after create_resources_table.sql.
--
-- Older versions of create_resources_table.sql created four policies that let anyone holding
-- the public anon key read, add, change and delete every resource row. This drops them.
-- Row level security stays enabled with no policies, so only the service role key (used by
-- the server in apps/web/src/app/api/resources) can reach the table.
-- Safe to run more than once.
-- ============================================================

DROP POLICY IF EXISTS "Allow select for all" ON public.resources;
DROP POLICY IF EXISTS "Allow insert for all" ON public.resources;
DROP POLICY IF EXISTS "Allow update for all" ON public.resources;
DROP POLICY IF EXISTS "Allow delete for all" ON public.resources;

ALTER TABLE public.resources ENABLE ROW LEVEL SECURITY;

-- Check: this should return no rows
-- SELECT policyname FROM pg_policies WHERE schemaname = 'public' AND tablename = 'resources';
