# Tests behind the EduVerse paper

1. The scripts live in `apps/web/paper-tests` (their imports expect that folder).
2. Install the project (`npm install`), then `npm install --no-save tsx`.
3. Make sure Supabase is NOT configured for the run: use a copy of the project without `.env.local`. The tests must use the in-memory mode, never your live database.
4. From `apps/web`, run for example `npx tsx paper-tests/1_rules.ts`. Run every script from that folder.

Scripts 5 and 6 need Python 3, Node, Java (JDK) and gcc/g++ and take about 6 minutes each.
`results-before/` holds the numbers used in the paper (before the security and correctness fixes); `results/` holds the latest run. Timings (script 6) will differ on your computer.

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
| 10_caller_checks | Task 1: every admin/HOD/section/AI action refuses no login, a student and another department's HOD |
| 11_file_links | Task 4: files open only through short-lived signed links |
| 12_exam_duration | Task 5: quiz and coding exam time limits enforced on the server |

Changed expectations after the fixes (see the commit history):
- 2_timetable: faculty and rooms are shared by all departments, so a faculty member or room busy at an overlapping time in any department is now expected to be rejected.
- 8_ai_checks: the AI actions now take a signed-in staff caller as their first argument.
- 9_missing_caller_checks: the same calls now pass an empty identity first, and every one is expected to be refused (one AI call added).
