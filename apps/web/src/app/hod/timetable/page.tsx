'use client';

import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  getClassTimetableAction,
  updateTimetableSlotAction,
  createTimetableSlotAction,
  deleteTimetableSlotAction,
  replaceClassTimetableAction,
  getPeriodTimesAction,
  savePeriodTimesAction,
} from '@/lib/timetable-actions';
import { isTeaching, normalizeTime, type PeriodTime } from '@/lib/timetable-row';
import { useServerAuth } from '@/lib/use-server-auth';
import type { TimetableSlot, DayOfWeek, CourseAllocation } from '@eduverse/types';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import {
  Calendar, Clock, Plus, Pencil, Trash2, Save, X,
  GraduationCap, BookOpen, MapPin, UserCircle, Settings2,
  ChevronDown, AlertCircle, CheckCircle2, Coffee,
  Download, Upload, FileSpreadsheet, FileDown, AlertTriangle, Check
} from 'lucide-react';
import { useState, useMemo, useCallback, useRef } from 'react';
import * as XLSX from 'xlsx';
import { toast } from 'sonner';
import { useAuth } from '@/lib/auth-context';
import { getHodCoursesAction, getCourseAllocationsAction } from '../courses/actions';
import { getFacultyAction } from '../faculty/actions';
import { findFacultyByIdAction } from './actions';
import { getDepartmentSectionsAction } from '@/lib/resource-audience-actions';

// ============================================================
// Configuration: Year Definitions with Configurable Time Slots
// ============================================================

interface YearConfig {
  yearNumber: number;
  semesters: number[];
  label: string;
  batch: string;
  sections: string[];
  timeSlots: { period: number; startTime: string; endTime: string; isBreak?: boolean }[];
}

// 2nd, 3rd and 4th year follow the same bell schedule; 1st year has its own
const SENIOR_TIMES: YearConfig['timeSlots'] = [
  { period: 1, startTime: '10:00', endTime: '10:50' },
  { period: 2, startTime: '10:50', endTime: '11:40' },
  { period: 3, startTime: '11:50', endTime: '12:40' },
  { period: 4, startTime: '12:40', endTime: '13:30', isBreak: true },
  { period: 5, startTime: '14:30', endTime: '15:20' },
  { period: 6, startTime: '15:20', endTime: '16:10' },
];
/** Years that share one set of timings. */
const SHARED_TIMING_YEARS = [2, 3, 4];

const YEAR_CONFIGS: YearConfig[] = [
  {
    yearNumber: 1,
    semesters: [1, 2],
    label: '1st Year',
    batch: '2024',
    sections: ['A', 'B', 'C'],
    timeSlots: [
      { period: 1, startTime: '09:00', endTime: '09:50' },
      { period: 2, startTime: '09:50', endTime: '10:40' },
      { period: 3, startTime: '10:50', endTime: '11:40' },
      { period: 4, startTime: '11:40', endTime: '12:30', isBreak: true },
      { period: 5, startTime: '13:30', endTime: '14:20' },
      { period: 6, startTime: '14:20', endTime: '15:10' },
      { period: 7, startTime: '15:20', endTime: '16:10' },
    ],
  },
  {
    yearNumber: 2,
    semesters: [3, 4],
    label: '2nd Year',
    batch: '2023',
    sections: ['A', 'B'],
    timeSlots: SENIOR_TIMES,
  },
  {
    yearNumber: 3,
    semesters: [5, 6],
    label: '3rd Year',
    batch: '2022',
    sections: ['A', 'B', 'C'],
    timeSlots: SENIOR_TIMES,
  },
  {
    yearNumber: 4,
    semesters: [7, 8],
    label: '4th Year',
    batch: '2021',
    sections: ['A', 'B'],
    timeSlots: SENIOR_TIMES,
  },
];

const DAYS: DayOfWeek[] = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const DAY_LABELS: Record<string, string> = {
  monday: 'MON', tuesday: 'TUE', wednesday: 'WED',
  thursday: 'THU', friday: 'FRI', saturday: 'SAT',
};

const SLOT_TYPES = ['lecture', 'lab', 'tutorial', 'break', 'free'] as const;

