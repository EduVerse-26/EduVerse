// Task 4: files open only through short-lived signed links, issued after an access check.
// In-memory mode only (Supabase variables unset). Run from apps/web.
import { NextRequest } from 'next/server';
import { mockResources, mockAssignments } from '@eduverse/api/src/mock-data';
import { getResourceFileLinkAction } from '../src/lib/file-link-actions';
import { getAssignmentFileLinkAction, submitAssignmentAction } from '../src/lib/assignment-actions';
import { saveAnnouncementAction, listAnnouncementsAction, getAnnouncementFileLinkAction } from '../src/lib/announcement-actions';
import { saveAnnouncementFile } from '../src/lib/announcement-storage';
import { GET as fileGET } from '../src/app/api/resources/file/route';
import { GET as downloadGET } from '../src/app/api/resources/download/route';
import { GET as annGET } from '../src/app/api/announcements/file/route';
import { writeFileSync } from 'fs';
const log = console.log; console.log = () => {}; console.error = () => {}; console.warn = () => {};
const RD = Date; let off = 0; class FD extends RD { constructor(...a: any[]) { if (a.length) super(...(a as [any])); else super(RD.now() + off); } static now() { return RD.now() + off; } } (globalThis as any).Date = FD;
const who = (id: string, role: string, d?: string): any => ({ token: '', local: { id, role, departmentId: d, name: id } });
const NONE: any = { token: '' };
const STU1 = who('usr-stu-1', 'student', 'dept-1');   // 2nd year, section A
const STU5 = who('usr-stu-5', 'student', 'dept-1');   // 2nd year, section B
const STU_OTHER_DEPT = who('usr-stu-1', 'student', 'dept-2');
const FAC1 = who('usr-fac-1', 'faculty', 'dept-1'), FAC2 = who('usr-fac-2', 'faculty', 'dept-1');
const HOD1 = who('usr-hod-1', 'hod', 'dept-1'), HOD2 = who('usr-hod-2', 'hod', 'dept-2'), ADMIN = who('usr-admin-1', 'admin');
const checks: [string, boolean][] = [];
const ok = (n: string, c: boolean) => checks.push([n, c]);
const req = (url: string) => new NextRequest(new URL(url, 'http://localhost'));
const status = async (h: (r: NextRequest) => Promise<Response>, url: string) => (await h(req(url))).status;

