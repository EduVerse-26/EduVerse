# Tests behind the EduVerse paper

1. Copy this folder into the project as `apps/web/paper-tests`.
2. Install the project (`npm install`), then `npm install --no-save tsx`.
3. Make sure Supabase is NOT configured for the run: use a copy of the project without `.env.local`. The tests must use the in-memory mode, never your live database.
4. From `apps/web`, run for example `npx tsx paper-tests/1_rules.ts`. Run every script from that folder.

Scripts 5 and 6 need Python 3, Node, Java (JDK) and gcc/g++ and take about 6 minutes each.
`results/` holds the numbers used in the paper. Timings (script 6) will differ on your computer.

| Script | Paper |
|---|---|
| 1_rules | Table II, Section 7.2 |
| 2_timetable | Table II, Section 7.1 |
| 3_exam_and_permissions | Table II, forbidden calls in 7.1 |
| 4_quiz_duration | Quiz time limit in 7.1 |
| 5_grading_accuracy | Table III |
| 6_grading_time | Fig. 2 |
| 7_meeting_presence | Fig. 3 |
| 8_ai_checks | Section 7.5 |
| 9_missing_caller_checks | Section 8, first point |
