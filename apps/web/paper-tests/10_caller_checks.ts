// Task 1: every listed server action must refuse a caller with no login, a student, and an HOD
// from another department (dept-2), and still work for the right caller.
// In-memory mode only (Supabase variables unset). Run from apps/web.
import * as S from '../src/app/hod/students/actions'; import * as F from '../src/app/hod/faculty/actions'; import * as C from '../src/app/hod/courses/actions';
import * as U from '../src/app/admin/users/actions'; import { findFacultyByIdAction } from '../src/app/hod/timetable/actions';
import { getDepartmentSectionsAction } from '../src/lib/resource-audience-actions'; import * as AI from '../src/lib/ai-generator';
import { getLocalAccount } from '@eduverse/api'; import { mockFaculty } from '@eduverse/api/src/mock-data';
import { NOT_SIGNED_IN, HOD_ONLY, ADMIN_ONLY, STAFF_ONLY, NOT_IN_DEPARTMENT } from '../src/lib/caller-guard';
import { writeFileSync } from 'fs';
const log = console.log; console.log = () => {}; console.error = () => {};
const id = (i: string, role: string, d?: string): any => ({ token: '', local: { id: i, role, departmentId: d, name: i } });
const NONE: any = { token: '' }, STU = id('usr-stu-1', 'student', 'dept-1'), HOD2 = id('usr-hod-2', 'hod', 'dept-2'), HOD1 = id('usr-hod-1', 'hod', 'dept-1'), ADMIN = id('usr-admin-1', 'admin');
const rows: any[] = [];
const fails: string[] = [];
const check = (fn: string, caller: string, ok: boolean, got: any) => { rows.push({ fn, caller, ok }); if (!ok) fails.push(`${fn} / ${caller}: ${JSON.stringify(got).slice(0, 160)}`); };
const err = (r: any) => r && r.success === false ? r.error : undefined;
const emptyRecord = (r: any) => !!r && [1, 2, 3, 4].every(y => Array.isArray(r[y]) && r[y].length === 0);
const noDept1 = (r: any) => Array.isArray(r) && r.every((x: any) => (x.departmentId ?? x.department_id) !== 'dept-1');
let n = 0; const uniq = () => `t${++n}-${Date.now()}`;
const student = (email: string) => ({ name: 'Test Student', email, phone: '9876543210', departmentId: 'dept-1', rollNumber: 'R' + n, academicYear: 1, section: 'A' });
const faculty = (email: string) => ({ name: 'Test Faculty', email, phone: '9876543211', departmentId: 'dept-1', designation: 'Prof', specialization: 'x', joiningDate: '2026-01-01' });

