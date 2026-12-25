'use client';

import { Suspense, useEffect, useMemo, useState } from 'react';
import { useSearchParams, useRouter } from 'next/navigation';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import type { Assignment, Submission } from '@eduverse/types';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import {
  DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator,
} from '@/components/ui/dropdown-menu';
import {
  FileText, Plus, Settings2, Pencil, Trash2, Users, CalendarClock, Award, Paperclip, Download,
  CheckCircle2, Clock, X, Loader2, Eye, EyeOff,
} from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/lib/auth-context';
import { useServerAuth } from '@/lib/use-server-auth';
import { getFacultyTeachingOptionsAction, type TeachingOption, type Auth } from '@/lib/assessments-actions';
import {
  listAssignmentsAction, saveAssignmentAction, deleteAssignmentAction,
  getAssignmentSubmissionsAction, gradeSubmissionAction,
  getAssignmentFileLinkAction,
} from '@/lib/assignment-actions';
import { uploadAssignmentFile } from '@/lib/upload-assignment-file';
import { openFileLink } from '@/lib/open-file-link';
import { openExternalUrl } from '@/lib/native';
import {
  CourseAudienceFields, AudienceBadge, ConfirmDialog, StatTile, fieldLabel, textareaCls,
  toLocalInput, fromLocalInput, formatWhen,
} from '@/components/assessments/shared';

function blankAssignment(): Assignment {
  const due = new Date(Date.now() + 7 * 86400000);
  due.setHours(23, 59, 0, 0);
  return {
    id: '', title: '', description: '', courseId: '', courseName: '', courseCode: '',
    facultyId: '', facultyName: '', deadline: due.toISOString(), maxMarks: 20, allowLate: true, isPublished: true,
    createdAt: '', totalSubmissions: 0, evaluatedCount: 0, batch: '', section: '', sections: [],
  };
}

const openFile = (auth: Auth, key?: string, url?: string) => {
  if (key) openFileLink(() => getAssignmentFileLinkAction(auth, key));
  else if (url) openExternalUrl(url);
};

// ============================================================
// Editor
// ============================================================

