/** Runs once when the Next.js server starts. */
export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return;
  const { startAttendanceReminderLoop } = await import('./lib/attendance-reminders');
  startAttendanceReminderLoop();
}
