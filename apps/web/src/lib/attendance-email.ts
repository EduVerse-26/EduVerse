/**
 * Attendance emails (reminder + "assigned to you"). Server-only, plain module.
 * Everything is inline-styled and table-based so it renders the same in Gmail, Outlook and phone mail apps,
 * and the call to action is a real button (a styled link cell), not a bare link.
 */

const esc = (s: string) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
const BRAND = '#2563eb';

export const appUrl = (path: string) => `${(process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000').replace(/\/$/, '')}${path}`;

export interface AttendanceEmailInput {
  kind: 'reminder' | 'assigned';
  recipientName: string;
  courseCode: string;
  courseName: string;
  yearLabel: string;
  section: string;
  room?: string | null;
  classTime: string;       // e.g. '3:00 PM – 4:10 PM'
  opensAt: string;         // e.g. '2:55 PM'
  closesAt: string;        // e.g. '3:15 PM'
  dateLabel: string;       // e.g. 'Wednesday, 11 November 2026'
  assignedBy?: string;     // for kind = 'assigned'
}

function detailRow(label: string, value: string) {
  return `<tr>
    <td style="padding:10px 0;border-bottom:1px solid #eef2f7;font:500 13px ${FONT};color:#64748b;width:38%;">${esc(label)}</td>
    <td style="padding:10px 0;border-bottom:1px solid #eef2f7;font:600 14px ${FONT};color:#0f172a;">${value}</td>
  </tr>`;
}

