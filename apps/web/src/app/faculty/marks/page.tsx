'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import * as XLSX from 'xlsx';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { FileSpreadsheet, Save, CheckCircle2, Award, AlertTriangle, Calculator, Download, Upload, X } from 'lucide-react';
import { toast } from 'sonner';
import { useServerAuth } from '@/lib/use-server-auth';
import { getAttendanceClassesAction } from '@/lib/attendance-actions';
import { getMarksheetAction, saveMarksheetAction, type MarksRow } from '@/lib/performance-actions';
import { YEAR_LABELS } from '@/lib/resource-audience';
import {
  ATTENDANCE_BANDS, ENTRY_FIELDS, ENTRY_LABELS, ENTRY_LIMITS, MAX, MID_RULE, computeInternal,
  type EntryField, type MarkEntry,
} from '@/lib/internal-marks-rules';

type Draft = Record<string, Record<EntryField, string>>;

const toStr = (n: number | null | undefined) => (n === null || n === undefined ? '' : String(n));
const toNum = (s: string) => (s.trim() === '' ? null : Number(s));
const blankRow = (): Record<EntryField, string> => ({ mid1: '', mid2: '', assignment1: '', assignment2: '', pedagogy: '' });
const toEntry = (r: Record<EntryField, string>): MarkEntry => Object.fromEntries(ENTRY_FIELDS.map(f => [f, toNum(r[f])])) as MarkEntry;
/** Column headers of the downloadable template (the import also accepts close variants, e.g. "Mid1", "Assign. 1"). */
const TEMPLATE_HEADERS: [string, ...string[]] = ['Roll Number', 'Name', 'Mid 1 (20)', 'Mid 2 (20)', 'Assignment 1 (10)', 'Assignment 2 (10)', 'Pedagogy (5)'];
/** "Mid 1 (20)" → "mid1", "Assign. 1" → "assign1" */
const normHeader = (h: string) => h.replace(/\(.*?\)/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
const HEADER_FIELD: Record<string, EntryField> = {
  mid1: 'mid1', midterm1: 'mid1', mid2: 'mid2', midterm2: 'mid2',
  assignment1: 'assignment1', assign1: 'assignment1', asg1: 'assignment1', a1: 'assignment1',
  assignment2: 'assignment2', assign2: 'assignment2', asg2: 'assignment2', a2: 'assignment2',
  pedagogy: 'pedagogy', ped: 'pedagogy',
};
const ROLL_HEADERS = ['rollnumber', 'rollno', 'roll', 'regdno', 'regno', 'registrationnumber'];
const norm = (s: unknown) => String(s ?? '').trim().toLowerCase().replace(/\s+/g, ' ');

interface ImportReport { file: string; students: number; cells: number; unmatched: string[]; problems: string[] }

function downloadCsv(name: string, rows: (string | number)[][]) {
  const csv = rows.map(r => r.map(c => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n');
  const url = URL.createObjectURL(new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' })); // BOM: Excel opens it as UTF-8
  const a = document.createElement('a'); a.href = url; a.download = name; a.click();
  URL.revokeObjectURL(url);
}

const SHORT: Record<EntryField, string> = { mid1: 'Mid 1', mid2: 'Mid 2', assignment1: 'Assign. 1', assignment2: 'Assign. 2', pedagogy: 'Pedagogy' };

export default function MarksPage() {
  const { auth, ready } = useServerAuth();
  const queryClient = useQueryClient();
  const [classKey, setClassKey] = useState('');
  const [draft, setDraft] = useState<Draft>({});
  const [dirty, setDirty] = useState(false);
  const [importReport, setImportReport] = useState<ImportReport | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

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
    setDraft(Object.fromEntries(sheet.rows.map(r => [r.studentId, Object.fromEntries(ENTRY_FIELDS.map(f => [f, toStr(r[f])])) as Record<EntryField, string>])));
    setDirty(false);
  }, [sheet]);

  const edit = (id: string, f: EntryField, v: string) => { setDraft(d => ({ ...d, [id]: { ...(d[id] || blankRow()), [f]: v } })); setDirty(true); };
  const invalid = (v: string, f: EntryField) => v.trim() !== '' && (!Number.isFinite(Number(v)) || Number(v) < 0 || Number(v) > ENTRY_LIMITS[f]);
  const anyInvalid = Object.values(draft).some(r => ENTRY_FIELDS.some(f => invalid(r?.[f] || '', f)));
  const calc = (r: MarksRow) => computeInternal(toEntry(draft[r.studentId] || blankRow()), { held: r.held, present: r.present });

  const save = useMutation({
    mutationFn: () => saveMarksheetAction(auth, { courseId: cls!.courseId, courseCode: cls!.courseCode, courseName: cls!.courseName, academicYear: cls!.academicYear, section: cls!.section },
      Object.entries(draft).map(([studentId, r]) => ({ studentId, ...toEntry(r) }))),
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
    downloadCsv(`marks_${cls.courseCode}_year${cls.academicYear}_${cls.section}.csv`, [
      ['Roll Number', 'Name', 'Mid 1 (20)', 'Mid 2 (20)', 'Mid (20)', 'Assignment 1 (10)', 'Assignment 2 (10)', 'Assignment (10)', 'Pedagogy (5)', 'Attendance %', 'Attendance (5)', 'Total (40)'],
      ...sheet.rows.map(r => {
        const c = calc(r);
        return [r.rollNumber, r.name, toStr(c.mid1), toStr(c.mid2), toStr(c.mid), toStr(c.assignment1), toStr(c.assignment2), toStr(c.assignment), toStr(c.pedagogy), toStr(c.attendancePercent), toStr(c.attendance), toStr(c.total)];
      }),
    ]);
  };

  /** Template = this class's students (and any marks already entered), ready to fill in Excel. */
  const downloadTemplate = () => {
    if (!sheet || !cls) return;
    downloadCsv(`marks_template_${cls.courseCode}_year${cls.academicYear}_${cls.section}.csv`, [
      TEMPLATE_HEADERS,
      ...sheet.rows.map(r => { const d = draft[r.studentId] || blankRow(); return [r.rollNumber, r.name, ...ENTRY_FIELDS.map(f => d[f])]; }),
    ]);
  };

  /** Reads a filled template (CSV or Excel) into the table. Nothing is saved until Save Marks is clicked. */
  const importFile = async (file: File) => {
    if (!sheet) return;
    try {
      const wb = XLSX.read(await file.arrayBuffer(), { type: 'array', raw: false });
      const ws = wb.Sheets[wb.SheetNames[0]];
      const table = ws ? XLSX.utils.sheet_to_json<(string | number)[]>(ws, { header: 1, defval: '', raw: false, blankrows: false }) : [];
      const headerIdx = table.findIndex(r => r.some(c => ROLL_HEADERS.includes(normHeader(String(c)))));
      if (headerIdx < 0) { toast.error('Could not find a "Roll Number" column. Use the downloaded template.'); return; }
      const headers = table[headerIdx].map(c => normHeader(String(c)));
      const rollCol = headers.findIndex(h => ROLL_HEADERS.includes(h));
      const nameCol = headers.findIndex(h => h === 'name' || h === 'studentname');
      const cols = headers.map(h => HEADER_FIELD[h] ?? null);
      if (!cols.some(Boolean)) { toast.error('No mark columns found. Expected Mid 1, Mid 2, Assignment 1, Assignment 2 and Pedagogy.'); return; }

      const byRoll = new Map(sheet.rows.filter(r => r.rollNumber).map(r => [norm(r.rollNumber), r]));
      const byName = new Map<string, MarksRow | null>();
      sheet.rows.forEach(r => { const k = norm(r.name); byName.set(k, byName.has(k) ? null : r); }); // null = name not unique

      const next: Draft = { ...draft };
      const report: ImportReport = { file: file.name, students: 0, cells: 0, unmatched: [], problems: [] };
      for (const line of table.slice(headerIdx + 1)) {
        const roll = norm(line[rollCol]);
        const name = nameCol >= 0 ? norm(line[nameCol]) : '';
        if (!roll && !name) continue;
        const student = (roll && byRoll.get(roll)) || (name && byName.get(name)) || null;
        const label = String(line[rollCol] || line[nameCol] || '').trim();
        if (!student) { report.unmatched.push(label); continue; }
        const row = { ...(next[student.studentId] || blankRow()) };
        let changed = 0;
        cols.forEach((f, i) => {
          if (!f) return;
          const raw = String(line[i] ?? '').trim();
          if (raw === '') return; // a blank cell keeps what is already there
          const val = Number(raw);
          if (!Number.isFinite(val) || val < 0 || val > ENTRY_LIMITS[f]) { report.problems.push(`${label}: ${ENTRY_LABELS[f]} "${raw}" is not between 0 and ${ENTRY_LIMITS[f]}`); return; }
          if (row[f] !== String(val)) { row[f] = String(val); changed++; }
        });
        if (changed) { next[student.studentId] = row; report.students++; report.cells += changed; }
      }
      setDraft(next);
      if (report.cells) setDirty(true);
      setImportReport(report);
      if (report.cells) toast.success(`Imported ${report.cells} mark${report.cells === 1 ? '' : 's'} for ${report.students} student${report.students === 1 ? '' : 's'}. Check them, then click Save Marks.`);
      else toast.warning('Nothing new to import from this file.');
    } catch {
      toast.error('Could not read this file. Upload the template as .csv or .xlsx.');
    }
  };

  const calcCell = (v: number | null, max: number, strong = false) => (
    <TableCell className={`text-center font-mono text-xs ${strong ? 'font-semibold text-sm text-foreground' : 'text-foreground'} bg-muted/20`}>
      {v === null ? <span className="text-muted-foreground/50">—</span> : <>{v}<span className="text-muted-foreground/60">/{max}</span></>}
    </TableCell>
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-foreground">Internal Marks</h2>
          <p className="text-xs text-muted-foreground mt-0.5">Mid (20) + Assignment (10) + Pedagogy (5) + Attendance (5) = 40 for each class you teach</p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" className="h-9 gap-1.5" onClick={downloadTemplate} disabled={!sheet?.rows.length} title="A sheet with this class's students, to fill in Excel">
            <Download className="w-4 h-4 text-muted-foreground" /> Download Template
          </Button>
          <Button variant="outline" size="sm" className="h-9 gap-1.5" onClick={() => fileRef.current?.click()} disabled={!sheet?.rows.length} title="Read marks from a filled template (.csv or .xlsx)">
            <Upload className="w-4 h-4 text-muted-foreground" /> Import
          </Button>
          <input
            ref={fileRef} type="file" accept=".csv,.xlsx,.xls" className="hidden"
            onChange={(e) => { const f = e.target.files?.[0]; if (f) importFile(f); e.target.value = ''; }}
          />
          <Button variant="outline" size="sm" className="h-9 gap-1.5" onClick={exportCsv} disabled={!sheet?.rows.length}>
            <FileSpreadsheet className="w-4 h-4 text-muted-foreground" /> Export CSV
          </Button>
          <Button size="sm" className="h-9 gap-1.5" disabled={!cls || !dirty || anyInvalid || save.isPending} onClick={() => save.mutate()}>
            <Save className="w-4 h-4" /> {save.isPending ? 'Saving…' : 'Save Marks'}
          </Button>
        </div>
      </div>

      {importReport && (
        <div className="rounded-2xl border border-border/70 bg-card px-4 py-3 text-xs space-y-1.5">
          <div className="flex items-start justify-between gap-2">
            <p className="font-semibold text-foreground">
              Imported from {importReport.file}: {importReport.cells} mark{importReport.cells === 1 ? '' : 's'} for {importReport.students} student{importReport.students === 1 ? '' : 's'}.
              {importReport.cells > 0 && <span className="font-normal text-muted-foreground"> Not saved yet: check the table, then click Save Marks.</span>}
            </p>
            <button type="button" onClick={() => setImportReport(null)} className="text-muted-foreground hover:text-foreground" aria-label="Close import summary"><X className="w-4 h-4" /></button>
          </div>
          {importReport.unmatched.length > 0 && (
            <p className="text-amber-700 dark:text-amber-400">Not in this class, skipped ({importReport.unmatched.length}): {importReport.unmatched.slice(0, 10).join(', ')}{importReport.unmatched.length > 10 ? '…' : ''}</p>
          )}
          {importReport.problems.length > 0 && (
            <div className="text-destructive">
              <p>Marks out of range, skipped ({importReport.problems.length}):</p>
              <ul className="list-disc pl-5">{importReport.problems.slice(0, 10).map(p => <li key={p}>{p}</li>)}</ul>
              {importReport.problems.length > 10 && <p>…and {importReport.problems.length - 10} more</p>}
            </div>
          )}
        </div>
      )}

      {sheet?.tableMissing && (
        <p className="flex items-start gap-2 rounded-2xl bg-amber-500/10 px-4 py-3 text-xs text-amber-800 dark:text-amber-300">
          <AlertTriangle className="w-4 h-4 shrink-0" /> The marks table needs updating. Run update_internal_marks_scheme.sql in the Supabase SQL editor before saving.
        </p>
      )}

      <Card className="border border-border/70 shadow-xs">
        <CardContent className="p-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4 text-xs">
          <div className="flex gap-2"><Calculator className="w-4 h-4 text-primary shrink-0" /><div><p className="font-semibold text-foreground">Mid (20)</p><p className="text-muted-foreground">{MID_RULE}</p></div></div>
          <div><p className="font-semibold text-foreground">Assignment (10)</p><p className="text-muted-foreground">Average of Assignment 1 and 2, rounded up</p></div>
          <div><p className="font-semibold text-foreground">Pedagogy (5)</p><p className="text-muted-foreground">Entered by you</p></div>
          <div>
            <p className="font-semibold text-foreground">Attendance (5)</p>
            <p className="text-muted-foreground">{ATTENDANCE_BANDS.map(b => `${b.label} → ${b.marks}`).join(' · ')} · below 66% → 0</p>
          </div>
        </CardContent>
      </Card>

      <Card className="border border-border/70 shadow-xs overflow-hidden">
        <CardHeader className="bg-muted/30 border-b border-border/70 py-4 px-6">
          <div className="flex flex-col sm:flex-row gap-4 justify-between items-start sm:items-center">
            <div className="space-y-0.5">
              <CardTitle className="text-sm font-semibold flex items-center gap-2 text-foreground"><Award className="w-4 h-4 text-primary" /> Select Class</CardTitle>
              <CardDescription className="text-xs">Enter Mid 1, Mid 2, Assignment 1, Assignment 2 and Pedagogy; the rest is calculated</CardDescription>
            </div>
            <Select value={classKey} onValueChange={(v) => {
              if (dirty && !window.confirm('You have unsaved marks. Switch class and discard them?')) return;
              setClassKey(v);
              setImportReport(null);
            }}>
              <SelectTrigger className="w-full sm:w-[320px] h-10 rounded-xl"><SelectValue placeholder={classes.length ? 'Select class…' : 'No classes on your timetable'} /></SelectTrigger>
              <SelectContent className="rounded-xl">
                {classes.map(c => (
                  <SelectItem key={c.key} value={c.key}>{c.courseCode} – {c.courseName} • {YEAR_LABELS[c.academicYear]} Sec {c.section}</SelectItem>
                ))}
              </SelectContent>
            </Select>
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
                    <TableHead className="w-[110px]">Roll No.</TableHead>
                    <TableHead className="min-w-[150px]">Student Name</TableHead>
                    {ENTRY_FIELDS.slice(0, 2).map(f => <TableHead key={f} className="w-[90px]">{SHORT[f]} ({ENTRY_LIMITS[f]})</TableHead>)}
                    <TableHead className="w-[80px] text-center bg-muted/60">Mid ({MAX.mid})</TableHead>
                    {ENTRY_FIELDS.slice(2, 4).map(f => <TableHead key={f} className="w-[90px]">{SHORT[f]} ({ENTRY_LIMITS[f]})</TableHead>)}
                    <TableHead className="w-[80px] text-center bg-muted/60">Assign. ({MAX.assignment})</TableHead>
                    <TableHead className="w-[90px]">{SHORT.pedagogy} ({ENTRY_LIMITS.pedagogy})</TableHead>
                    <TableHead className="w-[100px] text-center bg-muted/60">Attendance ({MAX.attendance})</TableHead>
                    <TableHead className="w-[80px] text-center bg-muted/60">Total ({MAX.total})</TableHead>
                    <TableHead className="w-[100px] text-right">Status</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {sheet?.rows.map((r: MarksRow) => {
                    const d = draft[r.studentId] || blankRow();
                    const c = calc(r);
                    const input = (f: EntryField) => (
                      <TableCell key={f}>
                        <Input
                          type="number" min={0} max={ENTRY_LIMITS[f]} step="0.5" value={d[f]}
                          onChange={(e) => edit(r.studentId, f, e.target.value)}
                          placeholder="—" aria-label={`${ENTRY_LABELS[f]} for ${r.name}`}
                          className={`w-16 h-8 text-xs rounded-lg ${invalid(d[f], f) ? 'ring-2 ring-destructive' : ''}`}
                        />
                      </TableCell>
                    );
                    return (
                      <TableRow key={r.studentId} className="hover:bg-muted/20">
                        <TableCell className="font-mono text-xs">{r.rollNumber || '—'}</TableCell>
                        <TableCell className="font-medium text-sm text-foreground">{r.name}</TableCell>
                        {input('mid1')}{input('mid2')}
                        {calcCell(c.mid, MAX.mid)}
                        {input('assignment1')}{input('assignment2')}
                        {calcCell(c.assignment, MAX.assignment)}
                        {input('pedagogy')}
                        <TableCell className="text-center font-mono text-xs bg-muted/20" title={r.held ? `${r.present} of ${r.held} classes attended` : 'No classes held yet'}>
                          {c.attendance === null ? <span className="text-muted-foreground/50">—</span> : <>{c.attendance}<span className="text-muted-foreground/60">/{MAX.attendance}</span></>}
                          <div className="text-[10px] text-muted-foreground">{c.attendancePercent === null ? 'no classes' : `${c.attendancePercent}%`}</div>
                        </TableCell>
                        {calcCell(c.total, MAX.total, true)}
                        <TableCell className="text-right">
                          {r.updatedAt ? <Badge variant="success" className="text-[10px]"><CheckCircle2 className="w-3 h-3 mr-1" /> Saved</Badge>
                            : <Badge variant="outline" className="text-[10px]">Not entered</Badge>}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                  {!sheet?.rows.length && (
                    <TableRow>
                      <TableCell colSpan={12} className="text-center py-10 text-xs text-muted-foreground">No students found in this year and section.</TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>
      {anyInvalid && <p className="text-xs text-destructive">Some marks are outside the allowed range: Mid 1 and Mid 2 0–20, Assignment 1 and 2 0–10, Pedagogy 0–5.</p>}
    </div>
  );
}
