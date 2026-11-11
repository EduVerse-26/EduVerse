/**
 * Attendance reminders: when a class's attendance window opens, email and notify the faculty member
 * who must post it (the assignee if the class was assigned). Each class is reminded once per day.
 * Server-only. Runs every minute from instrumentation.ts, and can also be triggered by
 * GET /api/cron/attendance-reminders (for hosts that run cron jobs instead of a long-lived server).
 */
import { createAdminClient, isSupabaseConfigured } from '@eduverse/api';
import { attendanceWindow, campusNow, formatMinutes, windowState } from './attendance-rules';
import { notifyUsers } from './notification-store';
import { sendRawMail } from './email-service';
import { YEAR_LABELS } from './resource-audience';
import { attendanceEmail, longDate } from './attendance-email';
import { toMinutes } from './attendance-rules';

export async function runAttendanceReminders(at: Date = new Date()): Promise<{ sent: number; failed: string[] }> {
  const failed: string[] = [];
  if (!isSupabaseConfigured()) return { sent: 0, failed };
  const supabase = createAdminClient();
  const now = campusNow(at);

  const { data: slots, error } = await supabase.from('timetable_slots').select('*').eq('day', now.weekday).not('faculty_id', 'is', null);
  if (error) {
    if (!/could not find the table|does not exist/i.test(error.message)) console.error('[attendance-reminders]', error.message);
    return { sent: 0, failed };
  }
  const due = (slots || []).filter((s: any) => windowState(s.start_time, now.minutes) === 'open' && s.type !== 'break' && s.type !== 'free');
  if (!due.length) return { sent: 0, failed };

  const { data: sessions } = await supabase.from('attendance_sessions').select('slot_id, delegated_to, posted_at').eq('date', now.date).in('slot_id', due.map((s: any) => s.id));
  let sent = 0;

  for (const slot of due) {
    const session = (sessions || []).find((x: any) => x.slot_id === slot.id);
    if (session?.posted_at) continue;
    const recipient: string = session?.delegated_to || slot.faculty_id;

    // Claim the reminder first so parallel runs never send twice
    const { error: claimErr } = await supabase.from('attendance_reminders').insert({ slot_id: slot.id, date: now.date, sent_to: recipient });
    if (claimErr) continue; // already reminded (or table missing)

    const { closesAt } = attendanceWindow(slot.start_time);
    const what = `${slot.course_code || slot.course_name || 'Class'} • ${YEAR_LABELS[slot.academic_year]} • Section ${slot.section}`;
    const message = `Attendance for ${what} is open until ${formatMinutes(closesAt)}.`;
    await notifyUsers([{ id: recipient, role: 'faculty' }], {
      key: `attendance-open:${slot.id}:${now.date}`, title: 'Post attendance now', message, category: 'attendance', link: '/faculty/attendance/post', replace: true,
    });

    const { data: p } = await supabase.from('profiles').select('email, full_name').eq('id', recipient).maybeSingle();
    if (!p?.email) {
      console.warn(`[attendance-reminders] No email address for the faculty of ${what}; sent an in-app notification only.`);
    } else {
      const { opensAt } = attendanceWindow(slot.start_time);
      const email = attendanceEmail({
        kind: 'reminder', recipientName: p.full_name || '',
        courseCode: slot.course_code || '', courseName: slot.course_name || '',
        yearLabel: YEAR_LABELS[slot.academic_year] || `Year ${slot.academic_year}`, section: slot.section, room: slot.room,
        classTime: `${formatMinutes(toMinutes(slot.start_time))}${slot.end_time ? ` – ${formatMinutes(toMinutes(slot.end_time))}` : ''}`,
        opensAt: formatMinutes(opensAt), closesAt: formatMinutes(closesAt), dateLabel: longDate(now.date),
      });
      const result = await sendRawMail({ to: p.email, ...email }).catch((err: any) => ({ success: false, error: err?.message || String(err) } as { success: boolean; error?: string; mode?: string }));
      if (!result.success) {
        // Release the claim so the next minute's run tries again while the window is still open
        await supabase.from('attendance_reminders').delete().eq('slot_id', slot.id).eq('date', now.date);
        console.error(`[attendance-reminders] Email to the faculty of ${what} failed: ${result.error || 'unknown error'}`);
        failed.push(`${what}: ${result.error || 'unknown error'}`);
        continue;
      }
      console.log(`[attendance-reminders] Reminder emailed for ${what} (${result.mode || 'email'}).`);
    }
    sent++;
  }
  return { sent, failed };
}

const LOOP_KEY = '__eduverseAttendanceReminderLoop';

/** Starts a once-a-minute loop in this server process (no-op if already running). */
export function startAttendanceReminderLoop() {
  const g = globalThis as Record<string, unknown>;
  if (g[LOOP_KEY] || process.env.ATTENDANCE_REMINDERS === 'off') return;
  const tick = () => { runAttendanceReminders().catch(err => console.error('[attendance-reminders]', err)); };
  g[LOOP_KEY] = setInterval(tick, 60_000);
  setTimeout(tick, 10_000);
  console.log('[attendance-reminders] Reminder loop started (checks every minute).');
}
