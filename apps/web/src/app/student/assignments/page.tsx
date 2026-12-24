'use client';

import { useMemo, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { FileText, Clock, Upload, User, Award, Paperclip, CheckCircle2, AlertCircle, Loader2, X, MessageSquare } from 'lucide-react';
import { getTimeRemaining } from '@eduverse/utils';
import { toast } from 'sonner';
import { useServerAuth } from '@/lib/use-server-auth';
import { listAssignmentsAction, submitAssignmentAction, getAssignmentFileLinkAction, type StudentAssignment } from '@/lib/assignment-actions';
import { openFileLink } from '@/lib/open-file-link';
import type { Auth } from '@/lib/assessments-actions';
import { uploadAssignmentFile } from '@/lib/upload-assignment-file';
import { formatWhen, textareaCls } from '@/components/assessments/shared';

type Filter = 'pending' | 'submitted' | 'graded' | 'all';

function statusOf(a: StudentAssignment) {
  const s = a.mySubmission;
  if (s?.status === 'evaluated') return { key: 'graded' as const, label: `Graded ${s.marks}/${a.maxMarks}`, tone: 'success' as const };
  if (s) return { key: 'submitted' as const, label: s.status === 'late' ? 'Submitted late' : 'Submitted', tone: s.status === 'late' ? 'warning' as const : 'default' as const };
  if (Date.now() > new Date(a.deadline).getTime()) {
    return a.allowLate === false
      ? { key: 'missed' as const, label: 'Missed', tone: 'destructive' as const }
      : { key: 'pending' as const, label: 'Overdue', tone: 'destructive' as const };
  }
  return { key: 'pending' as const, label: 'Pending', tone: 'secondary' as const };
}

const openFile = (auth: Auth, key?: string) => { if (key) openFileLink(() => getAssignmentFileLinkAction(auth, key)); };

function SubmitDialog({ assignment, onClose, onDone }: { assignment: StudentAssignment; onClose: () => void; onDone: () => void }) {
  const { auth } = useServerAuth();
  const prev = assignment.mySubmission;
  const [text, setText] = useState(prev?.textContent || '');
  const [file, setFile] = useState<File | null>(null);
  const [keepPrevFile, setKeepPrevFile] = useState(!!prev?.fileKey);
  const late = Date.now() > new Date(assignment.deadline).getTime();

  const submit = useMutation({
    mutationFn: async () => {
      let f: { fileKey?: string; fileName?: string; fileSize?: number } = keepPrevFile && prev?.fileKey
        ? { fileKey: prev.fileKey, fileName: prev.fileName, fileSize: prev.fileSize } : {};
      if (file) {
        const up = await uploadAssignmentFile(auth, file);
        f = { fileKey: up.key, fileName: up.name, fileSize: up.size };
      }
      return submitAssignmentAction(auth, { assignmentId: assignment.id, textContent: text, ...f });
    },
    onSuccess: (res) => {
      if (!res.success) { toast.error(res.error); return; }
      toast.success(res.data.status === 'late' ? 'Submitted (marked late)' : 'Assignment submitted');
      onDone();
    },
    onError: (e: any) => toast.error(e?.message || 'Submission failed'),
  });

  const hasContent = !!text.trim() || !!file || (keepPrevFile && !!prev?.fileKey);

  return (
    <Dialog open onOpenChange={(o) => { if (!o && !submit.isPending) onClose(); }}>
      <DialogContent className="sm:max-w-xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{prev ? 'Update Submission' : 'Submit Assignment'}</DialogTitle>
          <DialogDescription>{assignment.title} • Due {formatWhen(assignment.deadline)}</DialogDescription>
        </DialogHeader>

        {late && (
          <div className="flex items-center gap-2 rounded-xl border border-amber-500/30 bg-amber-500/5 px-3 py-2 text-[11px] text-amber-700 dark:text-amber-400">
            <AlertCircle className="w-3.5 h-3.5" /> The deadline has passed. This submission will be marked late.
          </div>
        )}

        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label className="text-xs font-semibold">Attach file</Label>
            {file ? (
              <div className="flex items-center gap-2 rounded-xl border border-border/70 px-3 py-2 text-xs">
                <Paperclip className="w-3.5 h-3.5 text-primary" /><span className="truncate flex-1">{file.name}</span>
                <Button type="button" variant="ghost" size="icon" className="h-6 w-6" onClick={() => setFile(null)}><X className="w-3.5 h-3.5" /></Button>
              </div>
            ) : keepPrevFile && prev?.fileName ? (
              <div className="flex items-center gap-2 rounded-xl border border-border/70 px-3 py-2 text-xs">
                <Paperclip className="w-3.5 h-3.5 text-primary" /><span className="truncate flex-1">{prev.fileName} (current)</span>
                <Button type="button" variant="ghost" size="icon" className="h-6 w-6" onClick={() => setKeepPrevFile(false)}><X className="w-3.5 h-3.5" /></Button>
              </div>
            ) : (
              <Input type="file" onChange={(e) => setFile(e.target.files?.[0] || null)} className="h-9 text-xs rounded-xl" />
            )}
            <p className="text-[10px] text-muted-foreground">PDF, DOCX, ZIP, images or code files — up to 25 MB.</p>
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs font-semibold">Answer / notes <span className="font-normal text-muted-foreground">(optional if you attach a file)</span></Label>
            <textarea value={text} onChange={(e) => setText(e.target.value)} rows={6} className={textareaCls} placeholder="Type your answer or any notes for your faculty…" />
          </div>
        </div>

        <DialogFooter className="gap-2">
          <Button variant="outline" size="sm" onClick={onClose} disabled={submit.isPending}>Cancel</Button>
          <Button size="sm" onClick={() => submit.mutate()} disabled={!hasContent || submit.isPending}>
            {submit.isPending ? <><Loader2 className="w-3.5 h-3.5 animate-spin mr-1" />Submitting…</> : prev ? 'Resubmit' : 'Submit'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export default function StudentAssignmentsPage() {
  const { auth, ready } = useServerAuth();
  const queryClient = useQueryClient();
  const [filter, setFilter] = useState<Filter>('pending');
  const [submitting, setSubmitting] = useState<StudentAssignment | null>(null);

  const { data, isLoading } = useQuery({
    queryKey: ['studentAssignments'],
    queryFn: () => listAssignmentsAction(auth),
    enabled: ready,
  });
  const assignments = data?.success ? data.data : [];

  const counts = useMemo(() => {
    const c = { pending: 0, submitted: 0, graded: 0, all: assignments.length };
    assignments.forEach(a => { const k = statusOf(a).key; if (k === 'pending') c.pending++; else if (k === 'submitted') c.submitted++; else if (k === 'graded') c.graded++; });
    return c;
  }, [assignments]);

  const shown = assignments
    .filter(a => filter === 'all' || statusOf(a).key === filter)
    .sort((x, y) => new Date(x.deadline).getTime() - new Date(y.deadline).getTime());

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-bold tracking-tight text-foreground">Assignments</h2>
        <p className="text-xs text-muted-foreground mt-0.5">Assignments for your year and section — submit before the deadline</p>
      </div>

      {data && !data.success && (
        <div className="flex items-center gap-2 rounded-xl border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive">
          <AlertCircle className="w-4 h-4" /> {data.error}
        </div>
      )}

      <Tabs value={filter} onValueChange={(v) => setFilter(v as Filter)}>
        <TabsList className="h-auto p-1 bg-muted/60 flex-wrap">
          <TabsTrigger value="pending">Pending ({counts.pending})</TabsTrigger>
          <TabsTrigger value="submitted">Submitted ({counts.submitted})</TabsTrigger>
          <TabsTrigger value="graded">Graded ({counts.graded})</TabsTrigger>
          <TabsTrigger value="all">All ({counts.all})</TabsTrigger>
        </TabsList>
      </Tabs>

      {isLoading ? (
        <div className="space-y-3">{[0, 1, 2].map(i => <Skeleton key={i} className="h-28 rounded-2xl" />)}</div>
      ) : !shown.length ? (
        <Card className="border border-border/70"><CardContent className="py-14 text-center">
          <FileText className="w-8 h-8 mx-auto text-muted-foreground mb-2" />
          <p className="text-sm font-semibold">{filter === 'pending' ? 'Nothing pending' : 'No assignments here'}</p>
          <p className="text-xs text-muted-foreground mt-1">Assignments your faculty post for your section will appear here.</p>
        </CardContent></Card>
      ) : (
        <div className="space-y-3">
          {shown.map(a => {
            const st = statusOf(a);
            const remaining = getTimeRemaining(a.deadline);
            const sub = a.mySubmission;
            const canSubmit = sub?.status !== 'evaluated' && st.key !== 'missed';
            return (
              <Card key={a.id} className="border border-border/70 hover:border-border transition-all shadow-xs">
                <CardContent className="p-5 space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h3 className="font-semibold text-sm">{a.title}</h3>
                        <Badge variant="outline" className="text-[10px] font-mono">{a.courseCode}</Badge>
                        <Badge variant={st.tone} className="text-[10px]">{st.label}</Badge>
                      </div>
                      {a.description && <p className="text-xs text-muted-foreground whitespace-pre-wrap line-clamp-3">{a.description}</p>}
                      <div className="flex items-center gap-4 flex-wrap text-[11px] text-muted-foreground pt-1">
                        <span className="flex items-center gap-1"><User className="w-3 h-3" />{a.facultyName}</span>
                        <span className="flex items-center gap-1"><Award className="w-3 h-3" />{a.maxMarks} marks</span>
                        <span className={`flex items-center gap-1 ${!sub && remaining.urgency === 'high' ? 'text-destructive font-medium' : ''}`}>
                          <Clock className="w-3 h-3" />{formatWhen(a.deadline)}{!sub && !remaining.isOverdue ? ` • ${remaining.text}` : ''}
                        </span>
                        {a.referenceFileKey && (
                          <button type="button" onClick={() => openFile(auth, a.referenceFileKey)} className="flex items-center gap-1 text-primary hover:underline">
                            <Paperclip className="w-3 h-3" />{a.referenceFileName || 'Reference file'}
                          </button>
                        )}
                      </div>
                    </div>
                    {canSubmit && (
                      <Button size="sm" variant={sub ? 'outline' : 'default'} className="h-8 text-xs gap-1.5 shrink-0" onClick={() => setSubmitting(a)}>
                        <Upload className="w-3.5 h-3.5" />{sub ? 'Update submission' : 'Submit'}
                      </Button>
                    )}
                  </div>

                  {sub && (
                    <div className="rounded-xl bg-muted/30 border border-border/60 p-3 space-y-1.5 text-xs">
                      <p className="flex items-center gap-1.5 text-muted-foreground">
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" /> Submitted {formatWhen(sub.submittedAt)}
                        {sub.fileKey && (
                          <button type="button" onClick={() => openFile(auth, sub.fileKey)} className="ml-2 text-primary hover:underline flex items-center gap-1">
                            <Paperclip className="w-3 h-3" />{sub.fileName}
                          </button>
                        )}
                      </p>
                      {sub.status === 'evaluated' && (
                        <>
                          <p className="font-semibold text-foreground">Marks: {sub.marks}/{a.maxMarks}</p>
                          {sub.feedback && <p className="flex items-start gap-1.5 text-muted-foreground"><MessageSquare className="w-3.5 h-3.5 mt-0.5 shrink-0" />{sub.feedback}</p>}
                        </>
                      )}
                    </div>
                  )}
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {submitting && (
        <SubmitDialog
          assignment={submitting}
          onClose={() => setSubmitting(null)}
          onDone={() => { setSubmitting(null); queryClient.invalidateQueries({ queryKey: ['studentAssignments'] }); }}
        />
      )}
    </div>
  );
}
