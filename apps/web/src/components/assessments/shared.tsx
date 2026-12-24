'use client';

import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import type { TeachingOption } from '@/lib/assessments-actions';
import { useQuery } from '@tanstack/react-query';
import { Users } from 'lucide-react';
import { useAuth } from '@/lib/auth-context';
import { useServerAuth } from '@/lib/use-server-auth';
import { getDepartmentSectionsAction } from '@/lib/resource-audience-actions';
import { audienceLabel, YEAR_LABELS } from '@/lib/resource-audience';

export const fieldLabel = 'text-xs font-semibold uppercase tracking-wider text-muted-foreground';
export const textareaCls =
  'w-full rounded-xl border border-input bg-background px-3 py-2 text-xs placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/20 focus-visible:border-primary resize-y';

/** ISO string → value for <input type="datetime-local"> (local time). */
export function toLocalInput(iso?: string) {
  if (!iso) return '';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** <input type="datetime-local"> value → ISO string. */
export function fromLocalInput(value: string) {
  if (!value) return '';
  const d = new Date(value);
  return isNaN(d.getTime()) ? '' : d.toISOString();
}

export function formatWhen(iso?: string) {
  if (!iso) return 'Not scheduled';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return 'Not scheduled';
  return d.toLocaleString(undefined, { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

export function scheduleStatus(start?: string, end?: string): { label: string; tone: 'secondary' | 'warning' | 'success' } {
  const now = Date.now();
  const s = start ? new Date(start).getTime() : NaN;
  const e = end ? new Date(end).getTime() : NaN;
  if (!isNaN(e) && now > e) return { label: 'Closed', tone: 'secondary' };
  if (!isNaN(s) && now < s) return { label: 'Upcoming', tone: 'warning' };
  return { label: 'Open', tone: 'success' };
}

export interface CourseAudienceValue {
  courseId: string;
  courseName: string;
  courseCode: string;
  academicYear?: number;
  sections?: string[];
}

/**
 * Year (1-4) → Course (department courses of that year; the faculty member's allocated
 * courses first) → Sections. Picking an allocated course pre-selects the allocated sections.
 */
export function CourseAudienceFields({
  options,
  value,
  onChange,
}: {
  options: TeachingOption[];
  value: CourseAudienceValue;
  onChange: (patch: Partial<CourseAudienceValue>) => void;
}) {
  const { user } = useAuth();
  const { auth, ready } = useServerAuth();
  const { data: sectionsByYear } = useQuery({
    queryKey: ['departmentSections', user?.departmentId],
    queryFn: () => getDepartmentSectionsAction(auth, user?.departmentId),
    enabled: ready,
    staleTime: 5 * 60_000,
  });

  const year = value.academicYear;
  const sections = value.sections || [];
  const yearSections = (year && sectionsByYear?.[year]) || ['A', 'B', 'C'];
  const yearOf = (c: TeachingOption) => (c.semester ? Math.ceil(c.semester / 2) : undefined);

  // Courses for the selected year (courses without a semester are shown for every year)
  const yearCourses = year ? options.filter(c => !yearOf(c) || yearOf(c) === year) : [];
  // Keep a previously saved course visible even if it no longer matches
  const list: TeachingOption[] = value.courseId && !yearCourses.some(c => c.courseId === value.courseId)
    ? [...yearCourses, options.find(c => c.courseId === value.courseId) || {
        courseId: value.courseId, courseName: value.courseName || '(unavailable)', courseCode: value.courseCode || value.courseId,
        allocated: false, allocatedSections: [],
      }]
    : yearCourses;
  const countFor = (y: number) => options.filter(c => !yearOf(c) || yearOf(c) === y).length;

  const chip = (on: boolean) =>
    `h-7 px-2.5 rounded-lg border text-[11px] font-medium transition-colors ${
      on ? 'bg-primary/10 border-primary/40 text-primary' : 'bg-background border-border/70 text-muted-foreground hover:text-foreground'
    }`;

  const pickYear = (y: number) => {
    const current = options.find(c => c.courseId === value.courseId);
    const keepCourse = current && (!yearOf(current) || yearOf(current) === y);
    onChange({
      academicYear: y,
      sections: [],
      ...(keepCourse ? {} : { courseId: '', courseName: '', courseCode: '' }),
    });
  };

  const pickCourse = (id: string) => {
    const c = list.find(x => x.courseId === id);
    if (!c) return;
    const mySections = c.allocatedSections.filter(s => yearSections.includes(s));
    onChange({
      courseId: c.courseId, courseName: c.courseName, courseCode: c.courseCode,
      ...(sections.length === 0 && mySections.length && mySections.length < yearSections.length ? { sections: mySections } : {}),
    });
  };

  return (
    <div className="rounded-xl border border-primary/25 bg-primary/[0.03] p-3 space-y-3">
      <div className="flex items-center justify-between">
        <Label className={fieldLabel}>Assign To</Label>
        <span className="text-[10px] text-muted-foreground">Only these students will see it</span>
      </div>

      {/* 1. Year */}
      <div className="grid grid-cols-4 gap-1.5">
        {[1, 2, 3, 4].map(y => (
          <button
            key={y}
            type="button"
            onClick={() => pickYear(y)}
            className={`h-9 rounded-lg border text-[11px] font-medium transition-colors leading-tight ${
              year === y ? 'bg-primary text-primary-foreground border-primary' : 'bg-background border-border/70 text-muted-foreground hover:text-foreground'
            }`}
          >
            {YEAR_LABELS[y]}
            <span className="block text-[9px] opacity-70">{countFor(y)} course{countFor(y) === 1 ? '' : 's'}</span>
          </button>
        ))}
      </div>

      {/* 2. Course of that year */}
      <div className="space-y-1.5">
        <Label className="text-[11px] font-semibold">Course</Label>
        <Select value={value.courseId || undefined} onValueChange={pickCourse} disabled={!year}>
          <SelectTrigger className="h-9 text-xs rounded-xl bg-background">
            <SelectValue placeholder={!year ? 'Select a year first' : list.length ? `Select a ${YEAR_LABELS[year]} course` : `No ${YEAR_LABELS[year]} courses`} />
          </SelectTrigger>
          <SelectContent className="rounded-xl text-xs">
            {list.map(c => (
              <SelectItem key={c.courseId} value={c.courseId}>
                <span className="font-semibold">{c.courseCode}</span> — {c.courseName}
                {c.semester ? <span className="text-muted-foreground"> • Sem {c.semester}</span> : null}
                {c.allocated && <span className="ml-1.5 text-[10px] text-emerald-600 dark:text-emerald-400">• Your course</span>}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {year && !list.length && (
          <p className="text-[10px] text-amber-700 dark:text-amber-400">
            Your department has no {YEAR_LABELS[year]} courses yet (semesters {year * 2 - 1}–{year * 2}). Ask your HOD to add them under Courses.
          </p>
        )}
      </div>

      {/* 3. Sections */}
      {year ? (
        <div className="space-y-1.5">
          <Label className="text-[11px] font-semibold">Sections</Label>
          <div className="flex flex-wrap gap-1.5">
            <button type="button" className={chip(sections.length === 0)} onClick={() => onChange({ sections: [] })}>All sections</button>
            {yearSections.map(s => {
              const on = sections.includes(s);
              return (
                <button
                  key={s}
                  type="button"
                  className={chip(on)}
                  onClick={() => onChange({ sections: on ? sections.filter(x => x !== s) : [...sections, s].sort() })}
                >
                  Section {s}
                </button>
              );
            })}
          </div>
        </div>
      ) : null}
    </div>
  );
}

export function AudienceBadge({ item }: { item: { academicYear?: number; sections?: string[] } }) {
  return (
    <span className="inline-flex items-center gap-1 text-[10px] font-medium px-2 py-0.5 rounded-full bg-primary/10 text-primary">
      <Users className="w-3 h-3" />
      {audienceLabel(item)}
    </span>
  );
}

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel = 'Delete',
  pending,
  onConfirm,
  onClose,
}: {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  pending?: boolean;
  onConfirm: () => void;
  onClose: () => void;
}) {
  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" size="sm" onClick={onClose} disabled={pending}>Cancel</Button>
          <Button variant="destructive" size="sm" onClick={onConfirm} disabled={pending}>
            {pending ? 'Working…' : confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function StatTile({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="rounded-xl border border-border/70 bg-muted/20 px-3 py-2.5">
      <p className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold">{label}</p>
      <p className="text-lg font-bold text-foreground tabular-nums">{value}</p>
    </div>
  );
}
