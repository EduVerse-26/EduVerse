import type { LearningResource } from '@eduverse/types';

export const YEAR_LABELS: Record<number, string> = { 1: '1st Year', 2: '2nd Year', 3: '3rd Year', 4: '4th Year' };

/** e.g. "1st Year · Sec A, B", "2nd Year · All sections", "All years" */
export function audienceLabel(r: Pick<LearningResource, 'academicYear' | 'sections'>): string {
  if (!r.academicYear) return 'All years';
  const secs = r.sections?.length ? `Sec ${r.sections.join(', ')}` : 'All sections';
  return `${YEAR_LABELS[r.academicYear] || `Year ${r.academicYear}`} · ${secs}`;
}
