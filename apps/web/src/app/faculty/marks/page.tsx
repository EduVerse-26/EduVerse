'use client';

import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { FileSpreadsheet, Save, CheckCircle2, Award, Wand2, AlertTriangle } from 'lucide-react';
import { toast } from 'sonner';
import { useServerAuth } from '@/lib/use-server-auth';
import { getAttendanceClassesAction } from '@/lib/attendance-actions';
import { getMarksheetAction, saveMarksheetAction, type MarksRow } from '@/lib/performance-actions';
import { YEAR_LABELS } from '@/lib/resource-audience';

const LIMITS = { midterm: 30, assignment: 10, quiz: 10 } as const;
type Field = keyof typeof LIMITS;
type Draft = Record<string, Record<Field, string>>;

const toStr = (n: number | null) => (n === null || n === undefined ? '' : String(n));
const toNum = (s: string) => (s.trim() === '' ? null : Number(s));

export default function MarksPage() {
  const { auth, ready } = useServerAuth();
  const queryClient = useQueryClient();
  const [classKey, setClassKey] = useState('');
  const [draft, setDraft] = useState<Draft>({});
  const [dirty, setDirty] = useState(false);

  const { data: classesResult } = useQuery({ queryKey: ['attendanceClasses'], queryFn: () => getAttendanceClassesAction(auth), enabled: ready });
  const classes = useMemo(() => (classesResult?.success ? classesResult.data.filter(c => c.courseId) : []), [classesResult]);
  const cls = classes.find(c => c.key === classKey);

  const { data: sheetResult, isLoading } = useQuery({
    queryKey: ['marksheet', classKey],
    queryFn: () => getMarksheetAction(auth, { courseId: cls!.courseId, academicYear: cls!.academicYear, section: cls!.section }),
    enabled: ready && !!cls,
  });
  const sheet = sheetResult?.success ? sheetResult.data : null;

  // Load saved marks into the editable draft whenever a class is opened
  useEffect(() => {
    if (!sheet) return;
    setDraft(Object.fromEntries(sheet.rows.map(r => [r.studentId, { midterm: toStr(r.midterm), assignment: toStr(r.assignment), quiz: toStr(r.quiz) }])));
    setDirty(false);
  }, [sheet]);

  const edit = (id: string, f: Field, v: string) => { setDraft(d => ({ ...d, [id]: { ...d[id], [f]: v } })); setDirty(true); };
  const invalid = (v: string, f: Field) => v.trim() !== '' && (!Number.isFinite(Number(v)) || Number(v) < 0 || Number(v) > LIMITS[f]);
  const anyInvalid = Object.values(draft).some(r => (Object.keys(LIMITS) as Field[]).some(f => invalid(r?.[f] || '', f)));
  const total = (r?: Record<Field, string>) => {
    if (!r) return null;
    const parts = (Object.keys(LIMITS) as Field[]).map(f => toNum(r[f])).filter((x): x is number => x !== null && Number.isFinite(x));
    return parts.length ? Math.round(parts.reduce((a, b) => a + b, 0) * 100) / 100 : null;
  };

  const fillSuggested = () => {
    if (!sheet) return;
    let filled = 0;
    setDraft(d => {
      const next = { ...d };
      for (const r of sheet.rows) {
        const cur = next[r.studentId] || { midterm: '', assignment: '', quiz: '' };
        const a = cur.assignment === '' && r.suggestedAssignment !== null ? String(r.suggestedAssignment) : cur.assignment;
        const q = cur.quiz === '' && r.suggestedQuiz !== null ? String(r.suggestedQuiz) : cur.quiz;
        if (a !== cur.assignment || q !== cur.quiz) filled++;
        next[r.studentId] = { ...cur, assignment: a, quiz: q };
      }
      return next;
    });
    setDirty(true);
    setTimeout(() => toast.success(filled ? `Filled empty assignment/quiz marks for ${filled} student${filled === 1 ? '' : 's'} from their graded work.` : 'No graded assignments or quizzes found for this course yet.'), 0);
  };

  const save = useMutation({
    mutationFn: () => saveMarksheetAction(auth, { courseId: cls!.courseId, courseCode: cls!.courseCode, courseName: cls!.courseName, academicYear: cls!.academicYear, section: cls!.section },
      Object.entries(draft).map(([studentId, r]) => ({ studentId, midterm: toNum(r.midterm), assignment: toNum(r.assignment), quiz: toNum(r.quiz) }))),
    onSuccess: (res) => {
      if (!res.success) { toast.error(res.error); return; }
      toast.success(`Marks saved for ${res.data.saved} student${res.data.saved === 1 ? '' : 's'}.`);
      setDirty(false);
      queryClient.invalidateQueries({ queryKey: ['marksheet', classKey] });
    },
    onError: () => toast.error('Could not save marks. Please try again.'),
  });

  const exportCsv = () => {
    if (!sheet || !cls) return;
    const rows = [['Roll Number', 'Name', 'Midterm (30)', 'Assignment (10)', 'Quiz (10)', 'Total (50)'],
      ...sheet.rows.map(r => { const d = draft[r.studentId]; return [r.rollNumber, r.name, d?.midterm || '', d?.assignment || '', d?.quiz || '', toStr(total(d))]; })];
    const csv = rows.map(r => r.map(c => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    const a = document.createElement('a'); a.href = url; a.download = `marks_${cls.courseCode}_year${cls.academicYear}_${cls.section}.csv`; a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-foreground">Internal Marks</h2>
          <p className="text-xs text-muted-foreground mt-0.5">Midterm (30) + Assignment (10) + Quiz (10) = 50 for each class you teach</p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" className="h-9 gap-1.5" onClick={exportCsv} disabled={!sheet?.rows.length}>
            <FileSpreadsheet className="w-4 h-4 text-muted-foreground" /> Export CSV
          </Button>
          <Button size="sm" className="h-9 gap-1.5" disabled={!cls || !dirty || anyInvalid || save.isPending} onClick={() => save.mutate()}>
            <Save className="w-4 h-4" /> {save.isPending ? 'Saving…' : 'Save Marks'}
          </Button>
        </div>
      </div>

      {sheet?.tableMissing && (
        <p className="flex items-start gap-2 rounded-2xl bg-amber-500/10 px-4 py-3 text-xs text-amber-800 dark:text-amber-300">
          <AlertTriangle className="w-4 h-4 shrink-0" /> The marks table hasn&apos;t been created yet. Run RUN_ALL_assessments.sql in Supabase before saving.
        </p>
      )}

      <Card className="border border-border/70 shadow-xs overflow-hidden">
        <CardHeader className="bg-muted/30 border-b border-border/70 py-4 px-6">
          <div className="flex flex-col sm:flex-row gap-4 justify-between items-start sm:items-center">
            <div className="space-y-0.5">
              <CardTitle className="text-sm font-semibold flex items-center gap-2 text-foreground"><Award className="w-4 h-4 text-primary" /> Select Class</CardTitle>
              <CardDescription className="text-xs">Classes from your timetable</CardDescription>
            </div>
            <div className="flex gap-2 w-full sm:w-auto">
              <Select value={classKey} onValueChange={(v) => {
                if (dirty && !window.confirm('You have unsaved marks. Switch class and discard them?')) return;
                setClassKey(v);
              }}>
                <SelectTrigger className="w-full sm:w-[320px] h-10 rounded-xl"><SelectValue placeholder={classes.length ? 'Select class…' : 'No classes on your timetable'} /></SelectTrigger>
                <SelectContent className="rounded-xl">
                  {classes.map(c => (
                    <SelectItem key={c.key} value={c.key}>{c.courseCode} – {c.courseName} • {YEAR_LABELS[c.academicYear]} Sec {c.section}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Button variant="outline" size="sm" className="h-10 gap-1.5 shrink-0" disabled={!sheet?.rows.length} onClick={fillSuggested} title="Fill empty assignment and quiz marks from graded work in this course">
                <Wand2 className="w-4 h-4" /> Auto-fill
              </Button>
            </div>
          </div>
        </CardHeader>

        <CardContent className="p-0">
          {!cls ? (
            <div className="py-16 text-center text-muted-foreground">
              <FileSpreadsheet className="w-10 h-10 mx-auto mb-3 opacity-30" />
              <p className="text-sm font-medium text-foreground">No class selected</p>
              <p className="text-xs mt-1">Choose a class above to enter marks.</p>
            </div>
          ) : isLoading ? (
            <div className="py-16 text-center text-muted-foreground text-xs">Loading marksheet…</div>
          ) : sheetResult && !sheetResult.success ? (
            <div className="py-16 text-center text-sm text-destructive">{sheetResult.error}</div>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow className="bg-muted/40">
                    <TableHead className="w-[120px]">Roll No.</TableHead>
                    <TableHead>Student Name</TableHead>
                    <TableHead className="w-[130px]">Midterm (30)</TableHead>
                    <TableHead className="w-[130px]">Assign. (10)</TableHead>
                    <TableHead className="w-[130px]">Quiz (10)</TableHead>
                    <TableHead className="w-[100px]">Total (50)</TableHead>
                    <TableHead className="w-[110px] text-right">Status</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {sheet?.rows.map((r: MarksRow) => {
                    const d = draft[r.studentId] || { midterm: '', assignment: '', quiz: '' };
                    return (
                      <TableRow key={r.studentId} className="hover:bg-muted/20">
                        <TableCell className="font-mono text-xs">{r.rollNumber || '—'}</TableCell>
                        <TableCell className="font-medium text-sm text-foreground">{r.name}</TableCell>
                        {(Object.keys(LIMITS) as Field[]).map(f => (
                          <TableCell key={f}>
                            <Input
                              type="number" min={0} max={LIMITS[f]} step="0.5" value={d[f]}
                              onChange={(e) => edit(r.studentId, f, e.target.value)}
                              placeholder={f === 'assignment' && r.suggestedAssignment !== null ? String(r.suggestedAssignment) : f === 'quiz' && r.suggestedQuiz !== null ? String(r.suggestedQuiz) : '—'}
                              className={`w-20 h-8 text-xs rounded-lg ${invalid(d[f], f) ? 'ring-2 ring-destructive' : ''}`}
                            />
                          </TableCell>
                        ))}
                        <TableCell className="font-semibold text-sm text-foreground font-mono">{toStr(total(d)) || '—'}</TableCell>
                        <TableCell className="text-right">
                          {r.updatedAt ? <Badge variant="success" className="text-[10px]"><CheckCircle2 className="w-3 h-3 mr-1" /> Saved</Badge>
                            : <Badge variant="outline" className="text-[10px]">Not entered</Badge>}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                  {!sheet?.rows.length && (
                    <TableRow>
                      <TableCell colSpan={7} className="text-center py-10 text-xs text-muted-foreground">No students found in this year and section.</TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>
      {anyInvalid && <p className="text-xs text-destructive">Some marks are outside the allowed range (midterm 0–30, assignment and quiz 0–10).</p>}
    </div>
  );
}