function AssignmentEditorDialog({
  initial, teachingOptions, onClose, onSaved,
}: { initial: Assignment; teachingOptions: TeachingOption[]; onClose: () => void; onSaved: () => void }) {
  const { auth } = useServerAuth();
  const [a, setA] = useState<Assignment>(initial);
  const [file, setFile] = useState<File | null>(null);
  const [errors, setErrors] = useState<string[]>([]);

  const save = useMutation({
    mutationFn: async () => {
      let ref = { referenceFileKey: a.referenceFileKey, referenceFileName: a.referenceFileName };
      if (file) {
        const up = await uploadAssignmentFile(auth, file);
        ref = { referenceFileKey: up.key, referenceFileName: up.name };
      }
      return saveAssignmentAction(auth, { ...a, ...ref });
    },
    onSuccess: (res) => {
      if (!res.success) { toast.error(res.error); return; }
      toast.success(initial.id ? 'Assignment updated' : 'Assignment published to students');
      onSaved();
    },
    onError: (e: any) => toast.error(e?.message || 'Failed to save assignment'),
  });

  const handleSave = () => {
    const errs: string[] = [];
    if (!a.title.trim()) errs.push('Title is required.');
    if (!a.courseId) errs.push('Select a course.');
    if (!a.academicYear) errs.push('Select the year (Assign To).');
    if (!a.deadline) errs.push('Set a deadline.');
    if (!a.maxMarks || a.maxMarks < 1) errs.push('Max marks must be at least 1.');
    setErrors(errs);
    if (!errs.length) save.mutate();
  };

  return (
    <Dialog open onOpenChange={(o) => { if (!o && !save.isPending) onClose(); }}>
      <DialogContent className="sm:max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{initial.id ? 'Edit Assignment' : 'Create Assignment'}</DialogTitle>
          <DialogDescription>Students in the selected year and sections will see it on their dashboard.</DialogDescription>
        </DialogHeader>

        {initial.id && initial.totalSubmissions > 0 && (
          <div className="rounded-xl border border-amber-500/30 bg-amber-500/5 px-3 py-2 text-[11px] text-amber-700 dark:text-amber-400">
            {initial.totalSubmissions} student(s) have already submitted. Changing the audience won&apos;t remove their submissions.
          </div>
        )}

        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label className={fieldLabel}>Title</Label>
            <Input value={a.title} onChange={(e) => setA(p => ({ ...p, title: e.target.value }))} placeholder="e.g. Implement a Binary Search Tree" className="h-9 text-xs rounded-xl" />
          </div>
          <CourseAudienceFields options={teachingOptions} value={a} onChange={(patch) => setA(p => ({ ...p, ...patch }))} />
          <div className="space-y-1.5">
            <Label className={fieldLabel}>Instructions</Label>
            <textarea value={a.description} onChange={(e) => setA(p => ({ ...p, description: e.target.value }))} rows={5} placeholder="Describe the task, submission format and evaluation criteria…" className={textareaCls} />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="space-y-1.5 sm:col-span-2">
              <Label className={fieldLabel}>Deadline</Label>
              <Input type="datetime-local" value={toLocalInput(a.deadline)} onChange={(e) => setA(p => ({ ...p, deadline: fromLocalInput(e.target.value) }))} className="h-9 text-xs rounded-xl" />
            </div>
            <div className="space-y-1.5">
              <Label className={fieldLabel}>Max Marks</Label>
              <Input type="number" min={1} value={a.maxMarks || ''} onChange={(e) => setA(p => ({ ...p, maxMarks: Number(e.target.value) }))} className="h-9 text-xs rounded-xl" />
            </div>
          </div>
          <label className="flex items-center gap-2 text-xs cursor-pointer">
            <input type="checkbox" checked={a.allowLate !== false} onChange={(e) => setA(p => ({ ...p, allowLate: e.target.checked }))} className="accent-primary" />
            Accept late submissions (marked as late)
          </label>

          <div className="space-y-1.5">
            <Label className={fieldLabel}>Reference File <span className="normal-case font-normal">(optional)</span></Label>
            {file || a.referenceFileName ? (
              <div className="flex items-center gap-2 rounded-xl border border-border/70 px-3 py-2 text-xs">
                <Paperclip className="w-3.5 h-3.5 text-primary" />
                <span className="truncate flex-1">{file?.name || a.referenceFileName}</span>
                <Button type="button" variant="ghost" size="icon" className="h-6 w-6" onClick={() => { setFile(null); setA(p => ({ ...p, referenceFileKey: undefined, referenceFileName: undefined })); }}>
                  <X className="w-3.5 h-3.5" />
                </Button>
              </div>
            ) : (
              <Input type="file" onChange={(e) => setFile(e.target.files?.[0] || null)} className="h-9 text-xs rounded-xl" />
            )}
          </div>
        </div>

        {errors.length > 0 && (
          <div className="rounded-xl border border-destructive/30 bg-destructive/5 px-3 py-2 space-y-0.5">
            {errors.map(e => <p key={e} className="text-[11px] text-destructive">• {e}</p>)}
          </div>
        )}

        <DialogFooter className="gap-2">
          <Button variant="outline" size="sm" onClick={onClose} disabled={save.isPending}>Cancel</Button>
          <Button size="sm" onClick={handleSave} disabled={save.isPending}>
            {save.isPending ? <><Loader2 className="w-3.5 h-3.5 animate-spin mr-1" /> Saving…</> : initial.id ? 'Save Changes' : 'Publish Assignment'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ============================================================
// Submissions & grading
// ============================================================

function GradeRow({ sub, maxMarks, onGraded }: { sub: Submission; maxMarks: number; onGraded: () => void }) {
  const { auth } = useServerAuth();
  const [open, setOpen] = useState(false);
  const [marks, setMarks] = useState<string>(sub.marks !== undefined ? String(sub.marks) : '');
  const [feedback, setFeedback] = useState(sub.feedback || '');

  const grade = useMutation({
    mutationFn: () => gradeSubmissionAction(auth, { submissionId: sub.id, marks: Number(marks), feedback }),
    onSuccess: (res) => {
      if (!res.success) { toast.error(res.error); return; }
      toast.success(`Graded ${sub.studentName}`);
      setOpen(false);
      onGraded();
    },
  });

  return (
    <div className="px-3 py-2.5">
      <div className="flex items-center gap-3">
        <div className="flex-1 min-w-0">
          <p className="text-xs font-medium truncate">
            {sub.studentName} {sub.rollNumber && <span className="text-muted-foreground font-normal">• {sub.rollNumber}</span>}
            {sub.section && <span className="text-muted-foreground font-normal"> • Sec {sub.section}</span>}
          </p>
          <p className="text-[10px] text-muted-foreground">Submitted {formatWhen(sub.submittedAt)}</p>
        </div>
        {sub.status === 'late' && <Badge variant="warning" className="text-[10px]">Late</Badge>}
        {sub.status === 'evaluated'
          ? <Badge variant="success" className="text-[10px]">{sub.marks}/{maxMarks}</Badge>
          : <Badge variant="secondary" className="text-[10px]">Not graded</Badge>}
        <Button variant={open ? 'secondary' : 'outline'} size="sm" className="h-7 text-[11px]" onClick={() => setOpen(o => !o)}>
          {sub.status === 'evaluated' ? 'Review' : 'Grade'}
        </Button>
      </div>

      {open && (
        <div className="mt-3 space-y-2.5 rounded-xl bg-muted/30 p-3">
          {sub.textContent && <p className="text-xs whitespace-pre-wrap bg-background rounded-lg border border-border/60 p-2.5 max-h-48 overflow-y-auto">{sub.textContent}</p>}
          {sub.fileKey && (
            <Button variant="outline" size="sm" className="h-7 text-[11px] gap-1.5" onClick={() => openFile(auth, sub.fileKey)}>
              <Download className="w-3.5 h-3.5" /> {sub.fileName || 'Open file'}
            </Button>
          )}
          <div className="grid grid-cols-[110px_1fr] gap-2 items-start">
            <div className="space-y-1">
              <Label className="text-[10px]">Marks (/{maxMarks})</Label>
              <Input type="number" min={0} max={maxMarks} step={0.5} value={marks} onChange={(e) => setMarks(e.target.value)} className="h-8 text-xs" />
            </div>
            <div className="space-y-1">
              <Label className="text-[10px]">Feedback</Label>
              <textarea value={feedback} onChange={(e) => setFeedback(e.target.value)} rows={2} className={textareaCls} placeholder="Comments for the student (optional)" />
            </div>
          </div>
          <div className="flex justify-end">
            <Button size="sm" className="h-7 text-[11px]" disabled={grade.isPending || marks === ''} onClick={() => grade.mutate()}>
              {grade.isPending ? 'Saving…' : 'Save Grade'}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

function SubmissionsDialog({ assignment, onClose, onChanged }: { assignment: Assignment; onClose: () => void; onChanged: () => void }) {
  const { auth } = useServerAuth();
  const { data, isLoading, refetch } = useQuery({
    queryKey: ['assignmentSubmissions', assignment.id],
    queryFn: () => getAssignmentSubmissionsAction(auth, assignment.id),
  });
  const res = data?.success ? data.data : null;
  const submittedIds = new Set(res?.submissions.map(s => s.studentId));
  const missing = res?.roster.filter(s => !submittedIds.has(s.id)) || [];
  const graded = res?.submissions.filter(s => s.status === 'evaluated') || [];
  const avg = graded.length ? Math.round((graded.reduce((t, s) => t + (s.marks || 0), 0) / graded.length) * 10) / 10 : null;

  const exportCsv = () => {
    const rows = [['Roll Number', 'Name', 'Section', 'Status', 'Submitted At', 'Marks', 'Max', 'Feedback']];
    res?.submissions.forEach(s => rows.push([s.rollNumber, s.studentName, s.section || '', s.status, s.submittedAt, s.marks !== undefined ? String(s.marks) : '', String(assignment.maxMarks), s.feedback || '']));
    missing.forEach(s => rows.push([s.rollNumber, s.name, s.section, 'not_submitted', '', '', String(assignment.maxMarks), '']));
    const csv = rows.map(r => r.map(c => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    const link = document.createElement('a');
    link.href = url; link.download = `${assignment.title.replace(/\s+/g, '_')}_marks.csv`; link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="sm:max-w-3xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Submissions — {assignment.title}</DialogTitle>
          <DialogDescription>{assignment.courseCode} • Due {formatWhen(assignment.deadline)} • {assignment.maxMarks} marks</DialogDescription>
        </DialogHeader>

        {isLoading ? <Skeleton className="h-48 w-full" /> : data && !data.success ? (
          <p className="text-xs text-destructive">{data.error}</p>
        ) : res && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <StatTile label="Submitted" value={`${res.submissions.length}/${res.roster.length || res.submissions.length}`} />
              <StatTile label="Graded" value={graded.length} />
              <StatTile label="Late" value={res.submissions.filter(s => s.status === 'late').length} />
              <StatTile label="Average" value={avg !== null ? `${avg}/${assignment.maxMarks}` : '—'} />
            </div>
            <Tabs defaultValue="submitted">
              <div className="flex items-center justify-between gap-2">
                <TabsList>
                  <TabsTrigger value="submitted" className="text-xs">Submitted ({res.submissions.length})</TabsTrigger>
                  <TabsTrigger value="missing" className="text-xs">Not submitted ({missing.length})</TabsTrigger>
                </TabsList>
                <Button variant="outline" size="sm" className="h-7 text-[11px]" onClick={exportCsv}>Export CSV</Button>
              </div>
              <TabsContent value="submitted" className="mt-3">
                {res.submissions.length ? (
                  <div className="rounded-xl border border-border/70 divide-y divide-border/60">
                    {res.submissions.map(s => (
                      <GradeRow key={s.id} sub={s} maxMarks={assignment.maxMarks} onGraded={() => { refetch(); onChanged(); }} />
                    ))}
                  </div>
                ) : <p className="text-xs text-muted-foreground py-8 text-center">No submissions yet.</p>}
              </TabsContent>
              <TabsContent value="missing" className="mt-3">
                {missing.length ? (
                  <div className="rounded-xl border border-border/70 divide-y divide-border/60">
                    {missing.map(s => (
                      <div key={s.id} className="px-3 py-2 text-xs flex justify-between">
                        <span>{s.name} <span className="text-muted-foreground">• {s.rollNumber}</span></span>
                        <span className="text-muted-foreground">Sec {s.section}</span>
                      </div>
                    ))}
                  </div>
                ) : <p className="text-xs text-muted-foreground py-8 text-center">Everyone in the class has submitted.</p>}
              </TabsContent>
            </Tabs>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

// ============================================================
// Page
// ============================================================

function AssignmentsPageInner() {
  const { user } = useAuth();
  const { auth } = useServerAuth();
  const queryClient = useQueryClient();
  const searchParams = useSearchParams();
  const router = useRouter();
  const [editing, setEditing] = useState<Assignment | null>(null);
  const [viewing, setViewing] = useState<Assignment | null>(null);
  const [deleting, setDeleting] = useState<Assignment | null>(null);

  // /faculty/assignments?new=1 (from the dashboard / old create page) opens the editor
  useEffect(() => {
    if (searchParams.get('new') === '1') {
      setEditing(blankAssignment());
      router.replace('/faculty/assignments');
    }
  }, [searchParams, router]);

  const { data: assignments, isLoading } = useQuery({
    queryKey: ['facultyAssignments', user?.id],
    queryFn: async () => {
      const res = await listAssignmentsAction(auth);
      if (!res.success) { toast.error(res.error); return []; }
      return res.data;
    },
    enabled: !!user?.id,
  });
  const { data: teachingOptions = [] } = useQuery({
    queryKey: ['facultyTeachingOptions', user?.id],
    queryFn: () => getFacultyTeachingOptionsAction(auth),
    enabled: !!user?.id,
  });

  const refresh = () => queryClient.invalidateQueries({ queryKey: ['facultyAssignments'] });

  const del = useMutation({
    mutationFn: (a: Assignment) => deleteAssignmentAction(auth, a.id),
    onSuccess: (res) => {
      if (!res.success) { toast.error(res.error); return; }
      toast.success('Assignment deleted');
      setDeleting(null);
      refresh();
    },
  });

  const togglePublish = useMutation({
    mutationFn: (a: Assignment) => saveAssignmentAction(auth, { ...a, isPublished: a.isPublished === false }),
    onSuccess: (res) => {
      if (!res.success) { toast.error(res.error); return; }
      toast.success(res.data.isPublished ? 'Assignment visible to students' : 'Assignment hidden from students');
      refresh();
    },
  });

  const sorted = useMemo(() => [...(assignments || [])].sort((x, y) => new Date(y.deadline).getTime() - new Date(x.deadline).getTime()), [assignments]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-foreground">Assignments</h2>
          <p className="text-xs text-muted-foreground mt-0.5">Create assignments for a year and section, collect submissions and grade them</p>
        </div>
        <Button size="sm" className="h-9 gap-1.5" onClick={() => setEditing(blankAssignment())}>
          <Plus className="w-4 h-4" /> Create Assignment
        </Button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
        {isLoading && [0, 1, 2].map(i => <Skeleton key={i} className="h-56 rounded-2xl" />)}
        {sorted.map(a => {
          const overdue = Date.now() > new Date(a.deadline).getTime();
          const pending = a.totalSubmissions - a.evaluatedCount;
          return (
            <Card key={a.id} className="border border-border/70 hover:border-border transition-all shadow-xs flex flex-col justify-between">
              <CardHeader className="p-5 pb-4 border-b border-border/70 bg-muted/20">
                <div className="flex justify-between items-start mb-2">
                  <div className="flex gap-1.5">
                    {a.isPublished === false ? <Badge variant="secondary" className="text-[10px]">Hidden</Badge>
                      : overdue ? <Badge variant="secondary" className="text-[10px]">Closed</Badge>
                      : <Badge variant="success" className="text-[10px]">Open</Badge>}
                    {pending > 0 && <Badge variant="warning" className="text-[10px]">{pending} to grade</Badge>}
                  </div>
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button variant="ghost" size="icon" className="h-7 w-7 rounded-lg text-muted-foreground hover:text-foreground"><Settings2 className="w-3.5 h-3.5" /></Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="text-xs">
                      <DropdownMenuItem onClick={() => setEditing(a)}><Pencil className="w-3.5 h-3.5 mr-2" />Edit</DropdownMenuItem>
                      <DropdownMenuItem onClick={() => togglePublish.mutate(a)}>
                        {a.isPublished === false ? <><Eye className="w-3.5 h-3.5 mr-2" />Show to students</> : <><EyeOff className="w-3.5 h-3.5 mr-2" />Hide from students</>}
                      </DropdownMenuItem>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem onClick={() => setDeleting(a)} className="text-destructive focus:text-destructive"><Trash2 className="w-3.5 h-3.5 mr-2" />Delete</DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
                <CardTitle className="text-base font-semibold line-clamp-1">{a.title}</CardTitle>
                <CardDescription className="text-xs">{a.courseCode} • {a.courseName}</CardDescription>
                <div className="pt-1.5"><AudienceBadge item={a} /></div>
              </CardHeader>
              <CardContent className="p-5 flex-1 flex flex-col justify-between space-y-4">
                <div className="space-y-2 text-xs text-muted-foreground">
                  <div className="flex items-center gap-2"><CalendarClock className="w-3.5 h-3.5 text-primary" /> Due {formatWhen(a.deadline)}</div>
                  <div className="flex items-center gap-2"><Award className="w-3.5 h-3.5 text-primary" /> {a.maxMarks} marks</div>
                  <div className="flex items-center gap-2"><Users className="w-3.5 h-3.5 text-primary" /> {a.totalSubmissions} submitted • {a.evaluatedCount} graded</div>
                  {a.referenceFileName && (
                    <button type="button" onClick={() => openFile(auth, a.referenceFileKey, a.referenceFileUrl)} className="flex items-center gap-2 hover:text-foreground">
                      <Paperclip className="w-3.5 h-3.5 text-primary" /> <span className="truncate">{a.referenceFileName}</span>
                    </button>
                  )}
                </div>
                <div className="pt-3 border-t border-border/60 flex gap-2">
                  <Button variant="outline" size="sm" className="flex-1 h-8 text-xs" onClick={() => setEditing(a)}>Edit</Button>
                  <Button size="sm" className="flex-1 h-8 text-xs gap-1.5" onClick={() => setViewing(a)}>
                    {pending > 0 ? <Clock className="w-3.5 h-3.5" /> : <CheckCircle2 className="w-3.5 h-3.5" />} Submissions
                  </Button>
                </div>
              </CardContent>
            </Card>
          );
        })}
        {!isLoading && !sorted.length && (
          <div className="col-span-full py-16 text-center flex flex-col items-center border border-border/70 rounded-2xl bg-card">
            <div className="w-12 h-12 rounded-2xl bg-muted/60 flex items-center justify-center mb-3"><FileText className="w-6 h-6 text-muted-foreground" /></div>
            <p className="font-semibold text-sm">No assignments yet</p>
            <p className="text-xs text-muted-foreground mt-1">Create one and assign it to a year and section.</p>
          </div>
        )}
      </div>

      {editing && (
        <AssignmentEditorDialog key={editing.id || 'new'} initial={editing} teachingOptions={teachingOptions}
          onClose={() => setEditing(null)} onSaved={() => { setEditing(null); refresh(); }} />
      )}
      {viewing && <SubmissionsDialog assignment={viewing} onClose={() => setViewing(null)} onChanged={refresh} />}
      <ConfirmDialog
        open={!!deleting}
        title="Delete assignment?"
        description={`"${deleting?.title}" and all ${deleting?.totalSubmissions || 0} submission(s) will be permanently removed.`}
        pending={del.isPending}
        onConfirm={() => deleting && del.mutate(deleting)}
        onClose={() => setDeleting(null)}
      />
    </div>
  );
}

export default function FacultyAssignmentsPage() {
  return (
    <Suspense fallback={null}>
      <AssignmentsPageInner />
    </Suspense>
  );
}