(async () => {
  // [function, expected error for no login, for a student, test for the other-department HOD]
  type Case = { fn: string; call: (a: any) => Promise<any>; none: (r: any) => boolean; stu: (r: any) => boolean; hod2: ((r: any) => boolean | Promise<boolean>) | null; hod2Note?: string };
  const hodOnly = (fn: string, call: (a: any) => Promise<any>, hod2: Case['hod2'], hod2Note?: string): Case => ({ fn, call, none: r => err(r) === NOT_SIGNED_IN, stu: r => err(r) === HOD_ONLY, hod2, hod2Note });
  const hodList = (fn: string, call: (a: any) => Promise<any>): Case => ({ fn, call, none: r => Array.isArray(r) && r.length === 0, stu: r => Array.isArray(r) && r.length === 0, hod2: noDept1, hod2Note: 'gets only its own department, never dept-1' });
  const adminOnly = (fn: string, call: (a: any) => Promise<any>): Case => ({ fn, call, none: r => err(r) === NOT_SIGNED_IN, stu: r => err(r) === ADMIN_ONLY, hod2: r => err(r) === ADMIN_ONLY });
  const staff = (fn: string, call: (a: any) => Promise<any>, refused: (r: any, msg: string) => boolean): Case => ({ fn, call, none: r => refused(r, NOT_SIGNED_IN), stu: r => refused(r, STAFF_ONLY), hod2: null, hod2Note: 'any signed-in staff may call it (by design)' });

  const emails: Record<string, string> = {};
  const cases: Case[] = [
    // admin/users (4)
    adminOnly('createAdminUserAction', a => U.createAdminUserAction(a, { name: 'H I', email: uniq() + '@h.edu', role: 'hod', phone: '9876543212', departmentId: 'dept-1' } as any)),
    adminOnly('deleteAdminUserAction', a => U.deleteAdminUserAction(a, 'usr-stu-5')),
    adminOnly('getEmailStatusAction', a => U.getEmailStatusAction(a)),
    adminOnly('sendTestEmailAction', a => U.sendTestEmailAction(a, 'x@y.edu')),
    // hod/students (5)
    hodOnly('addStudentAction', a => { const e = uniq() + '@s.edu'; emails.addStudent = e; return S.addStudentAction(a, student(e) as any); },
      async r => r.success === true && getLocalAccount(emails.addStudent)?.departmentId === 'dept-2', 'created in its own department; the dept-1 in the input is ignored'),
    hodOnly('addBulkStudentAction', a => { const e = uniq() + '@s.edu'; emails.bulkStudent = e; return S.addBulkStudentAction(a, [{ Name: 'B S', Email: e, Phone: '9876543210' }]); },
      async () => getLocalAccount(emails.bulkStudent)?.departmentId === 'dept-2', 'created in its own department'),
    hodList('getStudentsAction', a => S.getStudentsAction(a)),
    hodOnly('deleteStudentAction', a => S.deleteStudentAction(a, 'usr-stu-6'), r => err(r) === NOT_IN_DEPARTMENT),
    hodOnly('editStudentAction', a => S.editStudentAction(a, { userId: 'usr-stu-6', name: 'X', phone: '9876543210', rollNumber: 'R', academicYear: 1, section: 'A' }), r => err(r) === NOT_IN_DEPARTMENT),
    // hod/faculty (5)
    hodOnly('addFacultyAction', a => { const e = uniq() + '@f.edu'; emails.addFaculty = e; return F.addFacultyAction(a, faculty(e) as any); },
      r => r.success === true && mockFaculty.find(f => f.email === emails.addFaculty)?.departmentId === 'dept-2', 'created in its own department; the dept-1 in the input is ignored'),
    hodOnly('addBulkFacultyAction', a => { const e = uniq() + '@f.edu'; emails.bulkFaculty = e; return F.addBulkFacultyAction(a, [{ Name: 'B F', Email: e, Phone: '9876543211' }]); },
      () => mockFaculty.find(f => f.email === emails.bulkFaculty)?.departmentId === 'dept-2', 'created in its own department'),
    hodList('getFacultyAction', a => F.getFacultyAction(a)),
    hodOnly('deleteFacultyAction', a => F.deleteFacultyAction(a, 'usr-fac-2'), r => err(r) === NOT_IN_DEPARTMENT),
    hodOnly('editFacultyAction', a => F.editFacultyAction(a, { userId: 'usr-fac-2', name: 'X', phone: '9876543214', designation: 'P', specialization: 'S' }), r => err(r) === NOT_IN_DEPARTMENT),
    // hod/courses (6)
    hodList('getHodCoursesAction', a => C.getHodCoursesAction(a)),
    hodList('getCourseAllocationsAction', a => C.getCourseAllocationsAction(a) as Promise<any>),
    hodOnly('createCourseAction', a => C.createCourseAction(a, { departmentId: 'dept-1', name: 'N', code: 'CS999', credits: 3, description: '', semester: 1 }),
      r => r.success === false, 'not created in dept-1 (in-memory mode cannot create courses at all, so this only shows it was not created)'),
    hodOnly('allocateFacultyAction', a => C.allocateFacultyAction(a, { courseId: 'course-1', facultyId: 'usr-fac-1', section: 'A', batch: '2023' }), r => err(r) === NOT_IN_DEPARTMENT),
    hodOnly('removeAllocationAction', a => C.removeAllocationAction(a, 'alloc-201'), r => err(r) === NOT_IN_DEPARTMENT),
    hodOnly('searchFacultyByEmailAction', a => C.searchFacultyByEmailAction(a, 'faculty1@eduverse.edu'), null, 'any HOD may search all faculty, to allocate across departments (by design)'),
    // hod/timetable (1)
    hodOnly('findFacultyByIdAction', a => findFacultyByIdAction(a, 'fac-1'), null, 'any HOD may look up faculty of other departments for the timetable (by design)'),
    // shared (4)
    staff('getDepartmentSectionsAction', a => getDepartmentSectionsAction(a, 'dept-1'), r => emptyRecord(r)),
    staff('isAiConfiguredAction', a => AI.isAiConfiguredAction(a), r => r === false),
    staff('generateQuizQuestionsAction', a => AI.generateQuizQuestionsAction(a, { topic: 'x', count: 1, difficulty: 'easy', types: ['mcq'] }), (r, m) => err(r) === m),
    staff('generateCodingProblemsAction', a => AI.generateCodingProblemsAction(a, { topic: 'x', count: 1, difficulty: 'easy', languages: ['python'] }), (r, m) => err(r) === m),
  ];

  for (const c of cases) {
    const r0 = await c.call(NONE); check(c.fn, 'no login', c.none(r0), r0);
    const r1 = await c.call(STU); check(c.fn, 'student', c.stu(r1), r1);
    if (c.hod2) { const r2 = await c.call(HOD2); check(c.fn, 'HOD of another department', await c.hod2(r2), r2); }
    else rows.push({ fn: c.fn, caller: 'HOD of another department', ok: null, note: c.hod2Note });
    if (c.hod2Note && c.hod2) rows[rows.length - 1].note = c.hod2Note;
  }

  // The right caller still gets through (in-memory mode)
  const allow: [string, boolean][] = [];
  allow.push(['HOD lists own students', ((await S.getStudentsAction(HOD1)) as any[]).length === 8]);
  allow.push(['HOD edits own student', (await S.editStudentAction(HOD1, { userId: 'usr-stu-7', name: 'Karthik Menon', phone: '9876543226', rollNumber: 'CSE2024007', academicYear: 2, section: 'B' })).success === true]);
  allow.push(['HOD deletes own student', (await S.deleteStudentAction(HOD1, 'usr-stu-8')).success === true]);
  allow.push(['HOD adds a student', (await S.addStudentAction(HOD1, student(uniq() + '@s.edu') as any)).success === true]);
  allow.push(['HOD lists own faculty', ((await F.getFacultyAction(HOD1)) as any[]).length >= 3]);
  allow.push(['HOD edits own faculty', (await F.editFacultyAction(HOD1, { userId: 'usr-fac-3', name: 'Prof. Meera Nair', phone: '9876543215', designation: 'Assistant Professor', specialization: 'Databases & Security' })).success === true]);
  allow.push(['HOD lists own courses', ((await C.getHodCoursesAction(HOD1)) as any[]).length > 0]);
  allow.push(['HOD lists own allocations', ((await C.getCourseAllocationsAction(HOD1)) as any[]).length > 0]);
  allow.push(['HOD allocation check passes for own course (fails later: no database)', err(await C.allocateFacultyAction(HOD1, { courseId: 'course-1', facultyId: 'usr-fac-1', section: 'A', batch: '2023' })) === 'Supabase not configured']);
  allow.push(['HOD looks up faculty by id', (await findFacultyByIdAction(HOD1, 'fac-1')).success === true]);
  allow.push(['faculty gets sections', !emptyRecord(await getDepartmentSectionsAction(id('usr-fac-1', 'faculty', 'dept-1')))]);
  allow.push(['admin gets email status', (await U.getEmailStatusAction(ADMIN)).success === true]);
  allow.push(['admin creates an HOD', (await U.createAdminUserAction(ADMIN, { name: 'New Hod', email: uniq() + '@h.edu', role: 'hod', phone: '9876543212', departmentId: 'dept-3' } as any)).success === true]);

  const refusals = rows.filter(r => r.ok !== null);
  const out = {
    functions: cases.length,
    refusalChecks: refusals.length, refusalOk: refusals.filter(r => r.ok).length,
    notApplicable: rows.filter(r => r.ok === null).map(r => `${r.fn}: ${r.note}`),
    fails,
    allow: allow.length, allowOk: allow.filter(x => x[1]).length, allowFail: allow.filter(x => !x[1]).map(x => x[0]),
    rows,
  };
  writeFileSync('paper-tests/results/callers.json', JSON.stringify(out, null, 1));
  log(JSON.stringify({ ...out, rows: undefined }, null, 1));
  process.exit(fails.length || out.allowFail.length ? 1 : 0);
})().catch(e => { log(e); process.exit(1); });
