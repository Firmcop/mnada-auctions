import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';

/**
 * Called by the database (every minute, only when there's something new) to send Health alerts.
 * Email via Resend (RESEND_API_KEY) and SMS via Africa's Talking (AT_USERNAME + AT_API_KEY), each optional.
 * Without them, alerts still appear at the top of the admin.
 */
export async function POST(request: Request) {
  const token = request.headers.get('x-dispatch-token');
  if (!token) return NextResponse.json({ error: 'forbidden' }, { status: 403 });
  const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, { auth: { persistSession: false } });
  const { data, error } = await db.rpc('auction_health_take_alerts', { p_token: token });
  if (error) return NextResponse.json({ error: 'forbidden' }, { status: 403 });
  const alerts = (data ?? []) as { id: number; level: string; message: string; email: string | null; phone: string | null }[];
  let emailed = 0, texted = 0;
  for (const a of alerts) {
    if (a.email && process.env.RESEND_API_KEY) {
      const r = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          from: process.env.HEALTH_ALERT_FROM || 'Mnada Health <alerts@mnadaauctions.co.ke>',
          to: a.email.split(',').map((x) => x.trim()).filter(Boolean),
          subject: a.level === 'weekly' ? 'Mnada weekly health summary' : '⚠ Mnada site alert',
          text: `${a.message}\n\nOpen the Health page: ${(process.env.NEXT_PUBLIC_SITE_URL || 'https://mnada-auctions.vercel.app').replace(/\/$/, '')}/admin/health`,
        }),
      }).catch(() => null);
      if (r?.ok) emailed++;
    }
    // weekly summaries go by email only; red alerts also by SMS
    if (a.phone && a.level === 'red' && process.env.AT_USERNAME && process.env.AT_API_KEY) {
      const body = new URLSearchParams({ username: process.env.AT_USERNAME, to: a.phone, message: a.message.slice(0, 300) });
      if (process.env.AT_SENDER_ID) body.set('from', process.env.AT_SENDER_ID);
      const r = await fetch('https://api.africastalking.com/version1/messaging', {
        method: 'POST', headers: { apiKey: process.env.AT_API_KEY, Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' }, body,
      }).catch(() => null);
      if (r?.ok) texted++;
    }
  }
  return NextResponse.json({ alerts: alerts.length, emailed, texted });
}