(async () => {
  // ---- resources
  const key = 'resources/test/notes.pdf';
  mockResources.push({ id: 'res-t', title: 'T', description: '', courseId: 'course-1', courseName: '', courseCode: '', type: 'pdf', fileName: 'notes.pdf', fileKey: key, uploadedBy: 'usr-fac-1', uploadedByName: 'f', academicYear: 2, sections: ['A'], departmentId: 'dept-1', createdAt: '', updatedAt: '' } as any);
  const link = async (a: any, download = false) => getResourceFileLinkAction(a, 'res-t', { download });
  ok('resource: student of the class gets a link', (await link(STU1)).success);
  ok('resource: student of another section refused', !(await link(STU5)).success);
  ok('resource: student of another department refused', !(await link(STU_OTHER_DEPT)).success);
  ok('resource: no login refused', !(await link(NONE)).success);
  ok('resource: uploader gets a link', (await link(FAC1)).success);
  ok('resource: other faculty refused', !(await link(FAC2)).success);
  ok('resource: HOD of the department gets a link', (await link(HOD1)).success);
  ok('resource: HOD of another department refused', !(await link(HOD2)).success);
  ok('resource: admin gets a link', (await link(ADMIN)).success);

  const view: any = await link(STU1); const dl: any = await link(STU1, true);
  ok('preview link points at /api/resources/file', view.data.url.startsWith('/api/resources/file?key='));
  ok('download link points at /api/resources/download', dl.data.url.startsWith('/api/resources/download?key='));
  // Without R2 credentials the route cannot fetch the file; anything but 403 means the link was accepted
  ok('route: key alone is refused (403)', (await status(fileGET, `/api/resources/file?key=${encodeURIComponent(key)}`)) === 403);
  ok('route: download with key alone is refused (403)', (await status(downloadGET, `/api/resources/download?key=${encodeURIComponent(key)}`)) === 403);
  ok('route: signed preview link accepted', (await status(fileGET, view.data.url)) !== 403);
  ok('route: signed download link accepted', (await status(downloadGET, dl.data.url)) !== 403);
  const t = new URL(view.data.url, 'http://x').searchParams.get('t')!;
  ok('route: token for one file does not open another', (await status(fileGET, `/api/resources/file?key=${encodeURIComponent('resources/other.pdf')}&t=${encodeURIComponent(t)}`)) === 403);
  ok('route: tampered token refused', (await status(fileGET, view.data.url.replace(/.$/, (c: string) => c === 'A' ? 'B' : 'A'))) === 403);
  off = 6 * 60e3; ok('route: link expires after 5 minutes', (await status(fileGET, view.data.url)) === 403); off = 0;

  // ---- assignments
  const asg: any = mockAssignments[0]; // asg-1: faculty fac-1
  const refKey = 'assignments/usr-fac-1/ref.pdf'; asg.referenceFileKey = refKey; asg.referenceFileName = 'ref.pdf'; asg.isPublished = true; asg.academicYear = 2; asg.sections = ['A']; asg.departmentId = 'dept-1';
  const subKey = 'assignments/usr-stu-1/answer.pdf';
  const sub: any = await submitAssignmentAction(STU1, { assignmentId: asg.id, fileKey: subKey, fileName: 'answer.pdf', fileSize: 10 });
  ok('assignment: student submitted a file', sub.success);
  const alink = (a: any, k: string) => getAssignmentFileLinkAction(a, k);
  ok('assignment: student of the class opens the reference file', (await alink(STU1, refKey)).success);
  ok('assignment: student of another section refused the reference file', !(await alink(STU5, refKey)).success);
  ok('assignment: owner opens the reference file', (await alink(FAC1, refKey)).success);
  ok('assignment: other faculty refused the reference file', !(await alink(FAC2, refKey)).success);
  ok('assignment: student opens own submission', (await alink(STU1, subKey)).success);
  ok('assignment: another student refused that submission', !(await alink(STU5, subKey)).success);
  ok('assignment: assignment owner opens the submission', (await alink(FAC1, subKey)).success);
  ok('assignment: other faculty refused the submission', !(await alink(FAC2, subKey)).success);
  ok('assignment: HOD of another department refused the submission', !(await alink(HOD2, subKey)).success);
  ok('assignment: no login refused', !(await alink(NONE, subKey)).success);
  ok('assignment: unknown key refused', !(await alink(STU1, 'assignments/usr-fac-2/secret.pdf')).success);
  const as: any = await alink(STU1, subKey);
  ok('route: signed assignment link accepted', (await status(fileGET, as.data.url)) !== 403);

  // ---- announcements (HOD of dept-1 to students)
  const attKey = await saveAnnouncementFile('usr-hod-1', 'pdf', Buffer.from('%PDF-1.4 test'));
  const imgKey = await saveAnnouncementFile('usr-hod-1', 'png', Buffer.from('png'));
  const saved: any = await saveAnnouncementAction(HOD1, { title: 'Exam', content: `<p>Hi</p><img src="/api/announcements/file?key=${encodeURIComponent(imgKey)}">`, urgent: false, recipients: ['student'], attachments: [{ key: attKey, name: 'notice.pdf', size: 13 }] } as any);
  ok('announcement: HOD posted with an attachment and an image', saved.success);
  const annId = saved.data.id;
  ok('announcement: stored content has no link token', !/[?&](amp;)?t=/.test(saved.data.content));
  const alnk = (a: any, k: string) => getAnnouncementFileLinkAction(a, annId, k);
  ok('announcement: recipient student gets the attachment', (await alnk(STU1, attKey)).success);
  ok('announcement: sender gets the attachment', (await alnk(HOD1, attKey)).success);
  ok('announcement: faculty (not a recipient) refused', !(await alnk(FAC1, attKey)).success);
  ok('announcement: student of another department refused', !(await alnk(STU_OTHER_DEPT, attKey)).success);
  ok('announcement: no login refused', !(await alnk(NONE, attKey)).success);
  ok('announcement: key not in the announcement refused', !(await alnk(STU1, 'usr-hod-1/00000000-0000-0000-0000-000000000000.pdf')).success);
  const al: any = await alnk(STU1, attKey);
  ok('route: signed attachment link returns the file (200)', (await status(annGET, al.data.url)) === 200);
  ok('route: attachment key alone is refused (403)', (await status(annGET, `/api/announcements/file?key=${encodeURIComponent(attKey)}`)) === 403);
  const list: any = await listAnnouncementsAction(STU1);
  const mine = list.data.received.find((a: any) => a.id === annId);
  const src = (mine.content.match(/<img[^>]*src="([^"]+)"/) || [])[1]?.replace(/&amp;/g, '&');
  ok('announcement: embedded image is signed for the reader', !!src && src.includes('&t='));
  ok('route: signed embedded image loads (200)', !!src && (await status(annGET, src)) === 200);
  // Editing keeps the image: the token in the edited HTML is stripped again on save
  const sentList: any = await listAnnouncementsAction(HOD1);
  const sent = sentList.data.sent.find((a: any) => a.id === annId);
  const edited: any = await saveAnnouncementAction(HOD1, { id: annId, title: 'Exam', content: sent.content, urgent: false, recipients: ['student'], attachments: sent.attachments } as any);
  ok('announcement: re-saving keeps the image and stores no token', edited.success && edited.data.content.includes('<img') && !/[?&](amp;)?t=/.test(edited.data.content));

  const out = { checks: checks.length, ok: checks.filter(c => c[1]).length, fail: checks.filter(c => !c[1]).map(c => c[0]), names: checks.map(c => c[0]) };
  writeFileSync('paper-tests/results/file_links.json', JSON.stringify(out, null, 1));
  log(JSON.stringify({ ...out, names: undefined }, null, 1));
  process.exit(out.fail.length ? 1 : 0);
})().catch(e => { log(e); process.exit(1); });