/** Bulletproof button: works even where padding on <a> is ignored (Outlook). */
function button(href: string, label: string) {
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 auto;">
    <tr><td align="center" bgcolor="${BRAND}" style="border-radius:12px;background:${BRAND};box-shadow:0 6px 16px rgba(37,99,235,0.35);">
      <a href="${esc(href)}" target="_blank" style="display:inline-block;padding:15px 36px;font:700 15px ${FONT};color:#ffffff;text-decoration:none;border-radius:12px;letter-spacing:0.2px;">
        ${esc(label)} &rarr;
      </a>
    </td></tr>
  </table>`;
}

export function attendanceEmail(input: AttendanceEmailInput): { subject: string; text: string; html: string } {
  const url = appUrl('/faculty/attendance/post');
  const course = input.courseCode || input.courseName ? [input.courseCode, input.courseName].filter(Boolean).join(' — ') : 'Class (course not set)';
  const shortCourse = input.courseCode || input.courseName || 'Class';
  const cls = `${input.yearLabel} • Section ${input.section}`;
  const isReminder = input.kind === 'reminder';

  const subject = isReminder
    ? `⏰ Attendance open now: ${shortCourse} (${cls}) — closes ${input.closesAt}`
    : `📋 ${input.assignedBy || 'A colleague'} assigned you attendance: ${shortCourse} (${cls})`;

  const eyebrow = isReminder ? 'ATTENDANCE REMINDER' : 'ATTENDANCE ASSIGNED';
  const headline = isReminder ? 'Attendance is open — please post it now' : 'You have been asked to post attendance';
  const intro = isReminder
    ? `Hello ${esc(input.recipientName || 'there')}, attendance for your class is open. Please post it before the window closes.`
    : `Hello ${esc(input.recipientName || 'there')}, <strong>${esc(input.assignedBy || 'a colleague')}</strong> has asked you to post today&rsquo;s attendance for this class.`;

  const html = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>${esc(subject)}</title></head>
<body style="margin:0;padding:0;background:#eef2f7;">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;">${esc(`${shortCourse} • ${cls} • open ${input.opensAt} – ${input.closesAt}`)}</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#eef2f7;padding:32px 12px;">
    <tr><td align="center">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px;">

        <!-- Brand -->
        <tr><td style="padding:0 4px 16px;font:800 18px ${FONT};color:#0f172a;">
          <span style="display:inline-block;width:30px;height:30px;line-height:30px;text-align:center;border-radius:9px;background:${BRAND};color:#fff;font-size:15px;vertical-align:middle;">🎓</span>
          <span style="vertical-align:middle;margin-left:8px;">EduVerse</span>
        </td></tr>

        <!-- Card -->
        <tr><td style="background:#ffffff;border-radius:20px;overflow:hidden;box-shadow:0 10px 30px rgba(15,23,42,0.08);">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">

            <!-- Header band -->
            <tr><td style="background:${BRAND};background-image:linear-gradient(135deg,#1d4ed8 0%,#3b82f6 100%);padding:30px 32px;">
              <div style="font:700 11px ${FONT};letter-spacing:1.6px;color:#bfdbfe;">${eyebrow}</div>
              <div style="font:800 22px/1.3 ${FONT};color:#ffffff;margin-top:8px;">${headline}</div>
              <div style="margin-top:14px;">
                <span style="display:inline-block;background:rgba(255,255,255,0.18);border-radius:999px;padding:6px 14px;font:600 13px ${FONT};color:#ffffff;">
                  🕒 Open ${esc(input.opensAt)} – ${esc(input.closesAt)}
                </span>
              </div>
            </td></tr>

            <!-- Body -->
            <tr><td style="padding:28px 32px 8px;">
              <p style="margin:0 0 20px;font:400 15px/1.6 ${FONT};color:#334155;">${intro}</p>

              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#f8fafc;border-radius:14px;padding:6px 18px;">
                ${detailRow('Course', esc(course))}
                ${detailRow('Class', esc(cls))}
                ${detailRow('Date', esc(input.dateLabel))}
                ${detailRow('Class time', esc(input.classTime))}
                ${input.room ? detailRow('Room', esc(input.room)) : ''}
                <tr>
                  <td style="padding:10px 0;font:500 13px ${FONT};color:#64748b;">Attendance window</td>
                  <td style="padding:10px 0;font:700 14px ${FONT};color:#16a34a;">${esc(input.opensAt)} – ${esc(input.closesAt)}</td>
                </tr>
              </table>
            </td></tr>

            <!-- Button -->
            <tr><td align="center" style="padding:26px 32px 10px;">
              ${button(url, 'Post Attendance')}
            </td></tr>

            <tr><td align="center" style="padding:6px 32px 28px;font:400 12px/1.6 ${FONT};color:#94a3b8;">
              Tap a student&rsquo;s roll number to mark them present — everyone else is marked absent.<br>
              Attendance closes at <strong style="color:#dc2626;">${esc(input.closesAt)}</strong> and cannot be posted after that.
            </td></tr>
          </table>
        </td></tr>

        <!-- Footer -->
        <tr><td align="center" style="padding:20px 12px 0;font:400 11px/1.6 ${FONT};color:#94a3b8;">
          You are receiving this because you are the faculty for this class on EduVerse.<br>
          ${isReminder ? 'One reminder is sent per class, when its attendance window opens.' : 'You can see this class under Post Attendance today.'}
        </td></tr>
      </table>
    </td></tr>
  </table>
</body></html>`;

  const text = [
    isReminder ? 'ATTENDANCE REMINDER' : 'ATTENDANCE ASSIGNED',
    '',
    isReminder
      ? `Hello ${input.recipientName || 'there'}, attendance for your class is open. Please post it before ${input.closesAt}.`
      : `Hello ${input.recipientName || 'there'}, ${input.assignedBy || 'a colleague'} has asked you to post today's attendance for this class.`,
    '',
    `Course: ${course}`,
    `Class: ${cls}`,
    `Date: ${input.dateLabel}`,
    `Class time: ${input.classTime}`,
    ...(input.room ? [`Room: ${input.room}`] : []),
    `Attendance window: ${input.opensAt} – ${input.closesAt}`,
    '',
    `Post attendance: ${url}`,
  ].join('\n');

  return { subject, text, html };
}

/** 'Wednesday, 11 November 2026' for a campus 'YYYY-MM-DD' date. */
export const longDate = (isoDate: string) =>
  new Date(`${isoDate}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