const SLOT_COLORS: Record<string, { bg: string; border: string; text: string; badge: string }> = {
  lecture: { bg: 'bg-blue-500/8 dark:bg-blue-500/15', border: 'border-blue-500/25', text: 'text-blue-700 dark:text-blue-300', badge: 'bg-blue-500/15 text-blue-700 dark:text-blue-300' },
  lab: { bg: 'bg-violet-500/8 dark:bg-violet-500/15', border: 'border-violet-500/25', text: 'text-violet-700 dark:text-violet-300', badge: 'bg-violet-500/15 text-violet-700 dark:text-violet-300' },
  tutorial: { bg: 'bg-emerald-500/8 dark:bg-emerald-500/15', border: 'border-emerald-500/25', text: 'text-emerald-700 dark:text-emerald-300', badge: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300' },
  break: { bg: 'bg-amber-500/8 dark:bg-amber-500/15', border: 'border-amber-500/25', text: 'text-amber-700 dark:text-amber-300', badge: 'bg-amber-500/15 text-amber-700 dark:text-amber-300' },
  free: { bg: 'bg-muted/30', border: 'border-border/40', text: 'text-muted-foreground', badge: 'bg-muted text-muted-foreground' },
};

// ============================================================
// Slot Edit/Add Dialog
// ============================================================

interface SlotDialogProps {
  open: boolean;
  onClose: () => void;
  slot?: TimetableSlot | null;
  day: DayOfWeek;
  period: number;
  timeSlot: { startTime: string; endTime: string };
  batch: string;
  section: string;
  yearLabel: string;
  courses: { id: string; name: string; code: string; semester?: number }[];
  allocations: CourseAllocation[];
  allFaculty: { id: string; name: string }[];
  /** Resolves true when saved; the dialog stays open on failure so nothing typed is lost. */
  onSave: (data: Partial<TimetableSlot>) => Promise<boolean>;
  onDelete?: () => Promise<boolean>;
  isEditing: boolean;
}

function SlotDialog({
  open,
  onClose,
  slot,
  day,
  period,
  timeSlot,
  batch,
  section,
  yearLabel,
  courses,
  allocations,
  allFaculty,
  onSave,
  onDelete,
  isEditing,
}: SlotDialogProps) {
  const { auth } = useServerAuth();
  const [formData, setFormData] = useState({
    courseId: slot?.courseId || '',
    facultyId: slot?.facultyId || '',
    room: slot?.room || '',
    type: (slot?.type || 'lecture') as string,
    startTime: slot?.startTime || timeSlot.startTime,
    endTime: slot?.endTime || timeSlot.endTime,
  });

  // Faculty source: own department (dropdown) or another department (lookup by faculty ID)
  const slotFacultyIsExternal = !!slot?.facultyId && !allFaculty.some(f => f.id === slot.facultyId);
  const [facultySource, setFacultySource] = useState<'dept' | 'other'>(slotFacultyIsExternal ? 'other' : 'dept');
  const [externalFaculty, setExternalFaculty] = useState<{ id: string; name: string; departmentName?: string } | null>(
    slotFacultyIsExternal ? { id: slot!.facultyId!, name: slot!.facultyName || slot!.facultyId! } : null
  );
  const [facultyIdQuery, setFacultyIdQuery] = useState(slotFacultyIsExternal ? slot!.facultyId! : '');
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [isLookingUp, setIsLookingUp] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState<'save' | 'delete' | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  // Faculty allocated to the selected course (used to highlight / auto-select)
  const allocatedFacultyIds = useMemo(() => {
    if (!formData.courseId) return new Set<string>();
    return new Set(allocations.filter(a => a.courseId === formData.courseId).map(a => a.facultyId));
  }, [formData.courseId, allocations]);

  // Own-department faculty only, with the course's allocated faculty listed first
  const deptFacultyOptions = useMemo(
    () => [...allFaculty].sort((a, b) =>
      Number(allocatedFacultyIds.has(b.id)) - Number(allocatedFacultyIds.has(a.id)) || a.name.localeCompare(b.name)
    ),
    [allFaculty, allocatedFacultyIds]
  );

  const selectedCourse = courses.find(c => c.id === formData.courseId);
  const selectedFaculty = facultySource === 'dept'
    ? allFaculty.find(f => f.id === formData.facultyId)
    : externalFaculty ?? undefined;

  // When course changes, automatically select the course's allocated faculty
  const handleCourseChange = (newCourseId: string) => {
    const courseAllocs = allocations.filter(a => a.courseId === newCourseId);
    const matched = courseAllocs.find(a => a.section === section) || courseAllocs[0];

    if (matched?.facultyId && allFaculty.some(f => f.id === matched.facultyId)) {
      setFacultySource('dept');
      setFormData(p => ({ ...p, courseId: newCourseId, facultyId: matched.facultyId }));
    } else if (matched?.facultyId) {
      // Allocated faculty belongs to another department
      setFacultySource('other');
      setExternalFaculty({ id: matched.facultyId, name: matched.facultyName });
      setFacultyIdQuery(matched.facultyId);
      setLookupError(null);
      setFormData(p => ({ ...p, courseId: newCourseId, facultyId: matched.facultyId }));
    } else {
      setFormData(p => ({ ...p, courseId: newCourseId }));
    }
  };

  const handleFacultySourceChange = (src: 'dept' | 'other') => {
    setFacultySource(src);
    setLookupError(null);
    setFormData(p => ({
      ...p,
      facultyId: src === 'other'
        ? (externalFaculty?.id || '')
        : (allFaculty.some(f => f.id === p.facultyId) ? p.facultyId : ''),
    }));
  };

  const handleFacultyLookup = async () => {
    setIsLookingUp(true);
    setLookupError(null);
    try {
      const res = await findFacultyByIdAction(auth, facultyIdQuery);
      if (res.success) {
        setExternalFaculty({ id: res.faculty.id, name: res.faculty.name, departmentName: res.faculty.departmentName });
        setFormData(p => ({ ...p, facultyId: res.faculty.id }));
      } else {
        setExternalFaculty(null);
        setFormData(p => ({ ...p, facultyId: '' }));
        setLookupError(res.error);
      }
    } catch {
      setLookupError('Lookup failed. Please try again.');
    } finally {
      setIsLookingUp(false);
    }
  };

  const handleSave = async () => {
    const start = normalizeTime(formData.startTime), end = normalizeTime(formData.endTime);
    const teaching = isTeaching(formData.type);
    const problem =
      !start || !end ? 'Enter a start and end time.'
      : end <= start ? 'End time must be after start time.'
      : teaching && !formData.courseId ? (courses.length ? 'Choose a course.' : `No ${yearLabel} courses yet. Add them in HOD → Courses first.`)
      : teaching && !formData.facultyId ? (facultySource === 'other' ? 'Find the faculty member by ID first.' : 'Choose a faculty member.')
      : null;
    if (problem) { setFormError(problem); return; }
    setFormError(null);

    const data: Partial<TimetableSlot> = {
      day,
      period,
      startTime: formData.startTime,
      endTime: formData.endTime,
      type: formData.type as TimetableSlot['type'],
      batch,
      section,
    };

    if (formData.type !== 'break' && formData.type !== 'free') {
      data.courseId = formData.courseId;
      data.courseName = selectedCourse?.name;
      data.courseCode = selectedCourse?.code;
      data.facultyId = formData.facultyId;
      data.facultyName = selectedFaculty?.name;
      data.room = formData.room;
    } else {
      data.courseId = undefined;
      data.courseName = undefined;
      data.courseCode = undefined;
      data.facultyId = undefined;
      data.facultyName = undefined;
      data.room = undefined;
    }
    data.startTime = start;
    data.endTime = end;

    setBusy('save');
    const ok = await onSave(data);
    setBusy(null);
    if (ok) onClose();
  };

  const handleDelete = async () => {
    if (!onDelete) return;
    if (!confirmDelete) { setConfirmDelete(true); return; }
    setBusy('delete');
    const ok = await onDelete();
    setBusy(null);
    if (ok) onClose();
  };

  const dayLabel = day.charAt(0).toUpperCase() + day.slice(1);

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o && !busy) onClose(); }}>
      <DialogContent className="max-w-md max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            {isEditing ? <Pencil className="w-4 h-4 text-primary" /> : <Plus className="w-4 h-4 text-primary" />}
            {isEditing ? 'Edit Timetable Slot' : 'Add Timetable Slot'}
          </DialogTitle>
          <DialogDescription>
            {yearLabel} • Section {section} • {dayLabel} • Period {period} ({timeSlot.startTime} – {timeSlot.endTime})
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          {/* Slot Type */}
          <div className="space-y-1.5">
            <Label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Slot Type</Label>
            <Select value={formData.type} onValueChange={(v) => { setFormError(null); setFormData(p => ({ ...p, type: v })); }}>
              <SelectTrigger className="h-9 text-xs rounded-xl">
                <SelectValue />
              </SelectTrigger>
              <SelectContent className="rounded-xl text-xs">
                {SLOT_TYPES.map(t => (
                  <SelectItem key={t} value={t} className="capitalize">{t}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {formData.type !== 'break' && formData.type !== 'free' && (
            <>
              {/* Course - Filtered strictly to that respective year */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <Label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Course</Label>
                  <span className="text-[10px] text-primary font-medium">{yearLabel} Courses Only ({courses.length})</span>
                </div>
                <Select value={formData.courseId} onValueChange={handleCourseChange}>
                  <SelectTrigger className="h-9 text-xs rounded-xl">
                    <SelectValue placeholder={`Select ${yearLabel} course`} />
                  </SelectTrigger>
                  <SelectContent className="rounded-xl text-xs">
                    {!courses.length && (
                      <div className="px-3 py-2 text-[11px] text-muted-foreground">No {yearLabel} courses. Add them in HOD → Courses.</div>
                    )}
                    {courses.map(c => (
                      <SelectItem key={c.id} value={c.id}>
                        <span className="font-semibold text-foreground">{c.code}</span> — {c.name} {c.semester ? `(Sem ${c.semester})` : ''}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              {/* Faculty - own department, or another department by faculty ID */}
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Faculty</Label>
                <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-muted/50">
                  {([['dept', 'My Department'], ['other', 'Other Department']] as const).map(([val, label]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => handleFacultySourceChange(val)}
                      className={`h-7 rounded-lg text-[11px] font-medium transition-colors ${
                        facultySource === val ? 'bg-background shadow-xs text-foreground' : 'text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                {facultySource === 'dept' ? (
                  <>
                    <Select
                      value={formData.facultyId}
                      onValueChange={(v) => setFormData(p => ({ ...p, facultyId: v }))}
                    >
                      <SelectTrigger className="h-9 text-xs rounded-xl">
                        <SelectValue placeholder={allFaculty.length ? 'Select department faculty' : 'No faculty in your department'} />
                      </SelectTrigger>
                      <SelectContent className="rounded-xl text-xs">
                        {deptFacultyOptions.map(f => (
                          <SelectItem key={f.id} value={f.id}>
                            {f.name}
                            {allocatedFacultyIds.has(f.id) && (
                              <span className="ml-1.5 text-[10px] text-emerald-600 dark:text-emerald-400">• Course faculty</span>
                            )}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <p className="text-[10px] text-muted-foreground">Showing faculty from your department only ({allFaculty.length}).</p>
                  </>
                ) : (
                  <>
                    <div className="flex gap-2">
                      <Input
                        value={facultyIdQuery}
                        onChange={(e) => { setFacultyIdQuery(e.target.value); setLookupError(null); }}
                        onKeyDown={(e) => { if (e.key === 'Enter' && facultyIdQuery.trim()) { e.preventDefault(); handleFacultyLookup(); } }}
                        placeholder="Enter Faculty ID"
                        className="h-9 text-xs rounded-xl font-mono"
                      />
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-9 rounded-xl text-xs"
                        onClick={handleFacultyLookup}
                        disabled={isLookingUp || !facultyIdQuery.trim()}
                      >
                        {isLookingUp ? '...' : 'Find'}
                      </Button>
                    </div>
                    {lookupError && (
                      <p className="text-[10px] text-destructive flex items-center gap-1">
                        <AlertCircle className="w-3 h-3" /> {lookupError}
                      </p>
                    )}
                    {externalFaculty && !lookupError && (
                      <div className="flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/5 px-3 py-2">
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                        <div className="min-w-0">
                          <p className="text-xs font-medium truncate">{externalFaculty.name}</p>
                          <p className="text-[10px] text-muted-foreground truncate">
                            {externalFaculty.departmentName ? `${externalFaculty.departmentName} • ` : ''}ID: {externalFaculty.id}
                          </p>
                        </div>
                      </div>
                    )}
                  </>
                )}
              </div>

              {/* Room */}
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Room / Hall</Label>
                <Input
                  value={formData.room}
                  onChange={(e) => setFormData(p => ({ ...p, room: e.target.value }))}
                  placeholder="e.g. CS-101 or Lab-1"
                  className="h-9 text-xs rounded-xl"
                />
              </div>
            </>
          )}

          {/* Custom Time Override */}
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Start Time</Label>
              <Input
                type="time"
                value={formData.startTime}
                onChange={(e) => setFormData(p => ({ ...p, startTime: e.target.value }))}
                className="h-9 text-xs rounded-xl font-mono"
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">End Time</Label>
              <Input
                type="time"
                value={formData.endTime}
                onChange={(e) => setFormData(p => ({ ...p, endTime: e.target.value }))}
                className="h-9 text-xs rounded-xl font-mono"
              />
            </div>
          </div>
        </div>

        {formError && (
          <p className="flex items-start gap-1.5 rounded-xl bg-destructive/10 px-3 py-2 text-xs text-destructive">
            <AlertCircle className="w-3.5 h-3.5 mt-px shrink-0" /> {formError}
          </p>
        )}

        <DialogFooter className="gap-2">
          {isEditing && onDelete && (
            <Button variant="destructive" size="sm" onClick={handleDelete} disabled={!!busy} className="mr-auto text-xs rounded-xl gap-1.5">
              <Trash2 className="w-3.5 h-3.5" />
              {busy === 'delete' ? 'Deleting…' : confirmDelete ? 'Click again to delete' : 'Delete'}
            </Button>
          )}
          <Button variant="outline" size="sm" onClick={onClose} disabled={!!busy} className="text-xs rounded-xl">
            Cancel
          </Button>
          <Button size="sm" onClick={handleSave} disabled={!!busy} className="text-xs rounded-xl gap-1.5">
            <Save className="w-3.5 h-3.5" />
            {busy === 'save' ? 'Saving…' : isEditing ? 'Update' : 'Add Slot'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ============================================================
// Time Configuration Dialog
// ============================================================

interface TimeConfigDialogProps {
  open: boolean;
  onClose: () => void;
  yearConfig: YearConfig;
  /** Resolves to an error message, or null when saved. */
  onSave: (slots: YearConfig['timeSlots'], applyToSharedYears: boolean) => Promise<string | null>;
}

const addMinutes = (hhmm: string, add: number) => {
  const [h, m] = (normalizeTime(hhmm) || '09:00').split(':').map(Number);
  const t = Math.min(h * 60 + m + add, 23 * 60 + 59);
  return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
};

function TimeConfigDialog({ open, onClose, yearConfig, onSave }: TimeConfigDialogProps) {
  // Edit copies so Cancel leaves the saved timings untouched
  const [slots, setSlots] = useState(() => yearConfig.timeSlots.map(s => ({ ...s })));
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const shared = SHARED_TIMING_YEARS.includes(yearConfig.yearNumber);
  const [applyToShared, setApplyToShared] = useState(shared);

  const addSlot = () => {
    const lastSlot = slots[slots.length - 1];
    const newPeriod = slots.reduce((m, s) => Math.max(m, s.period), 0) + 1;
    const start = lastSlot?.endTime || '09:00';
    setSlots([...slots, { period: newPeriod, startTime: start, endTime: addMinutes(start, 50) }]);
  };

  const removeSlot = (index: number) => {
    setSlots(slots.filter((_, i) => i !== index));
  };

  const updateSlot = (index: number, field: 'startTime' | 'endTime' | 'isBreak', value: string | boolean) => {
    setError(null);
    setSlots(slots.map((s, i) => (i === index ? { ...s, [field]: value } : s)));
  };

  const save = async () => {
    setSaving(true);
    const err = await onSave(slots, shared && applyToShared);
    setSaving(false);
    if (err) setError(err); else onClose();
  };

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o && !saving) onClose(); }}>
      <DialogContent className="max-w-lg max-h-[80vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Settings2 className="w-4 h-4 text-primary" />
            Configure Time Slots — {yearConfig.label}
          </DialogTitle>
          <DialogDescription>
            Manage period timings for {yearConfig.label} (all sections). Classes on a period&apos;s old time move to the new time, so attendance opens at the right time.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          {slots.map((slot, i) => (
            <div key={i} className="flex items-center gap-2 p-3 rounded-xl border border-border/70 bg-muted/20">
              <span className="text-xs font-bold text-muted-foreground w-6 text-center font-mono">{slot.period}</span>
              <Input
                type="time"
                value={slot.startTime}
                onChange={(e) => updateSlot(i, 'startTime', e.target.value)}
                className="h-8 text-xs rounded-lg font-mono flex-1"
              />
              <span className="text-xs text-muted-foreground">to</span>
              <Input
                type="time"
                value={slot.endTime}
                onChange={(e) => updateSlot(i, 'endTime', e.target.value)}
                className="h-8 text-xs rounded-lg font-mono flex-1"
              />
              <label className="flex items-center gap-1 text-xs text-muted-foreground cursor-pointer">
                <input
                  type="checkbox"
                  checked={slot.isBreak || false}
                  onChange={(e) => updateSlot(i, 'isBreak', e.target.checked)}
                  className="rounded"
                />
                Break
              </label>
              <Button variant="ghost" size="sm" onClick={() => removeSlot(i)} className="h-7 w-7 p-0 text-muted-foreground hover:text-destructive">
                <X className="w-3.5 h-3.5" />
              </Button>
            </div>
          ))}
        </div>

        <Button variant="outline" size="sm" onClick={addSlot} className="w-full text-xs rounded-xl gap-1.5 border-dashed">
          <Plus className="w-3.5 h-3.5" />
          Add Period
        </Button>

        {shared && (
          <label className="flex items-center gap-2 rounded-xl bg-muted/40 px-3 py-2.5 text-xs cursor-pointer">
            <input type="checkbox" checked={applyToShared} onChange={(e) => setApplyToShared(e.target.checked)} className="rounded" />
            Use the same timings for 2nd, 3rd &amp; 4th Year
          </label>
        )}

        {error && (
          <p className="flex items-start gap-1.5 rounded-xl bg-destructive/10 px-3 py-2 text-xs text-destructive">
            <AlertCircle className="w-3.5 h-3.5 mt-px shrink-0" /> {error}
          </p>
        )}

        <DialogFooter>
          <Button variant="outline" size="sm" onClick={onClose} disabled={saving} className="text-xs rounded-xl">Cancel</Button>
          <Button size="sm" onClick={save} disabled={saving || !slots.length} className="text-xs rounded-xl gap-1.5">
            <Save className="w-3.5 h-3.5" /> {saving ? 'Saving…' : 'Save Configuration'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ============================================================
// Excel Helpers & Upload Dialog
// ============================================================

function parseDay(val: any): DayOfWeek | null {
  if (!val) return null;
  const s = String(val).trim().toLowerCase();
  if (s.startsWith('mon')) return 'monday';
  if (s.startsWith('tue')) return 'tuesday';
  if (s.startsWith('wed')) return 'wednesday';
  if (s.startsWith('thu')) return 'thursday';
  if (s.startsWith('fri')) return 'friday';
  if (s.startsWith('sat')) return 'saturday';
  return null;
}

function downloadSampleTemplate(
  yearConfig: YearConfig,
  section: string,
  courses: { id: string; name: string; code: string; semester?: number }[],
  allocations: CourseAllocation[],
  faculty: { id: string; name: string }[]
) {
  const getFacultyForCourse = (courseId: string) => {
    const alloc = allocations.find(a => a.courseId === courseId && a.section === section)
      || allocations.find(a => a.courseId === courseId);
    return alloc?.facultyName || faculty[0]?.name || 'Prof. Sunita Verma';
  };

  const c1 = courses[0] || { code: 'CS101', name: 'Course 1', id: '' };
  const c2 = courses[1] || { code: 'CS102', name: 'Course 2', id: '' };
  const c3 = courses[2] || { code: 'CS103', name: 'Course 3', id: '' };
  const c4 = courses[3] || { code: 'CS104', name: 'Course 4', id: '' };
  const c5 = courses[4] || { code: 'CS105', name: 'Course 5', id: '' };

  const f1 = getFacultyForCourse(c1.id);
  const f2 = getFacultyForCourse(c2.id);
  const f3 = getFacultyForCourse(c3.id);
  const f4 = getFacultyForCourse(c4.id);
  const f5 = getFacultyForCourse(c5.id);

  const rows = [
    {
      Day: 'Monday',
      Period: 1,
      StartTime: yearConfig.timeSlots[0]?.startTime || '09:00',
      EndTime: yearConfig.timeSlots[0]?.endTime || '09:50',
      CourseCode: c1.code,
      CourseName: c1.name,
      FacultyName: f1,
      Room: 'CS-101',
      Type: 'lecture',
    },
    {
      Day: 'Monday',
      Period: 2,
      StartTime: yearConfig.timeSlots[1]?.startTime || '09:50',
      EndTime: yearConfig.timeSlots[1]?.endTime || '10:40',
      CourseCode: c2.code,
      CourseName: c2.name,
      FacultyName: f2,
      Room: 'CS-101',
      Type: 'lecture',
    },
    {
      Day: 'Monday',
      Period: 3,
      StartTime: yearConfig.timeSlots[2]?.startTime || '10:50',
      EndTime: yearConfig.timeSlots[2]?.endTime || '11:40',
      CourseCode: c3.code,
      CourseName: c3.name,
      FacultyName: f3,
      Room: 'CS-102',
      Type: 'lecture',
    },
    {
      Day: 'Monday',
      Period: 4,
      StartTime: yearConfig.timeSlots[3]?.startTime || '11:40',
      EndTime: yearConfig.timeSlots[3]?.endTime || '12:30',
      CourseCode: '',
      CourseName: '',
      FacultyName: '',
      Room: '',
      Type: 'break',
    },
    {
      Day: 'Tuesday',
      Period: 1,
      StartTime: yearConfig.timeSlots[0]?.startTime || '09:00',
      EndTime: yearConfig.timeSlots[0]?.endTime || '09:50',
      CourseCode: c4.code,
      CourseName: c4.name,
      FacultyName: f4,
      Room: 'CS-103',
      Type: 'lecture',
    },
    {
      Day: 'Wednesday',
      Period: 1,
      StartTime: yearConfig.timeSlots[0]?.startTime || '09:00',
      EndTime: yearConfig.timeSlots[0]?.endTime || '09:50',
      CourseCode: c5.code,
      CourseName: c5.name,
      FacultyName: f5,
      Room: 'Lab-1',
      Type: 'lab',
    },
    {
      Day: 'Wednesday',
      Period: 2,
      StartTime: yearConfig.timeSlots[1]?.startTime || '09:50',
      EndTime: yearConfig.timeSlots[1]?.endTime || '10:40',
      CourseCode: c5.code,
      CourseName: c5.name,
      FacultyName: f5,
      Room: 'Lab-1',
      Type: 'lab',
    },
    {
      Day: 'Thursday',
      Period: 1,
      StartTime: yearConfig.timeSlots[0]?.startTime || '09:00',
      EndTime: yearConfig.timeSlots[0]?.endTime || '09:50',
      CourseCode: c1.code,
      CourseName: c1.name,
      FacultyName: f1,
      Room: 'CS-101',
      Type: 'tutorial',
    },
    {
      Day: 'Friday',
      Period: 1,
      StartTime: yearConfig.timeSlots[0]?.startTime || '09:00',
      EndTime: yearConfig.timeSlots[0]?.endTime || '09:50',
      CourseCode: c2.code,
      CourseName: c2.name,
      FacultyName: f2,
      Room: 'CS-101',
      Type: 'lecture',
    },
  ];

  const ws = XLSX.utils.json_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Timetable');
  XLSX.writeFile(wb, `Timetable_Sample_${yearConfig.label.replace(/\s+/g, '_')}_Sec_${section}.xlsx`);
  toast.success(`Sample template for ${yearConfig.label} downloaded!`);
}

function exportTimetableToExcel(
  yearConfig: YearConfig,
  section: string,
  slots: TimetableSlot[],
  days: DayOfWeek[]
) {
  if (!slots || slots.length === 0) {
    toast.error('No timetable data to export for this selection.');
    return;
  }

  // Sheet 1: Tabular data
  const dataRows = slots.map(s => ({
    Day: s.day.charAt(0).toUpperCase() + s.day.slice(1),
    Period: s.period,
    StartTime: s.startTime,
    EndTime: s.endTime,
    CourseCode: s.courseCode || '',
    CourseName: s.courseName || '',
    FacultyName: s.facultyName || '',
    Room: s.room || '',
    Type: s.type,
  }));

  // Sheet 2: Visual Grid
  const slotLookup = new Map<string, TimetableSlot>();
  slots.forEach(s => slotLookup.set(`${s.day}-${s.period}`, s));

  const gridRows = days.map(day => {
    const rowObj: Record<string, string> = {
      Day: DAY_LABELS[day] || day.toUpperCase(),
    };
    yearConfig.timeSlots.forEach(ts => {
      const slot = slotLookup.get(`${day}-${ts.period}`);
      const colHeader = `Period ${ts.period} (${ts.startTime}-${ts.endTime})`;
      if (ts.isBreak || slot?.type === 'break') {
        rowObj[colHeader] = 'BREAK';
      } else if (slot && slot.type !== 'free') {
        const parts = [slot.courseCode, slot.facultyName ? `(${slot.facultyName})` : '', slot.room ? `[${slot.room}]` : ''].filter(Boolean);
        rowObj[colHeader] = parts.join(' ');
      } else {
        rowObj[colHeader] = '-';
      }
    });
    return rowObj;
  });

  const wb = XLSX.utils.book_new();
  const wsGrid = XLSX.utils.json_to_sheet(gridRows);
  const wsData = XLSX.utils.json_to_sheet(dataRows);
  XLSX.utils.book_append_sheet(wb, wsGrid, 'Timetable Grid');
  XLSX.utils.book_append_sheet(wb, wsData, 'Slot Details');

  XLSX.writeFile(wb, `Timetable_${yearConfig.label.replace(/\s+/g, '_')}_Sec_${section}.xlsx`);
  toast.success('Timetable exported successfully!');
}

interface UploadExcelDialogProps {
  open: boolean;
  onClose: () => void;
  yearConfig: YearConfig;
  section: string;
  batch: string;
  courses: { id: string; name: string; code: string; semester?: number }[];
  allocations: CourseAllocation[];
  faculty: { id: string; name: string }[];
  onImport: (slots: Omit<TimetableSlot, 'id'>[]) => Promise<void>;
  onDownloadTemplate: () => void;
}

interface ParsedSlotRow {
  day: DayOfWeek;
  period: number;
  startTime: string;
  endTime: string;
  courseCode?: string;
  courseName?: string;
  courseId?: string;
  facultyName?: string;
  facultyId?: string;
  room?: string;
  type: TimetableSlot['type'];
  status: 'valid' | 'warning' | 'error';
  statusMessage?: string;
}

function UploadExcelDialog({
  open,
  onClose,
  yearConfig,
  section,
  batch,
  courses,
  allocations,
  faculty,
  onImport,
  onDownloadTemplate,
}: UploadExcelDialogProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState<string>('');
  const [parsedRows, setParsedRows] = useState<ParsedSlotRow[]>([]);
  const [isProcessing, setIsProcessing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = ''; // so choosing the same file again (after fixing it) is picked up
    if (!file) return;

    setFileName(file.name);
    setErrorMsg(null);
    setParsedRows([]);
    setIsProcessing(true);

    const reader = new FileReader();
    reader.onload = (evt) => {
      try {
        const data = new Uint8Array(evt.target?.result as ArrayBuffer);
        const workbook = XLSX.read(data, { type: 'array' });

        if (!workbook.SheetNames || workbook.SheetNames.length === 0) {
          setErrorMsg('The selected Excel file contains no worksheets.');
          setIsProcessing(false);
          return;
        }

        const sheetName = workbook.SheetNames.find(n => n.toLowerCase().includes('slot') || n.toLowerCase().includes('data')) || workbook.SheetNames[0];
        const worksheet = workbook.Sheets[sheetName];
        const json: any[] = XLSX.utils.sheet_to_json(worksheet);

        if (!json || json.length === 0) {
          setErrorMsg(`Worksheet "${sheetName}" is empty.`);
          setIsProcessing(false);
          return;
        }

        const rows: ParsedSlotRow[] = [];
        const seenCells = new Set<string>();

        json.forEach((row) => {
          const rawDay = row.Day || row.day || row.DAY || row.Weekday || row.weekday;
          const rawPeriod = row.Period || row.period || row.PERIOD || row.Hour || row.hour;
          const rawStartTime = row.StartTime || row['Start Time'] || row.startTime || row.start;
          const rawEndTime = row.EndTime || row['End Time'] || row.endTime || row.end;
          const rawCourseCode = row.CourseCode || row['Course Code'] || row.courseCode || row.Code || row.code || row.SubjectCode || row['Subject Code'];
          const rawCourseName = row.CourseName || row['Course Name'] || row.courseName || row.Course || row.Subject;
          const rawFaculty = row.FacultyName || row['Faculty Name'] || row.facultyName || row.Faculty || row.Teacher || row.Professor;
          const rawRoom = row.Room || row.room || row.Classroom || row.Hall;
          const rawType = row.Type || row.type || row['Slot Type'] || row.slotType;

          const parsedDay = parseDay(rawDay);
          const parsedPeriod = parseInt(String(rawPeriod || 1), 10);

          if (!parsedDay || isNaN(parsedPeriod)) {
            return;
          }

          const configTimeSlot = yearConfig.timeSlots.find(t => t.period === parsedPeriod);
          // Excel stores times as day fractions (0.375 = 09:00); normalizeTime handles those and '2:30 PM'
          const startTime = (rawStartTime !== undefined && rawStartTime !== '') ? normalizeTime(rawStartTime) : (configTimeSlot?.startTime || '');
          const endTime = (rawEndTime !== undefined && rawEndTime !== '') ? normalizeTime(rawEndTime) : (configTimeSlot?.endTime || '');

          let matchedCourse = courses.find(c =>
            (rawCourseCode && c.code.toLowerCase() === String(rawCourseCode).trim().toLowerCase()) ||
            (rawCourseName && c.name.toLowerCase() === String(rawCourseName).trim().toLowerCase())
          );

          // Find allocated faculty for this course if available
          const courseAlloc = matchedCourse 
            ? (allocations.find(a => a.courseId === matchedCourse.id && a.section === section) || allocations.find(a => a.courseId === matchedCourse.id))
            : undefined;

          // Faculty name in the file, ignoring titles like "Dr." / "Prof."; falls back to the course's allocated faculty
          const plainName = (n: string) => n.toLowerCase().replace(/\b(dr|prof|mr|mrs|ms)\.?\s*/g, '').replace(/\s+/g, ' ').trim();
          const wanted = rawFaculty ? plainName(String(rawFaculty)) : '';
          const matchedFaculty = (wanted && (faculty.find(f => plainName(f.name) === wanted) || faculty.find(f => plainName(f.name).includes(wanted))))
            || (courseAlloc ? { id: courseAlloc.facultyId, name: courseAlloc.facultyName } : undefined);

          let slotType: TimetableSlot['type'] = 'lecture';
          const typeStr = String(rawType || '').toLowerCase().trim();
          if (typeStr === 'lab') slotType = 'lab';
          else if (typeStr === 'tutorial') slotType = 'tutorial';
          else if (typeStr === 'break') slotType = 'break';
          else if (typeStr === 'free') slotType = 'free';

          let status: 'valid' | 'warning' | 'error' = 'valid';
          let statusMessage = 'Ready to import';

          const cellKey = `${parsedDay}-${parsedPeriod}`;
          if (!startTime || !endTime) {
            status = 'error';
            statusMessage = 'Unreadable start/end time';
          } else if (endTime <= startTime) {
            status = 'error';
            statusMessage = 'End time is before start time';
          } else if (seenCells.has(cellKey)) {
            status = 'error';
            statusMessage = 'Duplicate day & period';
          } else if (slotType !== 'break' && slotType !== 'free') {
            if (!rawCourseCode && !rawCourseName) {
              status = 'error';
              statusMessage = 'Missing Course Code/Name';
            } else if (!matchedCourse) {
              status = 'error';
              statusMessage = `Course not in ${yearConfig.label} courses`;
            } else if (!matchedFaculty) {
              status = 'error';
              statusMessage = rawFaculty ? 'Faculty not in your department' : 'No faculty given or allocated';
            } else if (!rawFaculty) {
              status = 'warning';
              statusMessage = `Using allocated faculty ${matchedFaculty.name}`;
            }
          }
          if (status !== 'error') seenCells.add(cellKey);

          rows.push({
            day: parsedDay,
            period: parsedPeriod,
            startTime,
            endTime,
            courseCode: matchedCourse ? matchedCourse.code : (rawCourseCode ? String(rawCourseCode).trim() : undefined),
            courseName: matchedCourse ? matchedCourse.name : (rawCourseName ? String(rawCourseName).trim() : undefined),
            courseId: matchedCourse?.id,
            facultyName: matchedFaculty ? matchedFaculty.name : (rawFaculty ? String(rawFaculty).trim() : undefined),
            facultyId: matchedFaculty?.id,
            room: rawRoom ? String(rawRoom).trim() : undefined,
            type: slotType,
            status,
            statusMessage,
          });
        });

        if (rows.length === 0) {
          setErrorMsg('No valid timetable slots could be extracted. Please check the template format.');
        } else {
          setParsedRows(rows);
        }
      } catch (err: any) {
        setErrorMsg(`Failed to parse file: ${err.message || 'Invalid format'}`);
      } finally {
        setIsProcessing(false);
      }
    };

    reader.readAsArrayBuffer(file);
  };

  const handleApply = async () => {
    if (parsedRows.length === 0) return;
    setIsProcessing(true);
    try {
      const slotsToImport: Omit<TimetableSlot, 'id'>[] = parsedRows
        .filter(r => r.status !== 'error')
        .map(r => ({
          day: r.day,
          period: r.period,
          startTime: r.startTime,
          endTime: r.endTime,
          courseId: r.courseId,
          courseCode: r.courseCode,
          courseName: r.courseName,
          facultyId: r.facultyId,
          facultyName: r.facultyName,
          room: r.room,
          type: r.type,
          batch,
          section,
        }));

      await onImport(slotsToImport);
      onClose();
    } catch (err: any) {
      // Keep the dialog open with the reason; the page already shows a toast
      setErrorMsg(`Import failed: ${err.message || 'Error saving slots'}`);
    } finally {
      setIsProcessing(false);
    }
  };

  const validCount = parsedRows.filter(r => r.status === 'valid').length;
  const warningCount = parsedRows.filter(r => r.status === 'warning').length;
  const errorCount = parsedRows.filter(r => r.status === 'error').length;

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o && !isProcessing) onClose(); }}>
      <DialogContent className="max-w-3xl max-h-[85vh] flex flex-col p-6">
        <DialogHeader>
          <div className="flex items-center justify-between">
            <DialogTitle className="flex items-center gap-2">
              <FileSpreadsheet className="w-5 h-5 text-primary" />
              Upload Timetable via Excel (.xlsx)
            </DialogTitle>
            <Badge variant="outline" className="text-xs">
              {yearConfig.label} • Section {section}
            </Badge>
          </div>
          <DialogDescription>
            Upload a spreadsheet with schedule rows to quickly set up or replace the timetable for {yearConfig.label} Section {section}.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 my-2 flex-1 overflow-y-auto">
          {/* File Selector & Template Download */}
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 p-4 rounded-xl border border-dashed border-border/80 bg-muted/20">
            <div className="flex items-center gap-3">
              <input
                ref={fileInputRef}
                type="file"
                accept=".xlsx, .xls, .csv"
                onChange={handleFileChange}
                className="hidden"
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => fileInputRef.current?.click()}
                className="text-xs rounded-xl gap-1.5 shrink-0"
              >
                <Upload className="w-3.5 h-3.5 text-primary" />
                Choose File (.xlsx)
              </Button>
              <div className="text-xs">
                {fileName ? (
                  <span className="font-semibold text-foreground flex items-center gap-1.5">
                    <FileSpreadsheet className="w-4 h-4 text-emerald-500" />
                    {fileName}
                  </span>
                ) : (
                  <span className="text-muted-foreground">Select an Excel (.xlsx/.xls) file</span>
                )}
              </div>
            </div>

            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={onDownloadTemplate}
              className="text-xs text-primary hover:text-primary/80 gap-1.5 self-start sm:self-auto"
            >
              <FileDown className="w-3.5 h-3.5" />
              Download Template
            </Button>
          </div>

          {errorMsg && (
            <div className="flex items-start gap-2 p-3 rounded-xl bg-destructive/10 text-destructive text-xs border border-destructive/20">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Parsed Results Summary & Preview Table */}
          {parsedRows.length > 0 && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  File Preview ({parsedRows.length} slots found)
                </span>
                <div className="flex items-center gap-2 text-xs">
                  <Badge variant="outline" className="bg-emerald-500/10 text-emerald-600 border-emerald-500/30 gap-1">
                    <Check className="w-3 h-3" /> {validCount} Valid
                  </Badge>
                  {warningCount > 0 && (
                    <Badge variant="outline" className="bg-amber-500/10 text-amber-600 border-amber-500/30 gap-1">
                      <AlertCircle className="w-3 h-3" /> {warningCount} Warnings
                    </Badge>
                  )}
                  {errorCount > 0 && (
                    <Badge variant="outline" className="bg-destructive/10 text-destructive border-destructive/30 gap-1">
                      <X className="w-3 h-3" /> {errorCount} Skipped
                    </Badge>
                  )}
                </div>
              </div>

              <div className="rounded-xl border border-border/70 overflow-hidden max-h-56 overflow-y-auto">
                <table className="w-full text-xs border-collapse">
                  <thead className="bg-muted/70 sticky top-0 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                    <tr>
                      <th className="p-2 text-left">Day</th>
                      <th className="p-2 text-center">Period</th>
                      <th className="p-2 text-left">Time</th>
                      <th className="p-2 text-left">Course</th>
                      <th className="p-2 text-left">Faculty</th>
                      <th className="p-2 text-left">Room</th>
                      <th className="p-2 text-center">Type</th>
                      <th className="p-2 text-left">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/50">
                    {parsedRows.map((row, i) => (
                      <tr key={i} className="hover:bg-muted/30">
                        <td className="p-2 font-medium capitalize">{row.day}</td>
                        <td className="p-2 text-center font-mono">{row.period}</td>
                        <td className="p-2 font-mono text-[11px] text-muted-foreground">{row.startTime} - {row.endTime}</td>
                        <td className="p-2">
                          <span className="font-semibold text-foreground">{row.courseCode || '-'}</span>
                          {row.courseName && <span className="text-[10px] text-muted-foreground block truncate max-w-[120px]">{row.courseName}</span>}
                        </td>
                        <td className="p-2 text-muted-foreground truncate max-w-[120px]">{row.facultyName || '-'}</td>
                        <td className="p-2 font-mono text-muted-foreground">{row.room || '-'}</td>
                        <td className="p-2 text-center">
                          <span className="capitalize px-1.5 py-0.5 rounded bg-muted text-[10px] font-medium">{row.type}</span>
                        </td>
                        <td className="p-2">
                          {row.status === 'valid' && (
                            <span className="text-emerald-600 dark:text-emerald-400 font-medium text-[10px]">Ready</span>
                          )}
                          {row.status === 'warning' && (
                            <span className="text-amber-600 dark:text-amber-400 text-[10px]">{row.statusMessage}</span>
                          )}
                          {row.status === 'error' && (
                            <span className="text-destructive text-[10px]" title={row.statusMessage}>{row.statusMessage}</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <p className="text-[11px] text-muted-foreground">
                Note: Importing will replace existing slots for <strong>{yearConfig.label} Section {section}</strong> with the valid slots from this spreadsheet.
              </p>
            </div>
          )}
        </div>

        <DialogFooter className="gap-2 pt-2 border-t border-border/50">
          <Button variant="outline" size="sm" onClick={onClose} className="text-xs rounded-xl">
            Cancel
          </Button>
          <Button
            size="sm"
            onClick={handleApply}
            disabled={parsedRows.length === 0 || isProcessing || validCount + warningCount === 0}
            className="text-xs rounded-xl gap-1.5"
          >
            <CheckCircle2 className="w-3.5 h-3.5" />
            {isProcessing ? 'Importing...' : `Import ${validCount + warningCount} Slots`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ============================================================
// Main Timetable Page
// ============================================================

export default function TimetablePage() {
  const queryClient = useQueryClient();
  const [selectedYear, setSelectedYear] = useState(0);
  const [selectedSection, setSelectedSection] = useState('A');
  const [dialogOpen, setDialogOpen] = useState(false);
  const [timeConfigOpen, setTimeConfigOpen] = useState(false);
  const [uploadDialogOpen, setUploadDialogOpen] = useState(false);
  const [editingSlot, setEditingSlot] = useState<TimetableSlot | null>(null);
  const [editDay, setEditDay] = useState<DayOfWeek>('monday');
  const [editPeriod, setEditPeriod] = useState(1);

  const { user } = useAuth();
  const departmentId = user?.departmentId || 'dept-1';

  const { auth, ready } = useServerAuth();

  // Period timings saved per year (Configure Times); years never configured use the defaults
  const { data: periodTimes } = useQuery({
    queryKey: ['periodTimes', departmentId],
    queryFn: async () => {
      const r = await getPeriodTimesAction(auth);
      if (!r.success) { console.warn('[timetable] period times:', r.error); return {} as Record<number, PeriodTime[]>; }
      return r.data;
    },
    enabled: ready,
  });
  // Sections come from the students actually enrolled in each year of this department
  const { data: deptSections } = useQuery({
    queryKey: ['deptSections', departmentId],
    queryFn: () => getDepartmentSectionsAction(auth),
    enabled: !!departmentId && ready,
  });
  // A year in the shared group without its own saved timings uses the group's saved timings
  const yearConfigs = useMemo(() => YEAR_CONFIGS.map(base => {
    const fromStudents = deptSections?.[base.yearNumber];
    const yc = fromStudents?.length ? { ...base, sections: fromStudents } : base;
    const own = periodTimes?.[yc.yearNumber];
    const fromGroup = SHARED_TIMING_YEARS.includes(yc.yearNumber)
      ? [...SHARED_TIMING_YEARS].reverse().map(y => periodTimes?.[y]).find(p => p?.length)
      : undefined;
    const times = own?.length ? own : fromGroup;
    return times?.length ? { ...yc, timeSlots: times } : yc;
  }), [periodTimes, deptSections]);

  const yearConfig = yearConfigs[selectedYear];
  const { batch, sections } = yearConfig;

  // Ensure section is valid when switching years
  const section = sections.includes(selectedSection) ? selectedSection : sections[0];

  // Saved in the database, so faculty see the same timetable and can post attendance from it
  const { data: timetable, isLoading } = useQuery({
    queryKey: ['hodTimetable', yearConfig.yearNumber, section],
    queryFn: () => getClassTimetableAction(auth, yearConfig.yearNumber, section, batch),
    enabled: ready,
  });
  const unwrap = <T,>(r: { success: true; data: T } | { success: false; error: string }) => { if (!r.success) throw new Error(r.error); return r.data; };

  // All data below is scoped to the HOD's own department
  const { data: courses } = useQuery({
    queryKey: ['hodCourses', departmentId],
    queryFn: () => getHodCoursesAction(auth),
    enabled: !!departmentId,
  });

  const { data: allocations } = useQuery({
    queryKey: ['hodAllocations', departmentId],
    queryFn: () => getCourseAllocationsAction(auth) as Promise<CourseAllocation[]>,
    enabled: !!departmentId,
  });

  const { data: deptFaculty } = useQuery({
    queryKey: ['faculty', departmentId],
    queryFn: () => getFacultyAction(auth),
    enabled: !!departmentId,
  });

  // Faculty of the HOD's department only
  const facultyList = useMemo(() => {
    if (!deptFaculty) return [];
    return deptFaculty.map((f: { id: string; name: string }) => ({ id: f.id, name: f.name }));
  }, [deptFaculty]);

  // Only courses belonging to the selected year's semesters (e.g. 1st Year → Sem 1 & 2)
  const courseList = useMemo(() => {
    if (!courses) return [];
    return (courses as { id: string; name: string; code: string; semester?: number | string | null }[])
      .filter(c => yearConfig.semesters.includes(Number(c.semester)))
      .map(c => ({ id: c.id, name: c.name, code: c.code, semester: Number(c.semester) }))
      .sort((a, b) => a.semester - b.semester || a.code.localeCompare(b.code));
  }, [courses, yearConfig.semesters]);

  // Build slot map: key = "day-period" → slot
  const slotMap = useMemo(() => {
    const map = new Map<string, TimetableSlot>();
    timetable?.slots?.forEach(s => {
      map.set(`${s.day}-${s.period}`, s);
    });
    return map;
  }, [timetable]);

  // Saved classes whose period column was removed in Configure Times (otherwise they'd be invisible)
  const hiddenSlots = useMemo(
    () => (timetable?.slots || []).filter(s => !yearConfig.timeSlots.some(ts => ts.period === s.period)),
    [timetable, yearConfig.timeSlots]
  );

  // Mutations
  const updateMutation = useMutation({
    mutationFn: async ({ id, data }: { id: string; data: Partial<TimetableSlot> }) => unwrap(await updateTimetableSlotAction(auth, id, yearConfig.yearNumber, data)),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['hodTimetable'] });
      toast.success('Timetable slot updated!');
    },
    onError: (e: Error) => toast.error(e.message || 'Could not update the slot.'),
  });

  const createMutation = useMutation({
    mutationFn: async (data: Omit<TimetableSlot, 'id'>) => unwrap(await createTimetableSlotAction(auth, yearConfig.yearNumber, data)),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['hodTimetable'] });
      toast.success('Timetable slot added!');
    },
    onError: (e: Error) => toast.error(e.message || 'Could not add the slot.'),
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => unwrap(await deleteTimetableSlotAction(auth, id)),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['hodTimetable'] });
      toast.success('Timetable slot deleted!');
    },
    onError: (e: Error) => toast.error(e.message || 'Could not delete the slot.'),
  });

  const bulkImportMutation = useMutation({
    mutationFn: async (slots: Omit<TimetableSlot, 'id'>[]) => unwrap(await replaceClassTimetableAction(auth, yearConfig.yearNumber, section, batch, slots)),
    onSuccess: (saved) => {
      queryClient.invalidateQueries({ queryKey: ['hodTimetable'] });
      toast.success(`Successfully imported ${saved.length} timetable slots for ${yearConfig.label} Section ${section}!`);
    },
    onError: (e: Error) => {
      toast.error(e.message || 'Failed to import timetable from spreadsheet.');
    },
  });

  const handleCellClick = useCallback((day: DayOfWeek, period: number) => {
    const key = `${day}-${period}`;
    const existing = slotMap.get(key);
    setEditDay(day);
    setEditPeriod(period);
    setEditingSlot(existing || null);
    setDialogOpen(true);
  }, [slotMap]);

  // Each resolves true on success; failures show a toast and keep the dialog open
  const handleSave = useCallback(async (data: Partial<TimetableSlot>) => {
    try {
      if (editingSlot) await updateMutation.mutateAsync({ id: editingSlot.id, data });
      else await createMutation.mutateAsync(data as Omit<TimetableSlot, 'id'>);
      return true;
    } catch {
      return false;
    }
  }, [editingSlot, updateMutation, createMutation]);

  const handleDelete = useCallback(async () => {
    if (!editingSlot) return false;
    try {
      await deleteMutation.mutateAsync(editingSlot.id);
      return true;
    } catch {
      return false;
    }
  }, [editingSlot, deleteMutation]);

  const handleTimeConfigSave = useCallback(async (slots: YearConfig['timeSlots'], applyToSharedYears: boolean) => {
    const targets = applyToSharedYears ? yearConfigs.filter(yc => SHARED_TIMING_YEARS.includes(yc.yearNumber)) : [yearConfig];
    let moved = 0;
    const saved: Record<number, PeriodTime[]> = {};
    for (const yc of targets) {
      // Each year passes its own current timings so its classes move from the right old times
      const r = await savePeriodTimesAction(auth, yc.yearNumber, slots, yc.timeSlots);
      if (!r.success) return targets.length > 1 ? `${yc.label}: ${r.error}` : r.error;
      saved[yc.yearNumber] = r.data.periods;
      moved += r.data.movedClasses;
    }
    queryClient.setQueryData(['periodTimes', departmentId], (prev: Record<number, PeriodTime[]> | undefined) => ({ ...(prev || {}), ...saved }));
    queryClient.invalidateQueries({ queryKey: ['hodTimetable'] });
    const which = targets.length > 1 ? '2nd, 3rd & 4th Year' : yearConfig.label;
    toast.success(moved ? `Timings saved for ${which}. ${moved} class${moved === 1 ? '' : 'es'} moved to the new times.` : `Timings saved for ${which}.`);
    return null;
  }, [auth, yearConfig, yearConfigs, queryClient, departmentId]);

  const today = new Date().toLocaleDateString('en-US', { weekday: 'long' }).toLowerCase();

  // Stats
  const totalSlots = timetable?.slots?.filter(s => s.type !== 'break' && s.type !== 'free').length || 0;
  const lectureCount = timetable?.slots?.filter(s => s.type === 'lecture').length || 0;
  const labCount = timetable?.slots?.filter(s => s.type === 'lab').length || 0;
  const tutorialCount = timetable?.slots?.filter(s => s.type === 'tutorial').length || 0;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="rounded-2xl border border-border/70 bg-card p-6 md:p-8 shadow-xs">
        <div className="flex flex-col lg:flex-row items-start lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-primary">Master Timetable</span>
              <span className="text-xs text-muted-foreground">• Spreadsheet View</span>
            </div>
            <h2 className="text-2xl font-bold tracking-tight text-foreground">Department Timetable Management</h2>
            <p className="text-sm text-muted-foreground max-w-xl">
              View and edit timetables by year and section. Click any cell to add or modify a slot. Configure period timings per year.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setUploadDialogOpen(true)}
              className="text-xs rounded-xl gap-1.5 border-dashed hover:border-primary/50 text-foreground"
            >
              <Upload className="w-3.5 h-3.5 text-primary" />
              Import Excel (.xlsx)
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => exportTimetableToExcel(yearConfig, section, timetable?.slots || [], DAYS)}
              className="text-xs rounded-xl gap-1.5"
            >
              <Download className="w-3.5 h-3.5" />
              Export Excel
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => downloadSampleTemplate(yearConfig, section, courseList, allocations ?? [], facultyList)}
              className="text-xs rounded-xl gap-1.5"
              title="Download sample spreadsheet template"
            >
              <FileDown className="w-3.5 h-3.5" />
              Template
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setTimeConfigOpen(true)}
              className="text-xs rounded-xl gap-1.5"
            >
              <Settings2 className="w-3.5 h-3.5" />
              Configure Times
            </Button>
            <Badge variant="outline" className="text-xs py-1 px-3">
              {yearConfig.label} • Section {section}
            </Badge>
          </div>
        </div>
      </div>

      {timetable?.error && (
        <div className="flex items-start gap-2 rounded-2xl bg-destructive/10 px-4 py-3 text-sm text-destructive">
          <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" /> Could not load the timetable: {timetable.error}
        </div>
      )}
      {hiddenSlots.length > 0 && (
        <div className="flex items-start gap-2 rounded-2xl bg-amber-500/10 px-4 py-3 text-xs text-amber-800 dark:text-amber-300">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>
            {hiddenSlots.length} class{hiddenSlots.length === 1 ? ' is' : 'es are'} in a period that no longer exists for {yearConfig.label}
            ({hiddenSlots.map(s => `${DAY_LABELS[s.day]} P${s.period} ${s.courseCode || s.type}`).join(', ')}).
            Add the period back in Configure Times, or re-import the timetable.
          </span>
        </div>
      )}

      {/* Year Tabs */}
      <Tabs value={String(selectedYear)} onValueChange={(v) => { setSelectedYear(Number(v)); }}>
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
          <TabsList>
            {yearConfigs.map((yc, i) => (
              <TabsTrigger key={i} value={String(i)} className="gap-1.5">
                <GraduationCap className="w-3.5 h-3.5" />
                {yc.label}
              </TabsTrigger>
            ))}
          </TabsList>

          {/* Section Selector */}
          <div className="flex items-center gap-2">
            <span className="text-xs font-medium text-muted-foreground">Section:</span>
            <div className="inline-flex h-9 items-center rounded-xl bg-muted/60 p-1 border border-border/50">
              {yearConfig.sections.map(s => (
                <button
                  key={s}
                  onClick={() => setSelectedSection(s)}
                  className={`inline-flex items-center justify-center rounded-lg px-4 py-1.5 text-xs font-medium transition-all duration-150 ${
                    section === s
                      ? 'bg-background text-foreground shadow-xs'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  Section {s}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Summary Stats */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-4">
          {[
            { label: 'Total Classes', value: totalSlots, icon: BookOpen, color: 'text-blue-600 dark:text-blue-400', bg: 'bg-blue-500/10' },
            { label: 'Lectures', value: lectureCount, icon: GraduationCap, color: 'text-emerald-600 dark:text-emerald-400', bg: 'bg-emerald-500/10' },
            { label: 'Labs', value: labCount, icon: Settings2, color: 'text-violet-600 dark:text-violet-400', bg: 'bg-violet-500/10' },
            { label: 'Tutorials', value: tutorialCount, icon: Calendar, color: 'text-amber-600 dark:text-amber-400', bg: 'bg-amber-500/10' },
          ].map(stat => (
            <div key={stat.label} className="flex items-center gap-3 p-3 rounded-xl border border-border/70 bg-card">
              <div className={`w-9 h-9 rounded-lg ${stat.bg} ${stat.color} flex items-center justify-center shrink-0`}>
                <stat.icon className="w-4 h-4" />
              </div>
              <div>
                <p className="text-lg font-bold text-foreground">{stat.value}</p>
                <p className="text-[10px] uppercase tracking-wider text-muted-foreground font-medium">{stat.label}</p>
              </div>
            </div>
          ))}
        </div>

        {/* Timetable Content */}
        {yearConfigs.map((_, yi) => (
          <TabsContent key={yi} value={String(yi)} className="mt-0 pt-4">
            <Card className="border border-border/70 shadow-xs overflow-hidden">
              <CardContent className="p-0">
                {/* XLS-like Spreadsheet Grid */}
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse min-w-[900px]">
                    {/* Header Row — Time Periods */}
                    <thead>
                      <tr className="bg-muted/50">
                        <th className="sticky left-0 z-10 bg-muted/80 backdrop-blur-sm border-b border-r border-border/60 px-3 py-3 text-left min-w-[80px]">
                          <span className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground">Day / Period</span>
                        </th>
                        {yearConfig.timeSlots.map(ts => (
                          <th
                            key={ts.period}
                            className={`border-b border-r border-border/60 px-2 py-3 text-center min-w-[140px] ${
                              ts.isBreak ? 'bg-amber-500/5' : ''
                            }`}
                          >
                            <div className="space-y-0.5">
                              <div className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                                {ts.isBreak ? (
                                  <span className="flex items-center justify-center gap-1 text-amber-600 dark:text-amber-400">
                                    <Coffee className="w-3 h-3" /> Break
                                  </span>
                                ) : (
                                  `Period ${ts.period}`
                                )}
                              </div>
                              <div className="text-[10px] font-mono text-muted-foreground/70">
                                {ts.startTime} – {ts.endTime}
                              </div>
                            </div>
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {DAYS.map(day => {
                        const isToday = day === today;
                        return (
                          <tr
                            key={day}
                            className={`group ${isToday ? 'bg-primary/[0.03]' : 'hover:bg-muted/20'} transition-colors`}
                          >
                            {/* Day Label (sticky) */}
                            <td className={`sticky left-0 z-10 border-b border-r border-border/60 px-3 py-2 ${
                              isToday ? 'bg-primary/[0.06] backdrop-blur-sm' : 'bg-card/90 backdrop-blur-sm'
                            }`}>
                              <div className="flex items-center gap-2">
                                <span className={`text-xs font-bold tracking-wide ${
                                  isToday ? 'text-primary' : 'text-foreground'
                                }`}>
                                  {DAY_LABELS[day]}
                                </span>
                                {isToday && (
                                  <span className="flex h-1.5 w-1.5 rounded-full bg-primary animate-pulse" />
                                )}
                              </div>
                            </td>

                            {/* Period Cells */}
                            {yearConfig.timeSlots.map(ts => {
                              const slot = slotMap.get(`${day}-${ts.period}`);
                              const isBreakConfig = ts.isBreak;
                              const colors = slot ? SLOT_COLORS[slot.type] : SLOT_COLORS.free;

                              // Break column
                              if (isBreakConfig && !slot) {
                                return (
                                  <td
                                    key={ts.period}
                                    className="border-b border-r border-border/60 p-1.5 cursor-pointer"
                                    onClick={() => handleCellClick(day, ts.period)}
                                  >
                                    <div className="h-full min-h-[72px] rounded-lg bg-amber-500/5 border border-dashed border-amber-500/20 flex items-center justify-center">
                                      <Coffee className="w-4 h-4 text-amber-500/40" />
                                    </div>
                                  </td>
                                );
                              }

                              // Filled slot
                              if (slot && slot.type !== 'free') {
                                return (
                                  <td
                                    key={ts.period}
                                    className="border-b border-r border-border/60 p-1.5 cursor-pointer"
                                    onClick={() => handleCellClick(day, ts.period)}
                                  >
                                    <div className={`relative h-full min-h-[72px] rounded-lg border ${colors.bg} ${colors.border} p-2 transition-all duration-150 hover:shadow-md hover:scale-[1.01] group/cell`}>
                                      {slot.type === 'break' ? (
                                        <div className="flex flex-col items-center justify-center h-full gap-1">
                                          <Coffee className="w-4 h-4 text-amber-500/60" />
                                          <span className="text-[10px] font-medium text-amber-600 dark:text-amber-400">Lunch Break</span>
                                        </div>
                                      ) : (
                                        <div className="flex flex-col justify-between h-full">
                                          <div>
                                            <div className="flex items-start justify-between gap-1">
                                              <p className="text-[11px] font-bold text-foreground leading-tight truncate">
                                                {slot.courseCode}
                                              </p>
                                              <span className={`text-[9px] font-semibold uppercase px-1.5 py-0.5 rounded-md ${colors.badge} shrink-0`}>
                                                {slot.type}
                                              </span>
                                            </div>
                                            <p className="text-[10px] text-muted-foreground leading-tight mt-0.5 truncate">
                                              {slot.courseName}
                                            </p>
                                          </div>
                                          <div className="flex items-center justify-between mt-1.5 pt-1.5 border-t border-border/30">
                                            <span className="text-[9px] text-muted-foreground flex items-center gap-0.5 truncate">
                                              <UserCircle className="w-3 h-3 shrink-0" />
                                              {slot.facultyName?.split(' ').pop()}
                                            </span>
                                            <span className="text-[9px] text-muted-foreground flex items-center gap-0.5 shrink-0">
                                              <MapPin className="w-3 h-3" />
                                              {slot.room}
                                            </span>
                                          </div>
                                        </div>
                                      )}
                                      {/* Hover edit indicator */}
                                      <div className="absolute top-1 right-1 opacity-0 group-hover/cell:opacity-100 transition-opacity">
                                        <Pencil className="w-3 h-3 text-muted-foreground" />
                                      </div>
                                    </div>
                                  </td>
                                );
                              }

                              // Empty cell (clickable to add)
                              return (
                                <td
                                  key={ts.period}
                                  className="border-b border-r border-border/60 p-1.5 cursor-pointer"
                                  onClick={() => handleCellClick(day, ts.period)}
                                >
                                  <div className="h-full min-h-[72px] rounded-lg border border-dashed border-border/40 bg-muted/10 flex items-center justify-center transition-all duration-150 hover:border-primary/40 hover:bg-primary/5 group/empty">
                                    <Plus className="w-4 h-4 text-muted-foreground/30 group-hover/empty:text-primary/60 transition-colors" />
                                  </div>
                                </td>
                              );
                            })}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </CardContent>
            </Card>

            {/* Legend */}
            <div className="flex flex-wrap items-center gap-3 mt-4 px-1">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Legend:</span>
              {Object.entries(SLOT_COLORS).filter(([k]) => k !== 'free').map(([type, colors]) => (
                <div key={type} className="flex items-center gap-1.5">
                  <span className={`w-3 h-3 rounded ${colors.bg} ${colors.border} border`} />
                  <span className="text-[10px] font-medium text-muted-foreground capitalize">{type}</span>
                </div>
              ))}
              <div className="flex items-center gap-1.5">
                <span className="w-3 h-3 rounded border border-dashed border-border/40 bg-muted/10" />
                <span className="text-[10px] font-medium text-muted-foreground">Empty / Free</span>
              </div>
            </div>
          </TabsContent>
        ))}
      </Tabs>

      {/* Slot Edit/Add Dialog */}
      {dialogOpen && (
        <SlotDialog
          open={dialogOpen}
          onClose={() => { setDialogOpen(false); setEditingSlot(null); }}
          slot={editingSlot}
          day={editDay}
          period={editPeriod}
          timeSlot={yearConfig.timeSlots.find(t => t.period === editPeriod) || { startTime: '09:00', endTime: '09:50' }}
          batch={batch}
          section={section}
          yearLabel={yearConfig.label}
          courses={courseList}
          allocations={allocations ?? []}
          allFaculty={facultyList}
          onSave={handleSave}
          onDelete={editingSlot ? handleDelete : undefined}
          isEditing={!!editingSlot}
        />
      )}

      {/* Time Config Dialog */}
      {timeConfigOpen && (
        <TimeConfigDialog
          open={timeConfigOpen}
          onClose={() => setTimeConfigOpen(false)}
          yearConfig={yearConfig}
          onSave={handleTimeConfigSave}
        />
      )}

      {/* Upload Excel Dialog */}
      {uploadDialogOpen && (
        <UploadExcelDialog
          open={uploadDialogOpen}
          onClose={() => setUploadDialogOpen(false)}
          yearConfig={yearConfig}
          section={section}
          batch={batch}
          courses={courseList}
          allocations={allocations ?? []}
          faculty={facultyList}
          onImport={async (slots) => {
            await bulkImportMutation.mutateAsync(slots);
          }}
          onDownloadTemplate={() => downloadSampleTemplate(yearConfig, section, courseList, allocations ?? [], facultyList)}
        />
      )}
    </div>
  );
}
