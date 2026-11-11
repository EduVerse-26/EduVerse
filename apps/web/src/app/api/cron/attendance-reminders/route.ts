import { NextRequest, NextResponse } from 'next/server';
import { runAttendanceReminders } from '@/lib/attendance-reminders';

/**
 * GET /api/cron/attendance-reminders
 * For hosts without a long-running server: call this every minute from a cron job with
 * `Authorization: Bearer <CRON_SECRET>`. In production it is disabled unless CRON_SECRET is set;
 * in local development (no secret) it runs openly so reminders can be tested.
 */
export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  const devOpen = !secret && process.env.NODE_ENV === 'development';
  if (!devOpen && (!secret || req.headers.get('authorization') !== `Bearer ${secret}`)) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 });
  }
  return NextResponse.json(await runAttendanceReminders());
}
