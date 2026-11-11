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
