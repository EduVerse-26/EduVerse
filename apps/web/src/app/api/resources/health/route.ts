import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { checkR2Health } from '@/lib/r2';

export const dynamic = 'force-dynamic';

/**
 * GET /api/resources/health
 * Diagnoses resource storage: Cloudflare R2 connectivity and the Supabase `resources` table.
 * Never returns secret values.
 */
export async function GET() {
  const r2 = await checkR2Health();

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  // Service role only: the resources table has no policies for the anon key
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  let supabase: { configured: boolean; ok: boolean; usingServiceRole: boolean; error?: string } = {
    configured: false, ok: false, usingServiceRole: !!process.env.SUPABASE_SERVICE_ROLE_KEY,
  };

  if (url && key && !url.includes('placeholder') && !url.includes('your-project-ref')) {
    supabase.configured = true;
    try {
      const client = createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } });
      const { error } = await client.from('resources').select('id').limit(1);
      if (error) {
        supabase.error = /does not exist|could not find the table/i.test(error.message)
          ? 'Table "resources" not found. Run packages/api/src/migrations/create_resources_table.sql in the Supabase SQL editor.'
          : error.message;
      } else {
        supabase.ok = true;
      }
    } catch (err: any) {
      supabase.error = err?.message || 'Supabase connection failed';
    }
  } else {
    supabase.error = url && !url.includes('placeholder') && !url.includes('your-project-ref')
      ? 'SUPABASE_SERVICE_ROLE_KEY is not set'
      : 'Supabase URL/key not configured';
  }

  return NextResponse.json({ ok: r2.ok && supabase.ok, r2, supabase });
}
